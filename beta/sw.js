/* =====================================================================
 * 양지누림 연차관리 — 앱 서비스 워커 (v6.51.0 최적화)
 *  ① 화면(index.html): 인터넷 우선 → 4초 안에 응답이 없거나 끊기면 마지막 저장본으로 즉시 열기
 *     (그 사이 받아온 새 버전은 저장해 두고, 화면의 '새 버전 확인' 기능이 새로고침을 안내합니다)
 *  ② 라이브러리(React·Firebase·엑셀·PDF): 한 번 받으면 휴대폰에 저장해 두고 다음부터 바로 사용
 *     → 앱을 다시 열 때 인터넷으로 받을 것이 거의 없어 구형 폰에서도 빨라집니다.
 *  ③ 아이콘: 저장본 우선
 *  ※ 연차 데이터(Firebase 서버 통신)·버전 확인 요청은 절대 저장하지 않고 그대로 통과시킵니다.
 *  ※ 이 파일을 고치면 아래 SHELL 이름의 숫자를 올려 주세요.
 * ===================================================================== */
const SHELL = 'ygnurim-hr-shell-v2';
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
