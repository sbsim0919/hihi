const CACHE_NAME = "werye-qt-v37";
const CORE_ASSETS = [
  "./",
  "./index.html",
  "./styles.css",
  "./manifest.json",
  "./assets/werye-logo-light.png",
  "./assets/werye-logo-dark.png",
  "./assets/icon-192.png",
  "./assets/icon-512.png",
  "./assets/bible-hero-krv.jpg",
  "./assets/bible-hero-werye.jpg",
  "./assets/prayer-hero-werye.jpg",
  "./data/qt_data.json",
  "./data/reading_plan_365.json",
  "./data/werye_bible_programs.json",
  "./data/werye_prayer_programs.json",
  "./data/bible/books_meta.json",
  "./js/storage.js",
  "./js/utils.js",
  "./js/supabaseConfig.js",
  "./js/pushConfig.js",
  "./js/supabaseSync.js",
  "./js/auth.js",
  "./js/qt.js",
  "./js/notes.js",
  "./js/bible.js",
  "./js/darakbang.js",
  "./js/main.js"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(CORE_ASSETS)).then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") return;
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;

  const isAppShell =
    event.request.mode === "navigate" ||
    url.pathname.endsWith("/") ||
    url.pathname.endsWith(".html") ||
    url.pathname.endsWith(".css") ||
    url.pathname.endsWith(".js");

  if (isAppShell) {
    // 인터넷 연결 시 항상 최신 화면·디자인·스크립트를 먼저 불러오고, 오프라인일 때만 캐시 사용
    event.respondWith(
      fetch(event.request, { cache: "no-cache" })
        .then((networkRes) => {
          if (networkRes && networkRes.status === 200) {
            const clone = networkRes.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone));
          }
          return networkRes;
        })
        .catch(() => caches.match(event.request))
    );
    return;
  }

  event.respondWith(
    caches.match(event.request).then((cached) => {
      const fetchPromise = fetch(event.request).then((networkRes) => {
        if (networkRes && networkRes.status === 200) {
          const clone = networkRes.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone));
        }
        return networkRes;
      }).catch(() => cached);

      return cached || fetchPromise;
    })
  );
});

self.addEventListener("push", (event) => {
  let payload = {};
  if (event.data) {
    try {
      payload = event.data.json();
    } catch {
      payload = { body: event.data.text() };
    }
  }

  const title = payload.title || "위례교회 한구절 묵상";
  const body = payload.body || "오늘의 한구절 말씀을 함께 묵상해 보세요 🌱";
  const tag = payload.tag || "werye-qt-daily";
  const url = (payload.data && payload.data.url) || payload.url || "./";

  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      icon: "./assets/icon-192.png",
      badge: "./assets/icon-192.png",
      tag,
      data: { url }
    })
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const targetUrl = (event.notification.data && event.notification.data.url) || "./";

  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if ("focus" in client) {
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
      return undefined;
    })
  );
});
