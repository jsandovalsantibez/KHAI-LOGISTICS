// Reemplaza el preload de Electron: expone window.khai usando la API HTTP de KHAI-DEV.
(function () {
  const KEY = "khai.token";
  async function call(op, payload) {
    const token = localStorage.getItem(KEY);
    const res = await fetch("/api/" + encodeURIComponent(op), {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(token ? { Authorization: "Bearer " + token } : {}) },
      body: payload === undefined ? "{}" : JSON.stringify(payload),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || "Error de red");
    if (op === "auth:login" && data.token) localStorage.setItem(KEY, data.token);
    if (op === "auth:logout") localStorage.removeItem(KEY);
    return data.result;
  }
  const c = (op) => (p) => call(op, p);
  window.khai = {
    app: { getInfo: c("app:get-info"), getCatalog: c("app:get-catalog") },
    window: { setMode: async () => ({ applied: false }) },
    auth: { getSession: c("auth:get-session"), login: c("auth:login"), logout: c("auth:logout") },
    dashboard: { loadState: c("dashboard:get-state"), saveState: c("dashboard:save-state"), clearState: c("dashboard:clear-state") },
    admin: { listUsers: c("admin:list-users"), createUser: c("admin:create-user"), updateUser: c("admin:update-user"), resetUserPassword: c("admin:reset-password") },
    history: { saveExport: c("history:save-export"), listMonth: c("history:list-month"), getExport: c("history:get-export"), getRecord: c("history:get-record") },
    orders: { getInventory: c("orders:get-inventory"), saveInventory: c("orders:save-inventory"), updateThreshold: c("orders:update-threshold"), createOrder: c("orders:create-order"), list: c("orders:list"), get: c("orders:get"), updateStatus: c("orders:update-status") },
    notifications: { list: c("notifications:list"), markRead: c("notifications:read"), markAllRead: c("notifications:read-all") },
    files: {
      saveWorkbook: async (suggestedName, data) => {
        const blob = new Blob([data instanceof Uint8Array ? data : new Uint8Array(data)], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = suggestedName || "movimiento.xlsx";
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(a.href), 5000);
        return { canceled: false, filePath: a.download };
      },
    },
  };
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {});
})();
