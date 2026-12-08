// Uso: npm run set-password -- <usuario> <contraseña>
// Cambia la contraseña de un usuario; si no existe, lo crea como superusuario.
const crypto = require("crypto");
const path = require("path");
process.env.KHAI_DATA_DIR = process.env.KHAI_DATA_DIR || path.resolve(__dirname, "..", "data");

const [username, password] = process.argv.slice(2);
if (!username || !password || password.length < 6) {
  console.error("Uso: npm run set-password -- <usuario> <contraseña de 6+ caracteres>");
  process.exit(1);
}

const raw = require("../server/database").getRawDb();
const salt = crypto.randomBytes(12).toString("base64url");
const iterations = 1200000;
const hash = crypto.pbkdf2Sync(password, salt, iterations, 32, "sha256").toString("base64");
const encoded = `pbkdf2_sha256$${iterations}$${salt}$${hash}`;
const existing = raw.prepare("SELECT id FROM auth_user WHERE username = ?").get(username);

if (existing) {
  raw.prepare("UPDATE auth_user SET password = ?, is_active = 1 WHERE id = ?").run(encoded, existing.id);
  console.log(`Contraseña actualizada para "${username}".`);
} else {
  raw.prepare("INSERT INTO auth_user (password, is_superuser, username, first_name, last_name, email, is_staff, is_active, date_joined) VALUES (?, 1, ?, '', '', '', 1, 1, datetime('now'))").run(encoded, username);
  console.log(`Superusuario "${username}" creado.`);
}
