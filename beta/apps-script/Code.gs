/**
 * =====================================================================
 *  양지누림 연차관리 — 휴대폰 알림 발송기 (Google Apps Script · 무료)
 *  v6.52.0
 * ---------------------------------------------------------------------
 *  하는 일
 *   1분마다 Firestore 의 push_queue(알림 대기) 를 확인해서,
 *   해당 직원의 휴대폰(pushTokens)으로 Firebase 알림(FCM)을 보냅니다.
 *   보낸 뒤에는 대기 건을 'sent'(보냄) / 'no_token'(알림 미설정 직원) / 'failed'(실패) 로 표시합니다.
 *   더 이상 쓰지 않는 휴대폰 주소(앱 삭제·알림 끔)는 자동으로 정리합니다.
 *
 *  준비 (설정 안내서 참고)
 *   ① 프로젝트 설정 > 스크립트 속성 에 SERVICE_ACCOUNT_JSON 추가
 *      (Firebase 콘솔 > 프로젝트 설정 > 서비스 계정 > 새 비공개 키 생성 으로 받은 파일 내용 전체)
 *   ② 함수 선택칸에서 setupTrigger 를 골라 [실행] 한 번 → 1분마다 자동 실행 시작
 *   ③ (선택) testSendToStaff 로 시험 발송
 *
 *  ※ 비밀 키는 이 화면(스크립트 속성)에만 보관됩니다. 코드에 직접 붙여넣지 마세요.
 * =====================================================================
 */

const PROJECT_ID = 'ygnurim-attendance-management';
const QUEUE = 'push_queue';
const MAX_PER_RUN = 30;      // 한 번에 처리할 대기 건 수
const MAX_TRIES = 3;         // 일시 오류 재시도 횟수
const FS_BASE = 'https://firestore.googleapis.com/v1/projects/' + PROJECT_ID + '/databases/(default)/documents';
const FCM_URL = 'https://fcm.googleapis.com/v1/projects/' + PROJECT_ID + '/messages:send';

/* ── 1. 1분마다 실행되는 본체 ─────────────────────────────────────── */
function processPushQueue() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(5000)) return;                 // 이전 실행이 아직 진행 중이면 건너뜀
  try {
    const token = getAccessToken_();
    const pending = queryPending_(token);
    pending.forEach(function (item) { handleQueueItem_(token, item); });
  } finally {
    lock.releaseLock();
  }
}

function handleQueueItem_(token, item) {
  const q = item.data;
  const staffId = String(q.staffId || '');
  let result = { status: 'failed', sent: 0, removed: 0, error: '' };
  try {
    const user = getDoc_(token, 'users/' + encodeURIComponent(staffId));
    const list = (user && Array.isArray(user.pushTokens)) ? user.pushTokens : [];
    if (!list.length) {
      result = { status: 'no_token', sent: 0, removed: 0, error: '' };
    } else {
      const keep = [];
      let sent = 0, temporary = 0;
      list.forEach(function (t) {
        if (!t || !t.token) return;
        const r = sendFcm_(token, t.token, q);
        if (r === 'ok') { sent++; keep.push(t); }
        else if (r === 'invalid') { /* 쓰지 않는 휴대폰 주소 → 정리 */ }
        else { temporary++; keep.push(t); }
      });
      const removed = list.length - keep.length;
      if (removed > 0) patchDoc_(token, 'users/' + encodeURIComponent(staffId), { pushTokens: keep });
      if (sent > 0) result = { status: 'sent', sent: sent, removed: removed, error: '' };
      else if (temporary > 0) result = { status: 'retry', sent: 0, removed: removed, error: 'FCM 일시 오류' };
      else result = { status: 'no_token', sent: 0, removed: removed, error: '' };
    }
  } catch (e) {
    result = { status: 'retry', sent: 0, removed: 0, error: String(e && e.message || e).slice(0, 300) };
  }
  const tries = Number(q.tries || 0) + 1;
  let status = result.status;
  if (status === 'retry') status = tries >= MAX_TRIES ? 'failed' : 'pending';
  patchDoc_(token, item.path, {
    status: status, tries: tries, sentCount: result.sent, removedTokens: result.removed,
    lastError: result.error, processedAt: new Date().toISOString()
  });
}

