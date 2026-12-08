const BASE = (import.meta.env.VITE_API_URL || "").replace(/\/$/, "");
const KEY = "khai.token";

export async function call(op, payload) {
  const token = localStorage.getItem(KEY);
  const res = await fetch(`${BASE}/api/${encodeURIComponent(op)}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(payload ?? {}),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "Error de red");
  if (op === "auth:login" && data.token) localStorage.setItem(KEY, data.token);
  if (op === "auth:logout") localStorage.removeItem(KEY);
  return data.result;
}

export async function enablePush() {
  const reg = await navigator.serviceWorker.ready;
  if ((await Notification.requestPermission()) !== "granted") throw new Error("Permiso de notificaciones denegado");
  const key = await call("push:get-key");
  const pad = "=".repeat((4 - (key.length % 4)) % 4);
  const bytes = Uint8Array.from(atob((key + pad).replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
  const sub = (await reg.pushManager.getSubscription()) || (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes }));
  await call("push:subscribe", sub.toJSON());
}
