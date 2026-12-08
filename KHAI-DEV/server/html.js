// Ajustes que se aplican al HTML del front clasico para que funcione en la web (servidor y build estatico).
function transformHtml(html) {
  return html
    .replace("../../node_modules/xlsx/dist/xlsx.full.min.js", "/vendor/xlsx.js")
    .replace(/<head>/i, '<head>\n  <link rel="manifest" href="/manifest.webmanifest">\n  <meta name="theme-color" content="#050506">\n  <link rel="icon" href="/assets/ragnar-logo.png">\n  <style>@media (max-width:560px){.site-actions{flex-wrap:wrap;justify-content:center;width:100%}}</style>')
    .replace(/<script/i, '<script src="/config.js"></script>\n  <script src="/khai-web.js"></script>\n  <script');
}

module.exports = { transformHtml };
