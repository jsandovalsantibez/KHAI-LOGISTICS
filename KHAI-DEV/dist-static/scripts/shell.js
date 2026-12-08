(async () => {
  const THEME_KEY = "khai-theme";

  if (!window.khai?.auth) {
    return;
  }

  const body = document.body;
  const root = document.documentElement;
  const logoutButton = document.querySelector("[data-logout-button]");
  const themeToggle = document.querySelector("[data-theme-toggle]");
  const themeToggleLabel = document.querySelector("[data-theme-toggle-label]");
  const notificationHost = document.getElementById("siteNotifications");

  applyTheme(resolveTheme());
  bindThemeToggle();

  const session = await window.khai.auth.getSession();
  const catalog = session && window.khai.app?.getCatalog ? await safeInvoke(() => window.khai.app.getCatalog()) : null;
  const requiresAuth = body.dataset.requiresAuth === "true";
  const requiresAdmin = body.dataset.requiresAdmin === "true";
  const requiredModule = String(body.dataset.requiredModule || "").trim();

  if (body.dataset.view === "login") {
    await window.khai.window?.setMode?.("login");
  } else if (session) {
    await window.khai.window?.setMode?.("app");
  }

  if (requiresAuth && !session) {
    window.location.replace(`./login.html?next=${encodeURIComponent(resolveNextFromView(body.dataset.view))}`);
    return;
  }

  if (requiresAdmin && (!session || (!session.isStaff && !session.isSuperuser))) {
    window.location.replace("./modules.html");
    return;
  }

  if (requiredModule && session && !hasModuleAccess(session, requiredModule)) {
    window.location.replace("./modules.html");
    return;
  }

  if (logoutButton) {
    if (session) {
      logoutButton.hidden = false;
      logoutButton.addEventListener("click", async () => {
        await window.khai.auth.logout();
        await window.khai.window?.setMode?.("login");
        window.location.replace("./login.html");
      });
    } else {
      logoutButton.hidden = true;
    }
  }

  bindNotificationRefresh(notificationHost, session);
  await renderNotifications(notificationHost, session);

  function bindThemeToggle() {
    if (!themeToggle) {
      return;
    }

    themeToggle.addEventListener("click", () => {
      const nextTheme = root.dataset.theme === "light" ? "dark" : "light";
      applyTheme(nextTheme);

      try {
        window.localStorage.setItem(THEME_KEY, nextTheme);
      } catch (error) {
        return;
      }
    });
  }

  function resolveTheme() {
    try {
      const savedTheme = window.localStorage.getItem(THEME_KEY);

      if (savedTheme === "light" || savedTheme === "dark") {
        return savedTheme;
      }
    } catch (error) {
      return "dark";
    }

    return "dark";
  }

  function applyTheme(theme) {
    root.dataset.theme = theme === "light" ? "light" : "dark";

    if (themeToggleLabel) {
      themeToggleLabel.textContent = root.dataset.theme === "light" ? "Oscuro" : "Claro";
    }
  }
})();

function resolveNextFromView(view) {
  if (view === "admin") return "admin";
  if (view === "dashboard") return "dashboard";
  if (view === "history") return "history";
  if (view === "orders") return "orders";
  return "modules";
}

function hasModuleAccess(session, moduleKey) {
  if (!session) {
    return false;
  }

  if (session.isSuperuser) {
    return true;
  }

  return Array.isArray(session.moduleAccess) && session.moduleAccess.includes(moduleKey);
}

function bindNotificationRefresh(host, session) {
  if (!host || !session) {
    return;
  }

  window.addEventListener("khai:refresh-notifications", async () => {
    await renderNotifications(host, session);
  });
}