/* ── 2. FCM(Firebase 알림) 1건 보내기 ───────────────────────────── */
// 반환: 'ok' | 'invalid'(주소 폐기) | 'temporary'(일시 오류)
function sendFcm_(accessToken, deviceToken, q) {
  const link = String(q.link || ('https://eesk98517-dot.github.io/ygnurim-hr-system/'));
  const body = {
    message: {
      token: deviceToken,
      webpush: {
        headers: { Urgency: 'high', TTL: '86400' },
        notification: {
          title: String(q.title || '양지누림 연차'),
          body: String(q.body || '앱에서 확인해 주세요.'),
          icon: link + 'icons/icon-192.png',
          badge: link + 'icons/icon-192.png',
          tag: 'ygnurim-' + String(q.kind || 'notice'),
          renotify: true
        },
        fcm_options: { link: link }
      }
    }
  };
  const res = UrlFetchApp.fetch(FCM_URL, {
    method: 'post', contentType: 'application/json', payload: JSON.stringify(body),
    headers: { Authorization: 'Bearer ' + accessToken }, muteHttpExceptions: true
  });
  const code = res.getResponseCode();
  if (code === 200) return 'ok';
  const text = res.getContentText() || '';
  if (code === 404 || /UNREGISTERED|registration-token-not-registered/i.test(text)) return 'invalid';
  if (code === 400 && /INVALID_ARGUMENT/.test(text) && /token/i.test(text)) return 'invalid';
  if (code === 403 && /SENDER_ID_MISMATCH/.test(text)) return 'invalid';
  console.warn('FCM 오류 ' + code + ': ' + text.slice(0, 300));
  return 'temporary';
}

/* ── 3. Firestore 읽기·쓰기 (REST) ───────────────────────────────── */
function queryPending_(accessToken) {
  const res = UrlFetchApp.fetch(FS_BASE + ':runQuery', {
    method: 'post', contentType: 'application/json', muteHttpExceptions: true,
    headers: { Authorization: 'Bearer ' + accessToken },
    payload: JSON.stringify({
      structuredQuery: {
        from: [{ collectionId: QUEUE }],
        where: { fieldFilter: { field: { fieldPath: 'status' }, op: 'EQUAL', value: { stringValue: 'pending' } } },
        limit: MAX_PER_RUN
      }
    })
  });
  if (res.getResponseCode() !== 200) throw new Error('대기열 조회 실패 ' + res.getResponseCode() + ': ' + res.getContentText().slice(0, 300));
  const rows = JSON.parse(res.getContentText() || '[]');
  return rows.filter(function (r) { return r.document; }).map(function (r) {
    const name = r.document.name;                                  // projects/.../documents/push_queue/abc
    const path = name.split('/documents/')[1];
    return { path: path, data: fromFields_(r.document.fields || {}) };
  });
}

function getDoc_(accessToken, path) {
  const res = UrlFetchApp.fetch(FS_BASE + '/' + path, {
    method: 'get', headers: { Authorization: 'Bearer ' + accessToken }, muteHttpExceptions: true
  });
  if (res.getResponseCode() === 404) return null;
  if (res.getResponseCode() !== 200) throw new Error('문서 읽기 실패 ' + res.getResponseCode());
  return fromFields_(JSON.parse(res.getContentText()).fields || {});
}

// 지정한 항목만 고칩니다(updateMask) — 문서의 다른 항목은 건드리지 않습니다.
function patchDoc_(accessToken, path, obj) {
  const keys = Object.keys(obj);
  const mask = keys.map(function (k) { return 'updateMask.fieldPaths=' + encodeURIComponent(k); }).join('&');
  const res = UrlFetchApp.fetch(FS_BASE + '/' + path + '?' + mask + '&currentDocument.exists=true', {
    method: 'patch', contentType: 'application/json', muteHttpExceptions: true,
    headers: { Authorization: 'Bearer ' + accessToken },
    payload: JSON.stringify({ fields: toFields_(obj) })
  });
  if (res.getResponseCode() !== 200) throw new Error('문서 저장 실패 ' + res.getResponseCode() + ': ' + res.getContentText().slice(0, 200));
}

