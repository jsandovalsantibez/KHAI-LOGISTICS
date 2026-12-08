// Service worker minimo: hace la app instalable. Los datos siempre van a la red (la API nunca se cachea).
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));
self.addEventListener("fetch", () => {});