async function renderNotifications(host, session) {
  if (!host) {
    return;
  }

  if (!session || !window.khai?.notifications) {
    host.hidden = true;
    host.innerHTML = "";
    return;
  }

  const payload = await safeInvoke(() => window.khai.notifications.list());
  const unreadCount = Number(payload?.unreadCount || 0);
  const items = Array.isArray(payload?.items) ? payload.items : [];

  host.hidden = false;
  host.innerHTML = `
    <button class="notification-button" type="button" data-notification-toggle>
      <span>Notificaciones</span>
      <span class="notification-badge ${unreadCount ? "notification-badge--live" : ""}">${unreadCount}</span>
    </button>
    <div class="notification-panel" data-notification-panel hidden>
      <div class="notification-head">
        <div>
          <strong>Notificaciones</strong>
          <small>${unreadCount ? `${unreadCount} sin leer` : "Todo al dia"}</small>
        </div>
        <button class="notification-link" type="button" data-notification-read-all ${unreadCount ? "" : "disabled"}>Marcar todo</button>
      </div>
      <div class="notification-list">
        ${items.length ? items.map((item) => `
          <article class="notification-item ${item.isRead ? "" : "notification-item--unread"}" data-notification-id="${item.id}">
            <div class="notification-item__head">
              <strong>${escapeHtml(item.title)}</strong>
              <span>${escapeHtml(formatNotificationDate(item.createdAt))}</span>
            </div>
            <p>${escapeHtml(item.message)}</p>
            <div class="notification-item__actions">
              <button class="notification-link" type="button" data-notification-open="${item.id}">Abrir</button>
              ${item.isRead ? "" : `<button class="notification-link" type="button" data-notification-read="${item.id}">Marcar leida</button>`}
            </div>
          </article>
        `).join("") : `<div class="notification-empty">Aun no tienes notificaciones.</div>`}
      </div>
    </div>
  `;

  const toggleButton = host.querySelector("[data-notification-toggle]");
  const panel = host.querySelector("[data-notification-panel]");
  const readAllButton = host.querySelector("[data-notification-read-all]");

  toggleButton?.addEventListener("click", (event) => {
    event.stopPropagation();
    const nextHidden = !panel.hidden;
    closeAllNotificationPanels();
    panel.hidden = nextHidden;
  });

  readAllButton?.addEventListener("click", async (event) => {
    event.preventDefault();
    await safeInvoke(() => window.khai.notifications.markAllRead());
    await renderNotifications(host, session);
  });

  host.querySelectorAll("[data-notification-read]").forEach((button) => {
    button.addEventListener("click", async (event) => {
      event.preventDefault();
      event.stopPropagation();
      await safeInvoke(() => window.khai.notifications.markRead({
        notificationId: Number(button.dataset.notificationRead),
      }));
      await renderNotifications(host, session);
    });
  });

  host.querySelectorAll("[data-notification-open]").forEach((button) => {
    button.addEventListener("click", async (event) => {
      event.preventDefault();
      event.stopPropagation();
      const article = button.closest("[data-notification-id]");
      const notificationId = Number(button.dataset.notificationOpen);
      const item = items.find((entry) => entry.id === notificationId);

      if (article && !item?.isRead) {
        await safeInvoke(() => window.khai.notifications.markRead({ notificationId }));
      }

      navigateFromNotification(item);
    });
  });

  if (host._notificationCloseHandler) {
    document.removeEventListener("click", host._notificationCloseHandler);
  }

  host._notificationCloseHandler = (event) => {
    if (!host.contains(event.target)) {
      panel.hidden = true;
    }
  };

  document.addEventListener("click", host._notificationCloseHandler);
}

function closeAllNotificationPanels() {
  document.querySelectorAll("[data-notification-panel]").forEach((panel) => {
    panel.hidden = true;
  });
}

function navigateFromNotification(item) {
  if (!item) {
    return;
  }

  if (item.entityType === "order" && item.entityId) {
    window.location.href = `./orders.html?order=${encodeURIComponent(String(item.entityId))}`;
    return;
  }

  window.location.href = "./modules.html";
}

function formatNotificationDate(value) {
  if (!value) {
    return "Ahora";
  }

  const normalized = String(value).replace(" ", "T");
  const date = new Date(normalized);

  if (Number.isNaN(date.getTime())) {
    return value;
  }

  return date.toLocaleString("es-CL", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

async function safeInvoke(task) {
  try {
    return await task();
  } catch (error) {
    return null;
  }
}
