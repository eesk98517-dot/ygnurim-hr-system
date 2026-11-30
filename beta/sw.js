/* =====================================================================
 * 양지누림 연차관리 — 앱 설치용 서비스 워커 (v6.50.0-beta1)
 *  · 역할: '앱 설치'가 가능하도록 하고, 화면(index.html)은 항상 최신 버전을 먼저 받아옵니다.
 *  · 화면 이동(페이지 열기)만 처리합니다: 인터넷 우선 → 끊겼을 때만 마지막으로 받은 화면 사용.
 *  · 아이콘 파일만 저장해 두고, 그 밖의 요청(Firebase 데이터·버전 확인 등)은 전혀 건드리지 않습니다.
 *  · 이 파일을 고치면 CACHE 이름의 숫자를 올려 주세요(예: v2) — 예전 저장분이 자동으로 지워집니다.
 * ===================================================================== */
const CACHE = 'ygnurim-hr-shell-v1';
const ICONS = ['icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-maskable-512.png', 'icons/apple-touch-icon.png', 'icons/favicon-32.png'];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(ICONS)).catch(() => {}));
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith('ygnurim-hr-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;          // 외부(Firebase·CDN) 요청은 그대로 통과

  // ① 페이지 열기: 항상 인터넷에서 최신본 → 실패 시 마지막 저장본
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req, { cache: 'no-store' })
        .then((res) => { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => {}); return res; })
        .catch(() => caches.match(req).then((hit) => hit || caches.match('./')))
    );
    return;
  }
  // ② 아이콘: 저장본 우선
  if (url.pathname.includes('/icons/')) {
    event.respondWith(caches.match(req).then((hit) => hit || fetch(req)));
  }
  // ③ 그 밖의 요청(버전 확인 등)은 손대지 않음
});
