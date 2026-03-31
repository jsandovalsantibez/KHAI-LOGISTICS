(async () => {
  if (!window.khai?.admin || !window.khai?.auth) {
    return;
  }

  const session = await window.khai.auth.getSession();

  if (!session || (!session.isStaff && !session.isSuperuser)) {
    window.location.replace("./login.html?next=admin");
    return;
  }

  const state = {
    session,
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
    editCardTitle: document.getElementById("editCardTitle"),
    editUserForm: document.getElementById("editUserForm"),
    editUsername: document.getElementById("editUsername"),
    editFirstName: document.getElementById("editFirstName"),
    editLastName: document.getElementById("editLastName"),
    editEmail: document.getElementById("editEmail"),
    editIsActive: document.getElementById("editIsActive"),
    editIsStaff: document.getElementById("editIsStaff"),
    editIsSuperuser: document.getElementById("editIsSuperuser"),
    saveUserButton: document.getElementById("saveUserButton"),
    passwordResetForm: document.getElementById("passwordResetForm"),
    resetPassword: document.getElementById("resetPassword"),
    resetPasswordButton: document.getElementById("resetPasswordButton"),
    adminToast: document.getElementById("adminToast"),
  };

  let toastTimer;

  init();

  async function init() {
    el.adminSessionName.textContent = session.username;
    el.adminSessionRole.textContent = session.isSuperuser ? "Superusuario" : "Administrador";
    el.createIsStaff.disabled = !session.isSuperuser;
    el.createIsSuperuser.disabled = !session.isSuperuser;
    await refreshUsers();
    bind();
  }

  function bind() {
    el.createUserForm.addEventListener("submit", handleCreateUser);
    el.editUserForm.addEventListener("submit", handleUpdateUser);
    el.passwordResetForm.addEventListener("submit", handleResetPassword);
    el.usersTableBody.addEventListener("click", handleUserSelection);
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
      el.usersTableBody.innerHTML = `<tr><td colspan="5" class="admin-empty">Aun no hay usuarios cargados.</td></tr>`;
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
        <td>${escapeHtml([user.firstName, user.lastName].filter(Boolean).join(" ") || "-")}</td>
        <td>${renderRoleBadge(user)}</td>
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
      toggleEditControls(false);
      renderUsers();
      return;
    }

    el.editCardTitle.textContent = `Editando ${user.username}`;
    el.editUsername.value = user.username;
    el.editFirstName.value = user.firstName || "";
    el.editLastName.value = user.lastName || "";
    el.editEmail.value = user.email || "";
    el.editIsActive.checked = user.isActive;
    el.editIsStaff.checked = user.isStaff;
    el.editIsSuperuser.checked = user.isSuperuser;

    toggleEditControls(true);

    const rolesLocked = !state.session.isSuperuser;
    el.editIsActive.disabled = rolesLocked;
    el.editIsStaff.disabled = rolesLocked;
    el.editIsSuperuser.disabled = rolesLocked;
    renderUsers();
  }

  function toggleEditControls(enabled) {
    [el.editFirstName, el.editLastName, el.editEmail, el.editIsActive, el.editIsStaff, el.editIsSuperuser].forEach((field) => {
      field.disabled = !enabled;
    });

    el.saveUserButton.disabled = !enabled;
    el.resetPassword.disabled = !enabled;
    el.resetPasswordButton.disabled = !enabled;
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
      });

      el.createUserForm.reset();
      el.createIsActive.checked = true;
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
      });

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
})();
