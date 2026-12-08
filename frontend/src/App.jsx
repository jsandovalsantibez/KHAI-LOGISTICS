import { useEffect, useState } from "react";
import { call, enablePush } from "./api.js";
import Orders from "./Orders.jsx";
import Logistics from "./Logistics.jsx";
import History from "./History.jsx";
import Admin from "./Admin.jsx";

const VIEWS = [["orders", "Pedidos", Orders], ["dashboard", "Logística", Logistics], ["history", "Historial", History], ["admin", "Admin", Admin]];

function Login({ onDone }) {
  const [u, setU] = useState("");
  const [p, setP] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true); setErr("");
    try { onDone(await call("auth:login", { username: u, password: p })); }
    catch (x) { setErr(x.message); setBusy(false); }
  };
  return (
    <form className="card login" onSubmit={submit}>
      <img src="/assets/ragnar-logo.png" alt="" height="64" />
      <h1>Khai Logistic</h1>
      <input placeholder="Usuario" value={u} onChange={(e) => setU(e.target.value)} autoCapitalize="none" />
      <input placeholder="Contraseña" type="password" value={p} onChange={(e) => setP(e.target.value)} />
      {err && <p className="err">{err}</p>}
      <button disabled={busy}>{busy ? "Entrando…" : "Entrar"}</button>
    </form>
  );
}

export default function App() {
  const [session, setSession] = useState(undefined);
  const [notes, setNotes] = useState([]);
  const [msg, setMsg] = useState("");
  const [view, setView] = useState(location.hash.slice(1) || "orders");

  useEffect(() => { call("auth:get-session").then(setSession).catch(() => setSession(null)); }, []);
  useEffect(() => {
    if (!session) return;
    const load = () => call("notifications:list").then((r) => setNotes(r?.items || r || [])).catch(() => {});
    load();
    const t = setInterval(load, 60000);
    return () => clearInterval(t);
  }, [session]);

  if (session === undefined) return <p className="center">Cargando…</p>;
  if (!session) return <Login onDone={setSession} />;
  const unread = (Array.isArray(notes) ? notes : []).filter((n) => !n.isRead);

  const allowed = VIEWS.filter(([k]) => session.isSuperuser || (k === "admin" ? session.isStaff && session.moduleAccess.includes(k) : session.moduleAccess.includes(k)));
  const Current = (allowed.find(([k]) => k === view) || allowed[0] || VIEWS[0])[2];

  return (
    <>
      <header>
        <strong>Khai</strong>
        <nav>{allowed.map(([k, t]) => <button key={k} className={k === view ? "tab on" : "tab"} onClick={() => { setView(k); location.hash = k; }}>{t}</button>)}</nav>
        <span className="grow" />
        {"PushManager" in window && <button className="ghost" onClick={() => enablePush().then(() => setMsg("Avisos activados")).catch((e) => setMsg(e.message))}>🔔 Avisos</button>}
        <button className="ghost" onClick={() => call("auth:logout").then(() => setSession(null))}>Salir ({session.displayName})</button>
      </header>
      {msg && <p className="toast" onClick={() => setMsg("")}>{msg}</p>}
      {unread.length > 0 && (
        <section className="card notes">
          {unread.slice(0, 3).map((n) => <div key={n.id}><b>{n.title}</b> {n.message}</div>)}
          <button className="ghost" onClick={() => call("notifications:read-all").then(() => setNotes([]))}>Marcar leídas</button>
        </section>
      )}
      <Current session={session} />
    </>
  );
}
