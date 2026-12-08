(async () => {
  if (!window.khai?.auth) {
    return;
  }

  await window.khai.window?.setMode?.("login");

  const params = new URLSearchParams(window.location.search);

  const existingSession = await window.khai.auth.getSession();

  if (existingSession) {
    await window.khai.window?.setMode?.("app");
    window.location.replace(resolveTarget());
    return;
  }

  const form = document.getElementById("loginForm");
  const usernameInput = document.getElementById("username");
  const passwordInput = document.getElementById("password");
  const loginAlert = document.getElementById("loginAlert");
  const submitButton = document.getElementById("loginSubmit");

  if (!form) {
    return;
  }

  function getFriendlyLoginMessage(error) {
    const raw = String(error?.message || "").toLowerCase();

    if (!raw) {
      return "No pudimos abrir tu escritorio por ahora. Intenta nuevamente.";
    }

    if (
      raw.includes("incorrect")
      || raw.includes("auth:login")
      || raw.includes("credencial")
      || raw.includes("remote method")
      || raw.includes("invoke")
    ) {
      return "No pudimos abrir tu escritorio con esos datos. Revisa usuario y contrasena y vuelve a intentar.";
    }

    if (raw.includes("debes ingresar")) {
      return "Completa usuario y contrasena para continuar.";
    }

    return "No pudimos iniciar sesion por ahora. Vamos de nuevo en un momento.";
  }

  function resolveTarget() {
    const next = params.get("next");

    if (next === "admin") {
      return "./admin.html";
    }

    if (next === "dashboard") {
      return "./dashboard.html";
    }

    if (next === "history") {
      return "./history.html";
    }

    if (next === "orders") {
      return "./orders.html";
    }

    return "./modules.html";
  }

  form.addEventListener("submit", async (event) => {
    event.preventDefault();

    loginAlert.hidden = true;
    submitButton.disabled = true;
    submitButton.textContent = "Validando...";

    try {
      await window.khai.auth.login({
        username: usernameInput.value,
        password: passwordInput.value,
      });

      await window.khai.window?.setMode?.("app");
      window.location.replace(resolveTarget());
    } catch (error) {
      loginAlert.hidden = false;
      loginAlert.textContent = getFriendlyLoginMessage(error);
      submitButton.disabled = false;
      submitButton.textContent = "Entrar";
    }
  });
})();
