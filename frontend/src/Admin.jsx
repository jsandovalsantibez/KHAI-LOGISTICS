import { useEffect, useState } from "react";
import { call } from "./api.js";
import { Badge, Card, Modal, PageHead, Icon, useToast } from "./ui.jsx";

const toggle = (list, v) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
const blank = { username: "", firstName: "", lastName: "", email: "", password: "", isActive: true, isStaff: false, isSuperuser: false, moduleAccess: [], locationAccess: [] };

function Access({ cat, f, set }) {
  return (
    <div className="grid" style={{ gap: 12 }}>
      <div><b>Módulos</b><div className="row" style={{ marginTop: 6 }}>{cat.modules.map((m) => <label key={m.key}><input type="checkbox" checked={f.moduleAccess.includes(m.key)} onChange={() => set({ ...f, moduleAccess: toggle(f.moduleAccess, m.key) })} />{m.label}</label>)}</div></div>
      <div><b>Locales</b><div className="row" style={{ marginTop: 6 }}>{cat.locations.map((l) => <label key={l.value}><input type="checkbox" checked={f.locationAccess.includes(l.value)} onChange={() => set({ ...f, locationAccess: toggle(f.locationAccess, l.value) })} />{l.label}</label>)}</div></div>
      <div className="row">{[["isActive", "Activo"], ["isStaff", "Staff (administra usuarios)"], ["isSuperuser", "Superusuario"]].map(([k, t]) => <label key={k}><input type="checkbox" checked={f[k]} onChange={(e) => set({ ...f, [k]: e.target.checked })} />{t}</label>)}</div>
    </div>
  );
}

export default function Admin() {
  const toast = useToast();
  const [cat, setCat] = useState(null);
  const [users, setUsers] = useState([]);
  const [form, setForm] = useState(blank);
  const [creating, setCreating] = useState(false);
  const [edit, setEdit] = useState(null);
  const [pw, setPw] = useState("");

  const load = () => call("admin:list-users").then(setUsers).catch((e) => toast(e.message, "err"));
  useEffect(() => { call("app:get-catalog").then(setCat); load(); }, []);
  const run = (p, ok, after) => p.then(() => { toast(ok); load(); after && after(); }).catch((e) => toast(e.message, "err"));
  if (!cat) return null;
  const field = (f, set, k, label, type = "text") => <label className="field grow">{label}<input type={type} value={f[k]} onChange={(e) => set({ ...f, [k]: e.target.value })} /></label>;

  return (
    <>
      <PageHead title="Usuarios" subtitle="Permisos por módulo y por local.">
        <button className="btn" onClick={() => setCreating(true)}><Icon n="plus" size={18} />Nuevo usuario</button>
      </PageHead>
      <div className="grid g3 stagger">
        {users.map((u) => (
          <Card key={u.id} className="">
            <div className="row" style={{ flexWrap: "nowrap" }}>
              <div className="avatar" style={{ background: "var(--brand-soft)" }}>{u.displayName[0]}</div>
              <div className="grow"><b>{u.displayName}</b><div className="muted">@{u.username}</div></div>
              <button className="icon-btn" style={{ width: 36, height: 36 }} onClick={() => { setEdit({ ...u }); setPw(""); }} aria-label="Editar"><Icon n="edit" size={16} /></button>
            </div>
            <div className="row" style={{ marginTop: 12 }}>
              <Badge color={u.isActive ? "var(--good)" : "var(--bad)"}>{u.isActive ? "Activo" : "Inactivo"}</Badge>
              <Badge color="var(--brand)">{u.isSuperuser ? "Superusuario" : u.isStaff ? "Staff" : "Usuario"}</Badge>
            </div>
            {!u.isSuperuser && <p className="muted" style={{ marginTop: 10 }}>{u.moduleAccess.length} módulos · {u.locationAccess.length} locales</p>}
          </Card>
        ))}
      </div>

      <Modal open={creating} onClose={() => setCreating(false)} title="Nuevo usuario">
        <div className="grid" style={{ gap: 12 }}>
          <div className="row">{field(form, setForm, "username", "Usuario")}{field(form, setForm, "password", "Contraseña", "password")}</div>
          <div className="row">{field(form, setForm, "firstName", "Nombre")}{field(form, setForm, "lastName", "Apellido")}</div>
          {field(form, setForm, "email", "Email")}
          <Access cat={cat} f={form} set={setForm} />
          <button className="btn" onClick={() => run(call("admin:create-user", form), "Usuario creado.", () => { setForm(blank); setCreating(false); })}>Crear usuario</button>
        </div>
      </Modal>
      <Modal open={!!edit} onClose={() => setEdit(null)} title={edit ? `Editar ${edit.username}` : ""}>
        {edit && (
          <div className="grid" style={{ gap: 12 }}>
            <div className="row">{field(edit, setEdit, "firstName", "Nombre")}{field(edit, setEdit, "lastName", "Apellido")}</div>
            {field(edit, setEdit, "email", "Email")}
            <Access cat={cat} f={edit} set={setEdit} />
            <button className="btn" onClick={() => run(call("admin:update-user", { userId: edit.id, ...edit }), "Usuario actualizado.", () => setEdit(null))}>Guardar cambios</button>
            <hr style={{ border: 0, borderTop: "1px solid var(--line)", width: "100%" }} />
            <div className="row"><label className="field grow">Nueva contraseña<input type="password" value={pw} onChange={(e) => setPw(e.target.value)} /></label>
              <button className="btn btn--ghost" style={{ alignSelf: "flex-end" }} onClick={() => run(call("admin:reset-password", { userId: edit.id, newPassword: pw }).then(() => setPw("")), "Contraseña actualizada.")}>Cambiar</button></div>
          </div>
        )}
      </Modal>
    </>
  );
}
