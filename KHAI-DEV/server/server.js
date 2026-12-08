// KHAI-DEV: API HTTP + sitio web de Khai Logistic. Sin dependencias fuera de better-sqlite3 y xlsx.
const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

// Carpeta de datos: debe fijarse antes de cargar database.js y push.js.
process.env.KHAI_DATA_DIR = process.env.KHAI_DATA_DIR || path.resolve(__dirname, "..", "data");
fs.mkdirSync(process.env.KHAI_DATA_DIR, { recursive: true });

const db = require("./database");

const push = require("./push");

const PORT = Number(process.env.PORT || 3000);
const LEGACY = path.resolve(__dirname, "..", "legacy-web");
const PUBLIC = path.resolve(__dirname, "..", "public"); // front React compilado (se versiona)
const WEB = path.resolve(__dirname, "..", "web");
const DATA_DIR = process.env.KHAI_DATA_DIR || path.resolve(__dirname, "..", "data");
fs.mkdirSync(DATA_DIR, { recursive: true });
process.env.KHAI_DATA_DIR = DATA_DIR;

// Secreto de firma de sesiones: variable KHAI_SECRET o archivo persistente en data/.
function loadSecret() {
  if (process.env.KHAI_SECRET) return process.env.KHAI_SECRET;
  const file = path.join(DATA_DIR, ".secret");
  if (!fs.existsSync(file)) fs.writeFileSync(file, crypto.randomBytes(32).toString("hex"), { mode: 0o600 });
  return fs.readFileSync(file, "utf8").trim();
}
const SECRET = loadSecret();
const TOKEN_TTL_MS = 1000 * 60 * 60 * 24 * 14;

function signToken(userId) {
  const body = Buffer.from(JSON.stringify({ u: userId, e: Date.now() + TOKEN_TTL_MS })).toString("base64url");
  const sig = crypto.createHmac("sha256", SECRET).update(body).digest("base64url");
  return `${body}.${sig}`;
}
function verifyToken(token) {
  const [body, sig] = String(token || "").split(".");
  if (!body || !sig) return null;
  const expected = crypto.createHmac("sha256", SECRET).update(body).digest("base64url");
  const a = Buffer.from(sig), b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const data = JSON.parse(Buffer.from(body, "base64url").toString());
    return data.e > Date.now() ? data.u : null;
  } catch (_) { return null; }
}

// Las 28 operaciones de window.khai (preload) -> funciones de database.js.
const OPS = {
  "app:get-info": () => db.getAppInfo(),
  "app:get-catalog": () => db.getAppCatalog(),
  "window:set-mode": (_, mode) => ({ applied: false, mode }),
  "auth:get-session": () => db.getCurrentSession(),
  "auth:logout": () => db.logout(),
  "dashboard:get-state": () => db.getDashboardState(),
  "dashboard:save-state": (_, p) => db.saveDashboardState(p),
  "dashboard:clear-state": () => db.clearDashboardState(),
  "admin:list-users": () => db.listUsers(),
  "admin:create-user": (_, p) => db.createUser(p),
  "admin:update-user": (_, p) => db.updateUser(p),
  "admin:reset-password": (_, p) => db.resetUserPassword(p),
  "history:save-export": (_, p) => db.saveMovementExport(p),
  "history:list-month": (_, p) => db.listMovementHistoryMonth(p),
  "history:get-export": (_, p) => db.getMovementHistoryExport(p),
  "history:get-record": (_, p) => db.getHistoryRecord(p),
  "orders:get-inventory": (_, p) => db.getInventoryOverview(p),
  "orders:save-inventory": (_, p) => db.saveInventoryUpload(p),
  "orders:update-threshold": (_, p) => db.updateInventoryThreshold(p),
  "orders:create-order": (_, p) => db.createOrderRequest(p),
  "orders:list": (_, p) => db.listOrders(p),
  "orders:get": (_, p) => db.getOrderRequest(p),
  "orders:update-status": (_, p) => db.updateOrderStatus(p),
  "stats:get": (_, p) => db.getStats(p),
  "notifications:list": () => db.listNotifications(),
  "notifications:read": (_, p) => db.markNotificationRead(p),
  "notifications:read-all": () => db.markAllNotificationsRead(),
  "push:subscribe": (session, p) => { if (!session) throw new Error("Debes iniciar sesion."); return push.subscribe(session.id, p); },
  "push:unsubscribe": (session, p) => push.unsubscribe(p),
};
// "auth:login" se maneja aparte (emite token). "files:save-workbook" es una descarga en el cliente.

const loginAttempts = new Map();
function tooManyAttempts(ip) {
  const now = Date.now();
  const list = (loginAttempts.get(ip) || []).filter((t) => now - t < 10 * 60 * 1000);
  loginAttempts.set(ip, list);
  return list.length >= 10;
}

