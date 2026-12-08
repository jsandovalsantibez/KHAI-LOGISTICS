import { useEffect, useMemo, useRef, useState } from "react";
import { call, enablePush } from "./api.js";
import { Icon, ToastProvider, useToast } from "./ui.jsx";
import { ago } from "./util.js";
import Dashboard from "./Dashboard.jsx";
import Orders from "./Orders.jsx";
import Logistics from "./Logistics.jsx";
import History from "./History.jsx";
import Admin from "./Admin.jsx";

const VIEWS = [
  { key: "inicio", label: "Inicio", icon: "home", mod: null, C: Dashboard },
  { key: "orders", label: "Pedidos", icon: "orders", mod: "orders", C: Orders },
  { key: "dashboard", label: "Logística", icon: "truck", mod: "dashboard", C: Logistics },
  { key: "history", label: "Historial", icon: "history", mod: "history", C: History },
  { key: "admin", label: "Usuarios", icon: "users", mod: "admin", C: Admin },
];

function Login({ onDone }) {
  const [u, setU] = useState(""), [p, setP] = useState(""), [err, setErr] = useState(""), [busy, setBusy] = useState(false);
  const submit = async (e) => {
    e.preventDefault(); setBusy(true); setErr("");
    try { onDone(await call("auth:login", { username: u, password: p })); } catch (x) { setErr(x.message); setBusy(false); }
  };
  return (
    <div className="login">
      <div className="login__panel">
        <img className="login__logo" src="/assets/ragnar-logo.png" alt="Khai Logistic" />
        <div><h1>Bienvenido a Khai</h1><p className="muted">Inventario, pedidos y logística de Mayorista Ragnar en un solo lugar.</p></div>
        <form className="grid" style={{ gap: 12 }} onSubmit={submit}>
          <label className="field">Usuario<input value={u} onChange={(e) => setU(e.target.value)} autoCapitalize="none" autoComplete="username" autoFocus /></label>
          <label className="field">Contraseña<input type="password" value={p} onChange={(e) => setP(e.target.value)} autoComplete="current-password" /></label>
          {err && <p className="err">{err}</p>}
          <button className="btn" disabled={busy || !u || !p}>{busy ? "Entrando…" : "Entrar"}</button>
        </form>
      </div>
      <div className="login__art" />
    </div>
  );
}