/* Firestore 값 형식 ↔ 일반 값 */
function fromValue_(v) {
  if (!v) return null;
  if ('stringValue' in v) return v.stringValue;
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return Number(v.doubleValue);
  if ('booleanValue' in v) return v.booleanValue;
  if ('nullValue' in v) return null;
  if ('timestampValue' in v) return v.timestampValue;
  if ('arrayValue' in v) return (v.arrayValue.values || []).map(fromValue_);
  if ('mapValue' in v) return fromFields_(v.mapValue.fields || {});
  return null;
}
function fromFields_(fields) {
  const o = {};
  Object.keys(fields).forEach(function (k) { o[k] = fromValue_(fields[k]); });
  return o;
}
function toValue_(x) {
  if (x === null || x === undefined) return { nullValue: null };
  if (Array.isArray(x)) return { arrayValue: { values: x.map(toValue_) } };
  if (typeof x === 'boolean') return { booleanValue: x };
  if (typeof x === 'number') return Number.isInteger(x) ? { integerValue: String(x) } : { doubleValue: x };
  if (typeof x === 'object') return { mapValue: { fields: toFields_(x) } };
  return { stringValue: String(x) };
}
function toFields_(obj) {
  const f = {};
  Object.keys(obj).forEach(function (k) { f[k] = toValue_(obj[k]); });
  return f;
}

/* ── 4. 구글 인증 (서비스 계정 → 접근 토큰, 50분간 재사용) ─────────── */
function getAccessToken_() {
  const cache = CacheService.getScriptCache();
  const cached = cache.get('fcm_access_token');
  if (cached) return cached;
  const raw = PropertiesService.getScriptProperties().getProperty('SERVICE_ACCOUNT_JSON');
  if (!raw) throw new Error('스크립트 속성 SERVICE_ACCOUNT_JSON 이 없습니다. 설정 안내서 2단계를 확인하세요.');
  const sa = JSON.parse(raw);
  const now = Math.floor(Date.now() / 1000);
  const header = { alg: 'RS256', typ: 'JWT' };
  const claim = {
    iss: sa.client_email,
    scope: 'https://www.googleapis.com/auth/datastore https://www.googleapis.com/auth/firebase.messaging',
    aud: 'https://oauth2.googleapis.com/token',
    iat: now, exp: now + 3600
  };
  const enc = function (o) { return Utilities.base64EncodeWebSafe(JSON.stringify(o)).replace(/=+$/, ''); };
  const unsigned = enc(header) + '.' + enc(claim);
  const sig = Utilities.base64EncodeWebSafe(Utilities.computeRsaSha256Signature(unsigned, sa.private_key)).replace(/=+$/, '');
  const res = UrlFetchApp.fetch('https://oauth2.googleapis.com/token', {
    method: 'post', muteHttpExceptions: true,
    payload: { grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: unsigned + '.' + sig }
  });
  if (res.getResponseCode() !== 200) throw new Error('구글 인증 실패: ' + res.getContentText().slice(0, 300));
  const tok = JSON.parse(res.getContentText()).access_token;
  cache.put('fcm_access_token', tok, 3000);
  return tok;
}

/* ── 5. 설정·점검용 (직접 실행) ──────────────────────────────────── */
// 한 번만 실행: 1분마다 processPushQueue 가 돌도록 예약 (중복 예약은 자동 정리)
function setupTrigger() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'processPushQueue') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('processPushQueue').timeBased().everyMinutes(1).create();
  console.log('완료: 1분마다 알림 대기열을 확인합니다.');
}
// 자동 실행 멈추기
function stopTrigger() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'processPushQueue') ScriptApp.deleteTrigger(t);
  });
  console.log('자동 실행을 멈췄습니다.');
}
// 연결 점검: 구글 인증 + 대기열 조회가 되는지 확인 (아무것도 보내지 않음)
function checkSetup() {
  const token = getAccessToken_();
  const pending = queryPending_(token);
  console.log('구글 인증 성공 · 지금 대기 중인 알림 ' + pending.length + '건');
}
// 시험 발송: 아래 STAFF_EMAIL 을 알림을 켠 직원(또는 테스트 계정) 이메일로 바꾼 뒤 실행
function testSendToStaff() {
  const STAFF_EMAIL = 'yg9999@ygnurim.com';
  const token = getAccessToken_();
  const user = getDoc_(token, 'users/' + encodeURIComponent(STAFF_EMAIL));
  const list = (user && user.pushTokens) || [];
  if (!list.length) { console.log(STAFF_EMAIL + ' 은(는) 아직 앱에서 [알림 받기]를 하지 않았습니다.'); return; }
  list.forEach(function (t) {
    const r = sendFcm_(token, t.token, { title: '시험 알림입니다', body: '양지누림 연차관리 알림이 정상적으로 설정되었습니다.', kind: 'test' });
    console.log((t.platform || '기기') + ' → ' + r);
  });
}
