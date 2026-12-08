import { useEffect, useState } from "react";
import { call } from "./api.js";

const toggle = (list, v) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
const blank = { username: "", firstName: "", lastName: "", email: "", password: "", isActive: true, isStaff: false, isSuperuser: false, moduleAccess: [], locationAccess: [] };

function Access({ cat, f, set }) {
  return (
    <>
      <div className="row"><b>Módulos:</b>{cat.modules.map((m) => <label key={m.key}><input type="checkbox" checked={f.moduleAccess.includes(m.key)} onChange={() => set({ ...f, moduleAccess: toggle(f.moduleAccess, m.key) })} /> {m.label}</label>)}</div>
      <div className="row"><b>Locales:</b>{cat.locations.map((l) => <label key={l.value}><input type="checkbox" checked={f.locationAccess.includes(l.value)} onChange={() => set({ ...f, locationAccess: toggle(f.locationAccess, l.value) })} /> {l.label}</label>)}</div>
      <div className="row">
        {[["isActive", "Activo"], ["isStaff", "Staff"], ["isSuperuser", "Superusuario"]].map(([k, t]) => <label key={k}><input type="checkbox" checked={f[k]} onChange={(e) => set({ ...f, [k]: e.target.checked })} /> {t}</label>)}
      </div>
    </>
  );
}

export default function Admin() {
  const [cat, setCat] = useState(null);
  const [users, setUsers] = useState([]);
  const [form, setForm] = useState(blank);
  const [edit, setEdit] = useState(null);
  const [pw, setPw] = useState("");
  const [msg, setMsg] = useState("");

  const load = () => call("admin:list-users").then(setUsers).catch((e) => setMsg(e.message));
  useEffect(() => { call("app:get-catalog").then(setCat); load(); }, []);
  const run = (fn, ok) => fn.then(() => { setMsg(ok); load(); }).catch((e) => setMsg(e.message));
  if (!cat) return null;

  return (
    <main>
      {msg && <p className="toast" onClick={() => setMsg("")}>{msg}</p>}
      <h2>Usuarios</h2>
      {users.map((u) => (
        <div className="item pick" key={u.id} onClick={() => { setEdit({ ...u }); setPw(""); }}>
          <div className="grow"><b>{u.displayName}</b> <small>{u.username} · {u.isSuperuser ? "superusuario" : u.isStaff ? "staff" : "usuario"} · {u.isActive ? "activo" : "inactivo"}</small></div>
        </div>
      ))}
      {edit && (
        <section className="card form">
          <h3>Editar {edit.username}</h3>
          <div className="row">
            <input placeholder="Nombre" value={edit.firstName} onChange={(e) => setEdit({ ...edit, firstName: e.target.value })} />
            <input placeholder="Apellido" value={edit.lastName} onChange={(e) => setEdit({ ...edit, lastName: e.target.value })} />
            <input placeholder="Email" value={edit.email} onChange={(e) => setEdit({ ...edit, email: e.target.value })} />
          </div>
          <Access cat={cat} f={edit} set={setEdit} />
          <div className="row">
            <button onClick={() => run(call("admin:update-user", { userId: edit.id, ...edit }), "Usuario actualizado.")}>Guardar</button>
            <input type="password" placeholder="Nueva contraseña" value={pw} onChange={(e) => setPw(e.target.value)} />
            <button className="ghost" onClick={() => run(call("admin:reset-password", { userId: edit.id, newPassword: pw }).then(() => setPw("")), "Contraseña actualizada.")}>Cambiar contraseña</button>
            <button className="ghost" onClick={() => setEdit(null)}>Cerrar</button>
          </div>
        </section>
      )}
      <section className="card form">
        <h3>Nuevo usuario</h3>
        <div className="row">
          {["username", "firstName", "lastName", "email"].map((k) => <input key={k} placeholder={{ username: "Usuario", firstName: "Nombre", lastName: "Apellido", email: "Email" }[k]} value={form[k]} onChange={(e) => setForm({ ...form, [k]: e.target.value })} />)}
          <input type="password" placeholder="Contraseña" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
        </div>
        <Access cat={cat} f={form} set={setForm} />
        <button onClick={() => run(call("admin:create-user", form).then(() => setForm(blank)), "Usuario creado.")}>Crear usuario</button>
      </section>
    </main>
  );
}