function readBody(req, limit = 60 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = []; let size = 0;
    req.on("data", (c) => { size += c.length; if (size > limit) { reject(new Error("Cuerpo demasiado grande")); req.destroy(); } else chunks.push(c); });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

function sendJson(res, status, data) {
  const body = JSON.stringify(data ?? null);
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  res.end(body);
}

async function handleApi(req, res, url) {
  if (req.method !== "POST") return sendJson(res, 405, { error: "Metodo no permitido" });
  const op = decodeURIComponent(url.pathname.slice("/api/".length));
  let payload;
  try {
    const raw = await readBody(req);
    payload = raw ? JSON.parse(raw) : undefined;
  } catch (e) { return sendJson(res, 400, { error: "Peticion invalida" }); }

  try {
    if (op === "auth:login") {
      const ip = req.socket.remoteAddress || "?";
      if (tooManyAttempts(ip)) return sendJson(res, 429, { error: "Demasiados intentos. Espera unos minutos." });
      try {
        const session = db.runWithSession(null, () => db.login(payload));
        return sendJson(res, 200, { result: session, token: signToken(session.id) });
      } catch (e) {
        loginAttempts.get(ip).push(Date.now());
        return sendJson(res, 401, { error: e.message });
      }
    }
    if (op === "push:get-key") return sendJson(res, 200, { result: push.publicKey() });
    const handler = OPS[op];
    if (!handler) return sendJson(res, 404, { error: "Operacion desconocida" });

    const auth = String(req.headers.authorization || "").replace(/^Bearer\s+/i, "");
    const userId = verifyToken(auth);
    const result = db.runWithSession(userId, (session) => handler(session, payload));
    return sendJson(res, 200, { result: op === "auth:logout" ? { success: true } : result });
  } catch (e) {
    return sendJson(res, 400, { error: e.message || "Error" });
  }
}

// Clave del agente de eleventa: KHAI_AGENT_KEY o archivo data/.agentkey (se genera sola).
function loadAgentKey() {
  if (process.env.KHAI_AGENT_KEY) return process.env.KHAI_AGENT_KEY;
  const file = path.join(DATA_DIR, ".agentkey");
  if (!fs.existsSync(file)) fs.writeFileSync(file, crypto.randomBytes(24).toString("hex"), { mode: 0o600 });
  return fs.readFileSync(file, "utf8").trim();
}
const AGENT_KEY = loadAgentKey();

async function handleAgent(req, res) {
  const given = Buffer.from(String(req.headers["x-agent-key"] || ""));
  const want = Buffer.from(AGENT_KEY);
  if (req.method !== "POST" || given.length !== want.length || !crypto.timingSafeEqual(given, want)) {
    return sendJson(res, 401, { error: "Clave de agente invalida" });
  }
  try {
    const payload = JSON.parse((await readBody(req)) || "{}");
    const result = db.ingestAgentInventory(payload);
    if (result.pushText && result.notified.length) push.sendToUsers(result.notified, result.pushText).catch(() => {});
    return sendJson(res, 200, { ok: true, totalItems: result.totalItems, newlyLow: result.newlyLow });
  } catch (e) {
    return sendJson(res, 400, { error: e.message || "Error" });
  }
}

const MIME = { ".jpg": "image/jpeg", ".webp": "image/webp", ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".png": "image/png", ".svg": "image/svg+xml", ".json": "application/json", ".webmanifest": "application/manifest+json", ".ico": "image/x-icon" };

const { transformHtml } = require("./html");

function serveFile(res, file) {
  fs.readFile(file, (err, buf) => {
    if (err) { res.writeHead(404); return res.end("No encontrado"); }
    const ext = path.extname(file).toLowerCase();
    const out = ext === ".html" ? Buffer.from(transformHtml(buf.toString("utf8"))) : buf;
    res.writeHead(200, { "Content-Type": MIME[ext] || "application/octet-stream", "Cache-Control": ext === ".html" || path.basename(file) === "sw.js" ? "no-cache" : "public, max-age=300" });
    res.end(out);
  });
}

function safeJoin(root, rel) {
  const full = path.resolve(root, "." + path.posix.normalize("/" + rel));
  return full.startsWith(root) ? full : null;
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://localhost");
  res.setHeader("X-Content-Type-Options", "nosniff");
  const cors = process.env.KHAI_CORS_ORIGIN; // p. ej. https://khai.vercel.app cuando el front vive en Vercel
  if (cors) {
    res.setHeader("Access-Control-Allow-Origin", cors);
    res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
    res.setHeader("Access-Control-Allow-Methods", "POST, GET, OPTIONS");
    if (req.method === "OPTIONS") { res.writeHead(204); return res.end(); }
  }
  if (url.pathname === "/agent/inventory") return handleAgent(req, res);
  if (url.pathname.startsWith("/api/")) return handleApi(req, res, url);
  if (url.pathname === "/healthz") return sendJson(res, 200, { ok: true });
  if (url.pathname === "/vendor/xlsx.js") return serveFile(res, path.join(__dirname, "..", "node_modules", "xlsx", "dist", "xlsx.full.min.js"));
  if (url.pathname === "/config.js") { res.writeHead(200, { "Content-Type": MIME[".js"] }); return res.end("window.KHAI_API_URL = \"\";"); }
  for (const name of ["khai-web.js"]) {
    if (url.pathname === "/" + name) return serveFile(res, path.join(WEB, name));
  }
  let pathname;
  try { pathname = decodeURIComponent(url.pathname); } catch (_) { res.writeHead(400); return res.end(); }
  // Front clasico anterior, disponible en /legacy/.
  if (pathname === "/legacy") { res.writeHead(302, { Location: "/legacy/login.html" }); return res.end(); }
  if (pathname.startsWith("/legacy/")) {
    const file = safeJoin(LEGACY, pathname === "/legacy/" ? "/login.html" : pathname.slice("/legacy".length));
    if (!file) { res.writeHead(403); return res.end(); }
    return serveFile(res, file);
  }
  // Front React (KHAI-DEV/public); cualquier ruta desconocida cae en index.html.
  const file = safeJoin(PUBLIC, pathname);
  if (file && fs.existsSync(file) && fs.statSync(file).isFile()) return serveFile(res, file);
  serveFile(res, path.join(PUBLIC, "index.html"));
});


db.bootstrapDatabase();
server.listen(PORT, process.env.HOST || "0.0.0.0", () => { console.log(`KHAI-DEV escuchando en http://localhost:${PORT}`); console.log(`Clave del agente (X-Agent-Key): ${AGENT_KEY}`); });
