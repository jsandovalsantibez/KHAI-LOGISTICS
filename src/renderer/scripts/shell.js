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

  applyTheme(resolveTheme());
  bindThemeToggle();

  const session = await window.khai.auth.getSession();
  const requiresAuth = body.dataset.requiresAuth === "true";
  const requiresAdmin = body.dataset.requiresAdmin === "true";

  if (body.dataset.view === "login") {
    await window.khai.window?.setMode?.("login");
  } else if (session) {
    await window.khai.window?.setMode?.("app");
  }

  if (requiresAuth && !session) {
    const next = body.dataset.view === "admin"
      ? "admin"
      : body.dataset.view === "history"
        ? "history"
      : body.dataset.view === "dashboard"
        ? "dashboard"
        : "modules";
    window.location.replace(`./login.html?next=${encodeURIComponent(next)}`);
    return;
  }

  if (requiresAdmin && (!session || (!session.isStaff && !session.isSuperuser))) {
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
