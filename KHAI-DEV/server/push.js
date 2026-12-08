// Web Push: suscripciones por usuario (tabla propia) y envio con claves VAPID persistentes en data/.
const fs = require("fs");
const path = require("path");
const webpush = require("web-push");
const db = require("../../src/main/database");

const DATA_DIR = process.env.KHAI_DATA_DIR || path.resolve(__dirname, "..", "data");
fs.mkdirSync(DATA_DIR, { recursive: true });
const vapidFile = path.join(DATA_DIR, "vapid.json");
if (!fs.existsSync(vapidFile)) fs.writeFileSync(vapidFile, JSON.stringify(webpush.generateVAPIDKeys()), { mode: 0o600 });
const vapid = JSON.parse(fs.readFileSync(vapidFile, "utf8"));
webpush.setVapidDetails(process.env.KHAI_VAPID_SUBJECT || "mailto:admin@khai.local", vapid.publicKey, vapid.privateKey);

const raw = db.getRawDb();
raw.exec(`CREATE TABLE IF NOT EXISTS push_subscription (
  endpoint TEXT PRIMARY KEY, user_id INTEGER NOT NULL, p256dh TEXT NOT NULL, auth TEXT NOT NULL, created_at TEXT NOT NULL)`);

const publicKey = () => vapid.publicKey;

function subscribe(userId, sub) {
  if (!sub?.endpoint || !sub?.keys?.p256dh || !sub?.keys?.auth) throw new Error("Suscripcion invalida");
  raw.prepare(`INSERT INTO push_subscription (endpoint, user_id, p256dh, auth, created_at) VALUES (?,?,?,?,?)
    ON CONFLICT(endpoint) DO UPDATE SET user_id=excluded.user_id, p256dh=excluded.p256dh, auth=excluded.auth`)
    .run(sub.endpoint, userId, sub.keys.p256dh, sub.keys.auth, new Date().toISOString());
  return { success: true };
}

function unsubscribe(sub) {
  if (sub?.endpoint) raw.prepare("DELETE FROM push_subscription WHERE endpoint = ?").run(sub.endpoint);
  return { success: true };
}

async function sendToUsers(userIds, { title, body, url = "/orders.html" }) {
  if (!userIds.length) return;
  const rows = raw.prepare(`SELECT * FROM push_subscription WHERE user_id IN (${userIds.map(() => "?").join(",")})`).all(...userIds);
  await Promise.all(rows.map(async (r) => {
    try {
      await webpush.sendNotification({ endpoint: r.endpoint, keys: { p256dh: r.p256dh, auth: r.auth } }, JSON.stringify({ title, body, url }));
    } catch (e) {
      if (e.statusCode === 404 || e.statusCode === 410) raw.prepare("DELETE FROM push_subscription WHERE endpoint = ?").run(r.endpoint);
    }
  }));
}

module.exports = { publicKey, subscribe, unsubscribe, sendToUsers };