function Notifications({ go }) {
  const [data, setData] = useState({ unreadCount: 0, items: [] });
  const [open, setOpen] = useState(false);
  const box = useRef();
  const load = () => call("notifications:list").then(setData).catch(() => {});
  useEffect(() => { load(); const t = setInterval(load, 45000); return () => clearInterval(t); }, []);
  useEffect(() => {
    const close = (e) => box.current && !box.current.contains(e.target) && setOpen(false);
    document.addEventListener("mousedown", close); return () => document.removeEventListener("mousedown", close);
  }, []);
  const click = (n) => {
    call("notifications:read", { notificationId: n.id, id: n.id }).then(load);
    setOpen(false); go(n.entityType === "order" ? "orders" : n.typeKey === "stock-low" ? "orders" : "inicio");
  };
  return (
    <div ref={box} style={{ position: "relative" }}>
      <button className="icon-btn" onClick={() => { setOpen(!open); load(); }} aria-label="Notificaciones">
        <Icon n="bell" />{data.unreadCount > 0 && <span className="dot-badge">{data.unreadCount}</span>}
      </button>
      {open && (
        <div className="notes">
          <header><b>Notificaciones</b><button className="btn btn--ghost btn--sm" onClick={() => call("notifications:read-all").then(load)}>Marcar todas</button></header>
          {data.items.length === 0 && <p className="empty">Todo al día 🎉</p>}
          {data.items.map((n) => (
            <div key={n.id} className={`note ${n.isRead ? "" : "unread"}`} onClick={() => click(n)}>
              <span className="ico" style={{ "--c": n.typeKey === "stock-low" ? "var(--bad)" : "var(--brand)" }}><Icon n={n.typeKey === "stock-low" ? "alert" : "orders"} size={18} /></span>
              <div><b>{n.title}</b><div>{n.message}</div><small>{ago(n.createdAt)}</small></div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function Shell({ session, onLogout }) {
  const toast = useToast();
  const allowed = useMemo(() => VIEWS.filter((v) => !v.mod || session.isSuperuser || (v.mod === "admin" ? session.isStaff && session.moduleAccess.includes("admin") : session.moduleAccess.includes(v.mod))), [session]);
  const parse = () => location.hash.replace(/^#\/?/, "") || "inicio";
  const [view, setView] = useState(parse());
  const [collapsed, setCollapsed] = useState(localStorage.getItem("khai.side") === "1");
  const [open, setOpen] = useState(false);
  const [theme, setTheme] = useState(localStorage.getItem("khai.theme") || "light");
  useEffect(() => { const h = () => { setView(parse()); setOpen(false); }; window.addEventListener("hashchange", h); return () => window.removeEventListener("hashchange", h); }, []);
  useEffect(() => { document.documentElement.dataset.theme = theme; localStorage.setItem("khai.theme", theme); }, [theme]);
  const go = (k) => { location.hash = `/${k}`; setOpen(false); };
  const current = allowed.find((v) => v.key === view) || allowed[0];
  const C = current.C;
  const toggleSide = () => setCollapsed((c) => { localStorage.setItem("khai.side", c ? "0" : "1"); return !c; });

  return (
    <div className={`app ${collapsed ? "collapsed" : ""} ${open ? "open" : ""}`}>
      <aside className="sidebar">
        <div className="brand">
          <div className="brand__logo"><img src="/assets/ragnar-logo.png" alt="Khai" /></div>
          <div className="brand__name"><strong>KHAI</strong><small>Logistic</small></div>
        </div>
        <nav className="nav">
          <div className="nav__label">Menú</div>
          {allowed.map((v) => (
            <button key={v.key} className={`nav__item ${current.key === v.key ? "on" : ""}`} onClick={() => go(v.key)} title={v.label}>
              <Icon n={v.icon} /><span>{v.label}</span>
            </button>
          ))}
        </nav>
        <div className="sidebar__foot">
          <div className="userbox">
            <div className="avatar">{(session.displayName || "?")[0]}</div>
            <div><b>{session.displayName}</b><small>{session.isSuperuser ? "Superusuario" : session.isStaff ? "Staff" : "Usuario"}</small></div>
          </div>
          <button className="collapse-btn" onClick={toggleSide} aria-label="Contraer menú"><Icon n="chevron" size={18} /></button>
        </div>
      </aside>
      <div className="scrim" onClick={() => setOpen(false)} />
      <div className="main">
        <header className="topbar">
          <button className="icon-btn burger" onClick={() => setOpen(true)} aria-label="Menú"><Icon n="menu" /></button>
          <span className="topbar__title">{current.label}</span>
          <span className="grow" />
          {"PushManager" in window && <button className="btn btn--ghost btn--sm hide-sm" onClick={() => enablePush().then(() => toast("Avisos activados en este dispositivo")).catch((e) => toast(e.message, "err"))}>Activar avisos</button>}
          <button className="icon-btn" onClick={() => setTheme(theme === "light" ? "dark" : "light")} aria-label="Tema"><Icon n={theme === "light" ? "moon" : "sun"} /></button>
          <Notifications go={go} />
          <button className="icon-btn" onClick={onLogout} aria-label="Salir" title="Salir"><Icon n="logout" /></button>
        </header>
        <main className="content" key={current.key}><C session={session} go={go} /></main>
      </div>
    </div>
  );
}

export default function App() {
  const [session, setSession] = useState(undefined);
  useEffect(() => { call("auth:get-session").then(setSession).catch(() => setSession(null)); }, []);
  if (session === undefined) return <div className="skeleton" style={{ height: "100vh", borderRadius: 0 }} />;
  return (
    <ToastProvider>
      {session ? <Shell session={session} onLogout={() => call("auth:logout").then(() => { setSession(null); location.hash = ""; })} /> : <Login onDone={setSession} />}
    </ToastProvider>
  );
}
