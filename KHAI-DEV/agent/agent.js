// Agente de solo lectura: lee PRODUCTOS de eleventa (Firebird PDVDATA.FDB) y envia el inventario a KHAI-DEV.
// Uso: node agent.js [--discover] [--once]. Config en config.json (ver config.example.json).
const fs = require("fs");
const path = require("path");
const Firebird = require("node-firebird");

const args = new Set(process.argv.slice(2));
const cfgFile = path.join(__dirname, "config.json");
const cfg = fs.existsSync(cfgFile) ? JSON.parse(fs.readFileSync(cfgFile, "utf8")) : {};
const fb = { host: "127.0.0.1", port: 3050, user: "SYSDBA", password: "masterkey", ...(cfg.firebird || {}) };

const pf = [process.env["ProgramFiles(x86)"], process.env.ProgramFiles, "C:\\Program Files (x86)", "C:\\Program Files"].filter(Boolean);
const FOLDERS = ["AbarrotesMultiCaja", "AbarrotesPDV", "eleventa", "Eleventa", "AbarrotesMulticaja", "Abarrotes PDV"];
function detectDatabase() {
  if (fb.database) return { path: fb.database, edition: "configurada" };
  for (const base of new Set(pf)) for (const f of FOLDERS) {
    const p = path.join(base, f, "db", "PDVDATA.FDB");
    if (fs.existsSync(p)) return { path: p, edition: /Multi/i.test(f) ? "MultiCaja" : /PDV/i.test(f) ? "MonoCaja" : f };
  }
  return null;
}

const attach = (database) => new Promise((res, rej) => Firebird.attach({ ...fb, database, lowercase_keys: false }, (e, db) => (e ? rej(e) : res(db))));
const query = (db, sql, params = []) => new Promise((res, rej) => db.query(sql, params, (e, r) => (e ? rej(e) : res(r))));
const asText = (v) => (Buffer.isBuffer(v) ? v.toString("latin1") : v == null ? "" : String(v).trim());

// Detecta las columnas reales de PRODUCTOS (la version de eleventa cambia nombres).
async function detectColumns(db) {
  const rows = await query(db, "SELECT TRIM(RDB$FIELD_NAME) AS N FROM RDB$RELATION_FIELDS WHERE RDB$RELATION_NAME = 'PRODUCTOS'");
  const cols = rows.map((r) => asText(r.N).toUpperCase());
  const pick = (cands) => cands.find((c) => cols.includes(c)) || null;
  return {
    all: cols,
    code: pick(["CODIGO", "CODIGO_BARRAS", "COD"]),
    name: pick(["DESCRIPCION", "NOMBRE", "DESC"]),
    cost: pick(["PCOSTO", "COSTO", "PRECIO_COSTO"]),
    sale: pick(["PVENTA", "PRECIO", "PRECIO_VENTA"]),
    stock: pick(["DINVENTARIO", "EXISTENCIA", "INVENTARIO", "CANTIDAD", "STOCK"]),
    min: pick(["DINVMINIMO", "INV_MINIMO", "MINIMO", "STOCK_MINIMO"]),
    max: pick(["DINVMAXIMO", "INV_MAXIMO", "MAXIMO", "STOCK_MAXIMO"]),
    deleted: pick(["ELIMINADO_EN", "ELIMINADO"]),
    usesInv: pick(["INV_USADO", "USA_INVENTARIO", "USAINVENTARIO"]),
  };
}

async function readProducts(db, c) {
  if (!c.code || !c.name || !c.stock) throw new Error(`No reconoci columnas de PRODUCTOS. Ejecuta con --discover. Columnas: ${c.all.join(", ")}`);
  const sel = [c.code, c.name, c.cost, c.sale, c.stock, c.min, c.max].filter(Boolean).join(", ");
  const where = c.deleted ? `WHERE ${c.deleted} IS NULL` : "";
  const rows = await query(db, `SELECT ${sel} FROM PRODUCTOS ${where}`);
  return rows.map((r) => {
    const product = asText(r[c.name]);
    const pack = product.match(/\/(\d{1,4})\//);
    return {
      code: asText(r[c.code]), product,
      pcs: pack ? Number(pack[1]) : 0,
      stock: Number(r[c.stock]) || 0,
      cost: c.cost ? Number(r[c.cost]) || null : null,
      sale: c.sale ? Number(r[c.sale]) || null : null,
      minStock: c.min ? Number(r[c.min]) || 0 : 0,
      maxStock: c.max ? Number(r[c.max]) || 0 : 0,
    };
  }).filter((p) => p.code && p.product);
}

async function discover(db) {
  const tables = await query(db, "SELECT TRIM(RDB$RELATION_NAME) AS N FROM RDB$RELATIONS WHERE RDB$SYSTEM_FLAG = 0 ORDER BY 1");
  console.log("Tablas:", tables.map((t) => asText(t.N)).join(", "));
  console.log("Columnas detectadas de PRODUCTOS:", JSON.stringify(await detectColumns(db), null, 2));
}

async function once() {
  const found = detectDatabase();
  if (!found) throw new Error("No encontre PDVDATA.FDB. Indica firebird.database en config.json.");
  console.log(`[${new Date().toLocaleTimeString()}] eleventa ${found.edition}: ${found.path}`);
  // Se conecta por el servidor Firebird (localhost:3050); nunca se abre el archivo directo para no bloquear la caja.
  const db = await attach(found.path);
  try {
    if (args.has("--discover")) return discover(db);
    const items = await readProducts(db, await detectColumns(db));
    const res = await fetch(`${cfg.serverUrl}/agent/inventory`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Agent-Key": cfg.agentKey },
      body: JSON.stringify({ locationValue: cfg.locationValue, fileName: `eleventa ${found.edition}`, items }),
    });
    const out = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(out.error || `HTTP ${res.status}`);
    console.log(`  enviados ${items.length} productos; nuevos con stock bajo: ${out.newlyLow}`);
  } finally { db.detach(); }
}

(async () => {
  if (!cfg.serverUrl && !args.has("--discover")) throw new Error("Falta config.json (copia config.example.json).");
  const loop = async () => { try { await once(); } catch (e) { console.error("  error:", e.message); } };
  await loop();
  if (args.has("--once") || args.has("--discover")) return;
  setInterval(loop, Math.max(1, Number(cfg.intervalMinutes) || 5) * 60 * 1000);
})();
