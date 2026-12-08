(async () => {
  if (!window.khai?.auth) {
    return;
  }

  const session = await window.khai.auth.getSession();

  if (!session) {
    return;
  }

  const nameElement = document.getElementById("modulesSessionName");
  const roleElement = document.getElementById("modulesSessionRole");
  const moduleCards = Array.from(document.querySelectorAll("[data-module-card]"));
  const allowedModules = new Set(
    session.isSuperuser
      ? ["dashboard", "history", "orders", "admin"]
      : Array.isArray(session.moduleAccess)
        ? session.moduleAccess
        : [],
  );

  if (nameElement) {
    nameElement.textContent = session.displayName || [session.firstName, session.lastName].filter(Boolean).join(" ") || session.username;
  }

  if (roleElement) {
    roleElement.textContent = session.isSuperuser
      ? "Perfil superusuario"
      : session.isStaff
        ? "Perfil administrador"
        : "Perfil operativo";
  }

  moduleCards.forEach((card) => {
    const moduleKey = String(card.dataset.moduleCard || "").trim();
    const isAllowed = Boolean(moduleKey) && allowedModules.has(moduleKey);
    card.hidden = !isAllowed;
    card.setAttribute("aria-hidden", isAllowed ? "false" : "true");
    card.style.display = isAllowed ? "" : "none";
  });
})();
