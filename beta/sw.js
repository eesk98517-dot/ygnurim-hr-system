/* =====================================================================
 * 양지누림 연차관리 — 앱 서비스 워커 (v6.52.0 : 푸시 알림 추가)
 *  ① 화면(index.html): 인터넷 우선 → 4초 안에 응답이 없거나 끊기면 마지막 저장본으로 즉시 열기
 *  ② 라이브러리(React·Firebase·엑셀·PDF): 한 번 받으면 휴대폰에 저장해 두고 다음부터 바로 사용
 *  ③ 아이콘: 저장본 우선
 *  ④ [v6.52.0] 휴대폰 알림: 앱이 닫혀 있어도 Firebase 알림(FCM)을 받아 잠금화면에 표시
 *  ※ 연차 데이터(Firebase 서버 통신)·버전 확인 요청은 절대 저장하지 않고 그대로 통과시킵니다.
 *  ※ 이 파일을 고치면 아래 SHELL 이름의 숫자를 올려 주세요.
 * ===================================================================== */

// ④ 휴대폰 알림 — Firebase 메시징 (공개 설정값이라 여기에 있어도 안전합니다)
try {
  importScripts(
    'https://www.gstatic.com/firebasejs/10.8.0/firebase-app-compat.js',
    'https://www.gstatic.com/firebasejs/10.8.0/firebase-messaging-compat.js'
  );
  firebase.initializeApp({
    apiKey: 'AIzaSyCs3xfpAkHbLMXLiIeSXT2Mj10T1avAb_w',
    authDomain: 'ygnurim-attendance-management.firebaseapp.com',
    projectId: 'ygnurim-attendance-management',
    storageBucket: 'ygnurim-attendance-management.firebasestorage.app',
    messagingSenderId: '17124870776',
    appId: '1:17124870776:web:49839a4bfd982a65d4fb8d'
  });
  firebase.messaging();   // 알림 표시·클릭 처리는 Firebase 가 자동으로 합니다
} catch (e) { /* 인터넷이 끊겨 있으면 다음 실행 때 다시 시도 */ }

// 앱이 직접 띄운 알림(설정 완료 안내 등)을 누르면 앱 화면으로 이동
self.addEventListener('notificationclick', (event) => {
  const data = (event.notification && event.notification.data) || {};
  if (data.FCM_MSG) return;   // Firebase 알림은 Firebase 가 처리
  event.notification.close();
  event.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const c of all) { if ('focus' in c) return c.focus(); }
    return self.clients.openWindow('./');
  })());
});

const SHELL = 'ygnurim-hr-shell-v3';
const LIBS = 'ygnurim-hr-libs-v1';
const ICONS = ['icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-maskable-512.png', 'icons/apple-touch-icon.png', 'icons/favicon-32.png'];
const LIB_HOSTS = ['cdnjs.cloudflare.com', 'www.gstatic.com', 'cdn.sheetjs.com'];
const PAGE_TIMEOUT_MS = 4000;

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(SHELL).then((c) => c.addAll(ICONS)).catch(() => {}));
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(
      keys.filter((k) => k.startsWith('ygnurim-hr-') && k !== SHELL && k !== LIBS).map((k) => caches.delete(k))
    )).then(() => self.clients.claim())
  );
});

const putSafe = (cacheName, req, res) => {
  if (!res || (res.status !== 200 && res.type !== 'opaque')) return;
  caches.open(cacheName).then((c) => c.put(req, res)).catch(() => {});
};

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  // ② 외부 라이브러리: 저장본 우선
  if (LIB_HOSTS.includes(url.hostname) && (req.destination === 'script' || /\.js(\?|$)/.test(url.pathname))) {
    if (url.hostname === 'www.gstatic.com' && !url.pathname.startsWith('/firebasejs/')) return;
    event.respondWith(
      caches.open(LIBS).then((c) => c.match(req)).then((hit) => hit || fetch(req).then((res) => { putSafe(LIBS, req, res.clone()); return res; }))
    );
    return;
  }
  if (url.origin !== self.location.origin) return;          // 그 밖의 외부 요청(Firebase 데이터 등)은 통과

  // ① 화면 열기: 인터넷 우선(4초) → 저장본
  if (req.mode === 'navigate') {
    const network = fetch(req, { cache: 'no-store' }).then((res) => { putSafe(SHELL, req, res.clone()); return res; });
    const timeout = new Promise((resolve) => setTimeout(() => {
      caches.match(req).then((hit) => resolve(hit || null)).catch(() => resolve(null));
    }, PAGE_TIMEOUT_MS));
    event.respondWith(
      Promise.race([network, timeout]).then((res) => res || network)
        .catch(() => caches.match(req).then((hit) => hit || caches.match('./')))
    );
    return;
  }
  // ③ 아이콘: 저장본 우선
  if (url.pathname.includes('/icons/')) {
    event.respondWith(caches.match(req).then((hit) => hit || fetch(req)));
  }
  // ④ 그 밖의 요청(버전 확인 등)은 손대지 않음
});
