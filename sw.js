// 서비스 워커: 앱 화면 파일만 캐시해서 빠르게 열리도록 함.
// 출석 데이터(Supabase API)는 절대 캐시하지 않음.
const CACHE = 'gloria-shell-v54';
const SHELL = [
  './',
  './index.html',
  './style.css?v=53',
  './app.js?v=53',
  './config.js?v=53',
  './manifest.webmanifest?v=53',
  './icons/icon.svg?v=53',
  './icons/mark.svg?v=53',
  './icons/icon-192.png?v=53',
  './icons/church.png?v=53',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()));
});

// 네트워크 우선 → 실패 시(오프라인) 캐시 사용. 같은 사이트의 GET 요청만 처리.
self.addEventListener('fetch', (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin) return;
  e.respondWith(
    fetch(req)
      .then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(req, copy));
        }
        return res;
      })
      .catch(() => caches.match(req).then((r) => r || caches.match('./index.html'))));
});
