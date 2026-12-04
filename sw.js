// 快取 APP 外殼，讓手機加到主畫面後可快速開啟；AI 與 Notion 請求一律走網路
const CACHE = 'english-practice-v7';
const SHELL = ['./', 'index.html', 'styles.css', 'app.js', 'gemini.js', 'speech.js', 'db.js', 'avatar.js', 'slides.js',
  'notion.js', 'scenarios.js', 'manifest.json', 'icon.svg'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

// 同網域檔案：先用網路（拿到最新版），失敗再用快取
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  e.respondWith(
    fetch(e.request)
      .then((res) => {
        // 只快取完整回應（PDF 分段下載的 206 不能放進快取）
        if (res.status === 200) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(e.request, copy)).catch(() => {});
        }
        return res;
      })
      .catch(() => caches.match(e.request))
  );
});
