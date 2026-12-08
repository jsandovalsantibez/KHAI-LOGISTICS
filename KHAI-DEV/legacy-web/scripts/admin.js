(async () => {
  if (!window.khai?.admin || !window.khai?.auth) {
    return;
  }

  const session = await window.khai.auth.getSession();

  if (!session || (!session.isStaff && !session.isSuperuser)) {
    window.location.replace("./login.html?next=admin");
    return;
  }

  const catalog = await window.khai.app?.getCatalog?.();
  const state = {
    session,
    catalog: {
      modules: Array.isArray(catalog?.modules) ? catalog.modules : [],
      locations: Array.isArray(catalog?.locations) ? catalog.locations : [],
    },
    users: [],
    selectedUserId: null,
  };

  const el = {
    adminSessionName: document.getElementById("adminSessionName"),
    adminSessionRole: document.getElementById("adminSessionRole"),
    userCount: document.getElementById("userCount"),
    usersTableBody: document.getElementById("usersTableBody"),
    createUserForm: document.getElementById("createUserForm"),
    createUsername: document.getElementById("createUsername"),
    createFirstName: document.getElementById("createFirstName"),
    createLastName: document.getElementById("createLastName"),
    createEmail: document.getElementById("createEmail"),
    createPassword: document.getElementById("createPassword"),
    createIsActive: document.getElementById("createIsActive"),
    createIsStaff: document.getElementById("createIsStaff"),
    createIsSuperuser: document.getElementById("createIsSuperuser"),
    createModuleAccess: document.getElementById("createModuleAccess"),
    createLocationAccess: document.getElementById("createLocationAccess"),
    editCardTitle: document.getElementById("editCardTitle"),
    editUserForm: document.getElementById("editUserForm"),
    editUsername: document.getElementById("editUsername"),
    editFirstName: document.getElementById("editFirstName"),
    editLastName: document.getElementById("editLastName"),
    editEmail: document.getElementById("editEmail"),
    editIsActive: document.getElementById("editIsActive"),
    editIsStaff: document.getElementById("editIsStaff"),
    editIsSuperuser: document.getElementById("editIsSuperuser"),
    editModuleAccess: document.getElementById("editModuleAccess"),
    editLocationAccess: document.getElementById("editLocationAccess"),
    saveUserButton: document.getElementById("saveUserButton"),
    passwordResetForm: document.getElementById("passwordResetForm"),
    resetPassword: document.getElementById("resetPassword"),
    resetPasswordButton: document.getElementById("resetPasswordButton"),
    adminToast: document.getElementById("adminToast"),
  };

  let toastTimer;

  renderAccessOptions("create");
  renderAccessOptions("edit");
  init();

  async function init() {
    renderSessionHero();
    toggleRoleControls();
    resetCreateAccessDefaults();
    await refreshUsers();
    bind();
  }

  function bind() {
    el.createUserForm.addEventListener("submit", handleCreateUser);
    el.editUserForm.addEventListener("submit", handleUpdateUser);
    el.passwordResetForm.addEventListener("submit", handleResetPassword);
    el.usersTableBody.addEventListener("click", handleUserSelection);
    el.createIsStaff.addEventListener("change", () => syncAccessScope("create"));
    el.createIsSuperuser.addEventListener("change", () => syncAccessScope("create"));
    el.editIsStaff.addEventListener("change", () => syncAccessScope("edit"));
    el.editIsSuperuser.addEventListener("change", () => syncAccessScope("edit"));
  }

  function renderSessionHero() {
    el.adminSessionName.textContent = state.session.displayName || state.session.username;
    el.adminSessionRole.textContent = state.session.isSuperuser ? "Superusuario" : "Administrador";
  }

  function renderAccessOptions(scope) {
    const moduleHost = scope === "create" ? el.createModuleAccess : el.editModuleAccess;
    const locationHost = scope === "create" ? el.createLocationAccess : el.editLocationAccess;
    const roleLocked = !state.session.isSuperuser;

    moduleHost.innerHTML = state.catalog.modules.map((moduleDefinition) => `
      <label class="admin-check">
        <input
          type="checkbox"
          value="${escapeHtml(moduleDefinition.key)}"
          data-access-scope="${scope}"
          data-access-type="module"
          data-module-key="${escapeHtml(moduleDefinition.key)}"
          ${moduleDefinition.key === "admin" && roleLocked ? "disabled" : ""}
        >
        <span>${escapeHtml(moduleDefinition.label)}</span>
      </label>
    `).join("");

    locationHost.innerHTML = state.catalog.locations.map((location) => `
      <label class="admin-check">
        <input
          type="checkbox"
          value="${escapeHtml(location.value)}"
          data-access-scope="${scope}"
          data-access-type="location"
        >
        <span>${escapeHtml(location.label)}</span>
      </label>
    `).join("");
  }

  async function refreshUsers(selectedUserId = state.selectedUserId) {
    state.users = await window.khai.admin.listUsers();
    el.userCount.textContent = `${state.users.length} usuario${state.users.length === 1 ? "" : "s"}`;
    renderUsers();

    if (!state.users.length) {
      setSelectedUser(null);
      return;
    }

    const nextSelected = state.users.find((user) => user.id === selectedUserId) || state.users[0];
    setSelectedUser(nextSelected);
  }

  function renderUsers() {
    el.usersTableBody.innerHTML = "";

    if (!state.users.length) {
      el.usersTableBody.innerHTML = `<tr><td colspan="7" class="admin-empty">Aun no hay usuarios cargados.</td></tr>`;
      return;
    }

    const fragment = document.createDocumentFragment();

    state.users.forEach((user) => {
      const row = document.createElement("tr");
      row.dataset.userId = String(user.id);

      if (user.id === state.selectedUserId) {
        row.classList.add("is-selected");
      }

      row.innerHTML = `
        <td>${escapeHtml(user.username)}</td>
        <td>${escapeHtml(user.displayName || user.username)}</td>
        <td>${renderRoleBadge(user)}</td>
        <td>${renderPillList((user.moduleAccess || []).map(resolveModuleLabel))}</td>
        <td>${renderPillList((user.locationAccess || []).map(resolveLocationLabel))}</td>
        <td>${renderStatusBadge(user)}</td>
        <td>${escapeHtml(formatDate(user.lastLogin))}</td>
      `;

      fragment.appendChild(row);
    });

    el.usersTableBody.appendChild(fragment);
  }

  function handleUserSelection(event) {
    const row = event.target.closest("[data-user-id]");

    if (!row) {
      return;
    }

    const userId = Number(row.dataset.userId);
    const user = state.users.find((item) => item.id === userId);
    setSelectedUser(user || null);
    renderUsers();
  }

  function setSelectedUser(user) {
    state.selectedUserId = user?.id || null;

    if (!user) {
      el.editCardTitle.textContent = "Selecciona un usuario";
      el.editUsername.value = "";
      el.editFirstName.value = "";
      el.editLastName.value = "";
      el.editEmail.value = "";
      el.editIsActive.checked = false;
      el.editIsStaff.checked = false;
      el.editIsSuperuser.checked = false;
      setCheckedValues("edit", "module", []);
      setCheckedValues("edit", "location", []);
      toggleEditControls(false);
      renderUsers();
      return;
    }

    el.editCardTitle.textContent = `Editando ${user.displayName || user.username}`;
    el.editUsername.value = user.username;
    el.editFirstName.value = user.firstName || "";
    el.editLastName.value = user.lastName || "";
    el.editEmail.value = user.email || "";
    el.editIsActive.checked = user.isActive;
    el.editIsStaff.checked = user.isStaff;
    el.editIsSuperuser.checked = user.isSuperuser;
    setCheckedValues("edit", "module", user.moduleAccess || []);
    setCheckedValues("edit", "location", user.locationAccess || []);
    toggleEditControls(true);
    syncAccessScope("edit");
    renderUsers();
  }

  function toggleEditControls(enabled) {
    [
      el.editFirstName,
      el.editLastName,
      el.editEmail,
      el.editIsActive,
      el.editIsStaff,
      el.editIsSuperuser,
      ...getAccessInputs("edit", "module"),
      ...getAccessInputs("edit", "location"),
    ].forEach((field) => {
      field.disabled = !enabled || field.dataset.forceDisabled === "true";
    });

    el.saveUserButton.disabled = !enabled;
    el.resetPassword.disabled = !enabled;
    el.resetPasswordButton.disabled = !enabled;
  }

  function toggleRoleControls() {
    const locked = !state.session.isSuperuser;
    el.createIsStaff.disabled = locked;
    el.createIsSuperuser.disabled = locked;
  }

  function resetCreateAccessDefaults() {
    el.createUserForm.reset();
    el.createIsActive.checked = true;
    setCheckedValues("create", "module", ["orders"]);
    setCheckedValues("create", "location", state.catalog.locations[0] ? [state.catalog.locations[0].value] : []);
    syncAccessScope("create");
  }

  function syncAccessScope(scope) {
    const isStaff = scope === "create" ? el.createIsStaff.checked : el.editIsStaff.checked;
    const isSuperuser = scope === "create" ? el.createIsSuperuser.checked : el.editIsSuperuser.checked;
    const allowRoleEdits = state.session.isSuperuser;
    const moduleInputs = getAccessInputs(scope, "module");
    const locationInputs = getAccessInputs(scope, "location");
    const adminModuleInput = moduleInputs.find((input) => input.dataset.moduleKey === "admin");

    moduleInputs.forEach((input) => {
      input.dataset.forceDisabled = (!allowRoleEdits || isSuperuser) ? "true" : "false";
      input.disabled = !allowRoleEdits || isSuperuser;
    });
    locationInputs.forEach((input) => {
      input.dataset.forceDisabled = isSuperuser ? "true" : "false";
      input.disabled = isSuperuser;
    });

    if (isSuperuser) {
      moduleInputs.forEach((input) => {
        input.checked = true;
      });
      locationInputs.forEach((input) => {
        input.checked = true;
      });
      return;
    }

    if (adminModuleInput) {
      adminModuleInput.disabled = !allowRoleEdits || !isStaff;
      adminModuleInput.dataset.forceDisabled = (!allowRoleEdits || !isStaff) ? "true" : "false";

      if (!isStaff) {
        adminModuleInput.checked = false;
      }
    }
  }

  async function handleCreateUser(event) {
    event.preventDefault();

    try {
      await window.khai.admin.createUser({
        username: el.createUsername.value,
        firstName: el.createFirstName.value,
        lastName: el.createLastName.value,
        email: el.createEmail.value,
        password: el.createPassword.value,
        isActive: el.createIsActive.checked,
        isStaff: el.createIsStaff.checked,
        isSuperuser: el.createIsSuperuser.checked,
        moduleAccess: getCheckedValues("create", "module"),
        locationAccess: getCheckedValues("create", "location"),
      });

      resetCreateAccessDefaults();
      showToast("Usuario creado correctamente.", "ok");
      await refreshUsers();
    } catch (error) {
      showToast(error?.message || "No pude crear el usuario.", "err");
    }
  }

  async function handleUpdateUser(event) {
    event.preventDefault();

    if (!state.selectedUserId) {
      return;
    }

    try {
      await window.khai.admin.updateUser({
        userId: state.selectedUserId,
        firstName: el.editFirstName.value,
        lastName: el.editLastName.value,
        email: el.editEmail.value,
        isActive: el.editIsActive.checked,
        isStaff: el.editIsStaff.checked,
        isSuperuser: el.editIsSuperuser.checked,
        moduleAccess: getCheckedValues("edit", "module"),
        locationAccess: getCheckedValues("edit", "location"),
      });

      state.session = await window.khai.auth.getSession();
      renderSessionHero();
      updateMainNavUserChip();
      showToast("Usuario actualizado.", "ok");
      await refreshUsers(state.selectedUserId);
    } catch (error) {
      showToast(error?.message || "No pude guardar los cambios.", "err");
    }
  }

  async function handleResetPassword(event) {
    event.preventDefault();

    if (!state.selectedUserId) {
      return;
    }

    try {
      await window.khai.admin.resetUserPassword({
        userId: state.selectedUserId,
        newPassword: el.resetPassword.value,
      });

      el.resetPassword.value = "";
      showToast("Contrasena actualizada correctamente.", "ok");
    } catch (error) {
      showToast(error?.message || "No pude resetear la contrasena.", "err");
    }
  }

  function getAccessInputs(scope, type) {
    return Array.from(document.querySelectorAll(`[data-access-scope="${scope}"][data-access-type="${type}"]`));
  }

  function getCheckedValues(scope, type) {
    return getAccessInputs(scope, type).filter((input) => input.checked).map((input) => input.value);
  }

  function setCheckedValues(scope, type, values) {
    const lookup = new Set(values);
    getAccessInputs(scope, type).forEach((input) => {
      input.checked = lookup.has(input.value);
    });
  }

  function resolveModuleLabel(moduleKey) {
    return state.catalog.modules.find((moduleDefinition) => moduleDefinition.key === moduleKey)?.label || moduleKey;
  }

  function resolveLocationLabel(locationValue) {
    return state.catalog.locations.find((location) => location.value === locationValue)?.label || locationValue;
  }

  function renderRoleBadge(user) {
    const label = user.isSuperuser ? "Superusuario" : user.isStaff ? "Admin" : "Usuario";
    const cls = user.isSuperuser || user.isStaff ? "admin-badge admin-badge--admin" : "admin-badge admin-badge--user";
    return `<span class="${cls}">${escapeHtml(label)}</span>`;
  }

  function renderStatusBadge(user) {
    const label = user.isActive ? "Activo" : "Inactivo";
    const cls = user.isActive ? "admin-badge admin-badge--ok" : "admin-badge admin-badge--off";
    return `<span class="${cls}">${escapeHtml(label)}</span>`;
  }

  function renderPillList(values) {
    if (!values.length) {
      return `<span class="admin-pill">Sin asignar</span>`;
    }

    return `<div class="admin-pill-list">${values.map((value) => `<span class="admin-pill">${escapeHtml(value)}</span>`).join("")}</div>`;
  }

  function formatDate(value) {
    if (!value) {
      return "Nunca";
    }

    const normalized = String(value).replace(" ", "T");
    const date = new Date(normalized);

    if (Number.isNaN(date.getTime())) {
      return value;
    }

    return date.toLocaleString("es-CL");
  }

  function escapeHtml(value) {
    return String(value ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function showToast(message, type = "") {
    clearTimeout(toastTimer);
    el.adminToast.textContent = message;
    el.adminToast.className = `admin-toast show ${type}`.trim();
    toastTimer = setTimeout(() => {
      el.adminToast.className = "admin-toast";
    }, 3200);
  }

  function updateMainNavUserChip() {
    const chip = document.querySelector(".main-nav__user");

    if (chip && state.session) {
      chip.textContent = state.session.displayName || state.session.username;
    }
  }
})();
