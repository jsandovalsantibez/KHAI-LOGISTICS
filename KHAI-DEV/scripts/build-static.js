// Genera dist-static/: el front clasico como sitio estatico (para Vercel), apuntando a la API en KHAI_API_URL.
// Uso: KHAI_API_URL=https://tu-tunel.trycloudflare.com npm run build:static
const fs = require("fs");
const path = require("path");
const { transformHtml } = require("../server/html");

const root = path.resolve(__dirname, "..");
const out = path.join(root, "dist-static");
const api = String(process.env.KHAI_API_URL || "").replace(/\/$/, "");
if (!api) console.warn("Aviso: KHAI_API_URL vacio; el sitio llamara a /api en su mismo origen.");

fs.rmSync(out, { recursive: true, force: true });
fs.cpSync(path.join(root, "legacy-web"), out, { recursive: true });
for (const f of fs.readdirSync(out)) {
  if (f.endsWith(".html")) {
    const file = path.join(out, f);
    fs.writeFileSync(file, transformHtml(fs.readFileSync(file, "utf8")));
  }
}
for (const f of ["khai-web.js", "sw.js", "manifest.webmanifest"]) fs.copyFileSync(path.join(root, "web", f), path.join(out, f));
fs.mkdirSync(path.join(out, "vendor"), { recursive: true });
fs.copyFileSync(require.resolve("xlsx/dist/xlsx.full.min.js", { paths: [root] }), path.join(out, "vendor", "xlsx.js"));
fs.writeFileSync(path.join(out, "config.js"), `window.KHAI_API_URL = ${JSON.stringify(api)};`);
fs.writeFileSync(path.join(out, "index.html"), '<meta http-equiv="refresh" content="0; url=/login.html">');
console.log("dist-static listo, API:", api || "(mismo origen)");
