export const LOC_COLORS = { "KM90-1": "#0891b2", "KM90-2": "#14b8a6", ALMARZA: "#3b82f6", SANTA_MARIA: "#10b981", TEMUCO: "#f59e0b", TALCA: "#f0566b" };
export const STATUS = {
  low: { label: "Stock bajo", color: "var(--bad)" },
  medium: { label: "Stock medio", color: "var(--warn)" },
  high: { label: "Stock alto", color: "var(--good)" },
};
export const ORDER_STATUS = { pending: "Pendiente", reviewed: "En revisión", completed: "Completado" };

export const nf = new Intl.NumberFormat("es-CL");
export const fmtNum = (n) => nf.format(Math.round(Number(n) || 0));
export const fmtMoney = (n) => "$" + nf.format(Math.round(Number(n) || 0));

// Los textos de fecha del servidor ya vienen en hora de Chile ("YYYY-MM-DD HH:MM:SS").
export function fmtDateTime(v) {
  if (!v) return "—";
  const d = new Date(String(v).replace(" ", "T"));
  return Number.isNaN(d.getTime()) ? String(v) : d.toLocaleString("es-CL", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });
}
export function ago(v) {
  if (!v) return "";
  const d = new Date(String(v).replace(" ", "T"));
  if (Number.isNaN(d.getTime())) return "";
  const mins = Math.max(0, Math.round((Date.now() - d.getTime()) / 60000));
  if (mins < 1) return "ahora";
  if (mins < 60) return `hace ${mins} min`;
  if (mins < 1440) return `hace ${Math.round(mins / 60)} h`;
  return `hace ${Math.round(mins / 1440)} d`;
}
export const todayISO = () => new Date().toLocaleDateString("sv-SE");
export const monthKey = (d = new Date()) => d.toLocaleDateString("sv-SE").slice(0, 7);
export function shiftMonth(m, n) { const [y, mo] = m.split("-").map(Number); return monthKey(new Date(y, mo - 1 + n, 15)); }
export function monthLabel(m) { const [y, mo] = m.split("-").map(Number); return new Date(y, mo - 1, 1).toLocaleDateString("es-CL", { month: "long", year: "numeric" }); }
