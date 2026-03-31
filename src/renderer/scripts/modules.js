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
  const adminCard = document.getElementById("adminModuleCard");

  if (nameElement) {
    const displayName = [session.firstName, session.lastName].filter(Boolean).join(" ") || session.username;
    nameElement.textContent = displayName;
  }

  if (roleElement) {
    roleElement.textContent = session.isSuperuser
      ? "Perfil superusuario"
      : session.isStaff
        ? "Perfil administrador"
        : "Perfil operativo";
  }

  if (adminCard && (session.isStaff || session.isSuperuser)) {
    adminCard.hidden = false;
  }
})();
