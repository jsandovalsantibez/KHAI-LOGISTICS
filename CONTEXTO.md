# Khai Logistic: contexto y diagnóstico

Última actualización: 2026-12-08

## Qué es
- App de escritorio Electron + SQLite (better-sqlite3), v2.0.0, para Mayorista Ragnar.
- La usará la pareja de Koke: carga los Excel de inventario/ventas por local, gestiona stock y envía pedidos.
- Módulos: Logística (salidas y exportación XLSX), Historial, Pedidos (stock por local, alertas, pedidos, bandeja) y Admin (usuarios, permisos por módulo y local).
- Locales: bodegas KM90-1, KM90-2 y Almarza; locales Santa María, Temuco y Talca.
- Base en uso: `%APPDATA%\khai-logistic\khai-logistic.sqlite3`. Base semilla: `resources/seed/ragnar.sqlite3`, con un superusuario.
- Remoto: github.com/jsandovalsantibez/KHAI-LOGISTICS. Hay un solo commit y mucho trabajo sin commitear, incluido todo el módulo Pedidos.

## Forma de trabajo acordada
- Diagnosticar, no desarrollar: la app se considera terminada.
- No editar código ni config, ni hacer push, merge o PR, sin confirmación de Koke.
- Responder en español y breve. Leer este archivo al retomar, en vez de todo el chat.

## Diagnóstico del código (2026-12-08)
`npm run check` pasa sin errores de sintaxis.

**Bugs**
1. **Horas corridas +3 h.** `nowSql()` guarda en UTC y las pantallas lo muestran como hora local (pedidos, notificaciones, último login).
2. **Pedidos en el día o mes equivocado del Historial.** Se agrupan por fecha UTC, así que un pedido hecho después de las 21:00 cae al día siguiente.
3. **El borrador de pedido no se limpia al cambiar de local.** `orders.js` `handleLocationChange` lo deja, y se puede enviar al local equivocado.
4. **Typo en `electron-builder.local.yml`:** dice `clsappId` en vez de `appId`.

**Riesgos y dudas de diseño**
5. El lector de números de `orders.js` es más simple que el de `dashboard-app.js`. Con el formato actual ("1.234,00") funciona.
6. El Historial muestra todas las salidas sin filtrar por los locales del usuario. Los pedidos sí se filtran.
7. Solo los superusuarios cambian el estado de un pedido y reciben el aviso de pedido nuevo. Los admin normales no.
8. El login usa PBKDF2 con 1,2 millones de iteraciones en el hilo principal, así que congela la app aproximadamente 1 segundo.
9. Si falla el guardado en el historial después de guardar el Excel, el aviso dice "No pude generar el Excel" aunque el archivo sí se guardó.

## Excel reales de inventario (revisados 2026-12-08)
Archivos: `REPORTE DE INVENTARIO 07.12.2026.xlsx` (K90) y `REPORTEDEINV.ALMARZA08.12.xlsx`.
Columnas: Código, Producto, P. Costo, P. Venta, P. Mayoreo, Existencia ("1.234,00"), Inv. Mínimo, Inv. Máximo, Departamento.

- Ambos cargan: K90 con 2.523 filas y Almarza con 3.344. El stock se lee bien.
- **Costo y venta NO se leen:** los encabezados "P. Costo" y "P. Venta" no están en `HEADERS`. Afecta a orders.js y dashboard-app.js.
- **Inv. Mínimo e Inv. Máximo se ignoran.** Almarza los trae en 3.160 productos. Podrían usarse como umbrales de alerta en lugar del cálculo por embalaje (60 % y 150 %).
- **Embalaje:** se saca del nombre ("/24/"). En Almarza, 490 productos no lo traen y solo se pueden pedir por unidades.
- **Códigos distintos entre locales:** K90 usa códigos LR y Almarza usa códigos de barra o nombres recortados. Solo 128 códigos coinciden.
- **Códigos repetidos:** se pierden 2 filas en K90 y 1 en Almarza, porque se queda la última.
- En la base actual, Almarza tenía cargado el archivo de K90. Hay que recargar el archivo real de Almarza.

## Pendiente de decisión de Koke
- ¿Corregir costo/venta y usar Inv. Mínimo/Máximo como umbrales?
- ¿Corregir los bugs 1, 3 y 4?
- ¿Commitear el trabajo pendiente?

## Plan en línea (2026-12-08)
Ver `PLAN-EN-LINEA.md`: lectura de eleventa por Firebird, backend en casa, PWA en Vercel, push y voz.

## GitHub vs carpeta local (revisado 2026-12-08)
- GitHub (`origin/main`) tiene un solo commit, `61d8664`, del 31-03-2026. Es la base, sin el módulo Pedidos.
- La carpeta local está en ese mismo commit más trabajo sin commitear hasta el 01-04-2026: Pedidos, `catalog.js`, unas 2.600 líneas en database, historial, admin y shell.
- **La versión correcta y más nueva es la carpeta local.** GitHub está atrasado.
- La rama local `backup/pre-push-cleanup` (`78c59ab`) es el mismo commit base, pero con node_modules incluido. No tiene nada nuevo.
- `../ragnar` es la versión anterior en Django y no forma parte de esta app.
- Para que GitHub quede al día hay que commitear y hacer push del trabajo local. Requiere confirmación de Koke.

## Migración a web (2026-12-08)
- Nueva carpeta `KHAI-DEV/`: servidor Node (sin Electron) que expone las 26 operaciones de `window.khai` como `POST /api/<operación>` y sirve el mismo front (`src/renderer`) como sitio web instalable (PWA: manifest + service worker).
- `src/main/database.js` ahora funciona sin Electron y con sesión por petición (AsyncLocalStorage). Electron sigue funcionando igual (no se borró nada).
- Login: `auth:login` devuelve un token firmado (HMAC, 14 días); el cliente (`KHAI-DEV/web/khai-web.js`) lo manda como `Authorization: Bearer`. Límite de 10 intentos fallidos por IP cada 10 min.
- Descarga de Excel: `files.saveWorkbook` ahora descarga desde el navegador.
- Correr: `cd KHAI-DEV && npm install && npm start` (puerto 3000; `KHAI_DATA_DIR` = carpeta de datos, `KHAI_SECRET` = secreto de firma opcional). Datos en `KHAI-DEV/data/` (se copia la base semilla la primera vez).
- Probado: login, sesión, listar pedidos, rechazo sin token, HTML con shim y xlsx.
- Pendiente: HTTPS (Cloudflare Tunnel), React+Vite, agente eleventa/Firebird, push de quiebre de stock, bugs 1–4 del diagnóstico, y para Vercel: la API necesita servidor persistente (SQLite), Vercel solo serviría el front.

## Etapa 2 (2026-12-08): React, agente eleventa, push
- PR 1 mergeado a main (KHAI-DEV con API + PWA).
- `frontend/`: React + Vite PWA (login, Pedidos con stock, pedido, notificaciones, botón de avisos). `npm run build`; Vercel con `VITE_API_URL` y en el servidor `KHAI_CORS_ORIGIN`. Probado con Playwright contra KHAI-DEV (login → pedido → aviso).
- Push: `KHAI-DEV/server/push.js` (web-push, claves VAPID en `data/vapid.json`, tabla `push_subscription`). Endpoints `push:get-key`, `push:subscribe`.
- Agente eleventa: `KHAI-DEV/agent/` (node-firebird). Autodetecta MultiCaja/MonoCaja y columnas de PRODUCTOS; envía a `POST /agent/inventory` con `X-Agent-Key` (data/.agentkey). `ingestAgentInventory` en database.js notifica a superusuarios y usuarios del local cuando un producto pasa a stock bajo. **Sin probar contra Firebird real** (los nombres de columnas son candidatos; usar `npm run discover`).
- Guía para el PC de la empresa: `GUIA-PC-EMPRESA.md`.
- Pendiente: React solo cubre Pedidos (Logística, Historial, Admin siguen en el front viejo servido por KHAI-DEV), bugs 1–4, push de pedidos nuevos, voz.

## Etapa 3 (2026-12-08): React completo
- PR 2 mergeado. `frontend/` ahora tiene Pedidos, Logística, Historial y Admin (pestañas según permisos).
- Logística en React usa el inventario del origen guardado en el servidor (Excel o agente eleventa), no carga Excel en el momento. Descarga el XLSX en el navegador y guarda en Historial. Estado guardado con `dashboard:save-state`.
- Probado con Playwright: login → Logística → Excel → Historial → Admin.
- Pendiente: carga manual de Excel de inventario en React (el front viejo de KHAI-DEV aún la tiene), bugs 1–4 del diagnóstico, voz.

## Etapa 4 (2026-12-08): carga de Excel y bugs
- React Pedidos: botón "Cargar Excel de eleventa" (lee `P. Costo`, `P. Venta`, `Inv. Mínimo`, `Inv. Máximo`). Probado con el Excel real de Almarza (3.343 productos).
- Alertas: prioridad umbral propio > Inv. Mín/Máx de eleventa (bajo ≤ mín, medio ≤ punto medio entre mín y máx) > cálculo por embalaje. Columnas nuevas `min_stock`/`max_stock` (migración automática).
- Bug 1 y 2 corregidos: `nowSql()` guarda hora de Chile (America/Santiago), así las pantallas y el Historial agrupan bien. Los registros viejos ya guardados siguen en UTC.
- Bug 3: el borrador de pedido se vacía al cambiar de local (front viejo; React ya lo hacía). Bug 4: typo `appId` corregido.
- Sin corregir: bugs 5–9 (riesgos de diseño), códigos distintos entre locales (K90 vs Almarza).

## Etapa 5 (2026-12-08): KHAI-DEV independiente de Electron
- Electron salió del camino: la app de escritorio vive en `legacy-electron/` (src, package.json, resources, electron-builder). Sigue en git, sin mantenimiento.
- `KHAI-DEV/` es autocontenido: `server/database.js` y `server/catalog.js` (copia sin Electron), `seed/ragnar.sqlite3`, `legacy-web/` (front clásico, servido en `/legacy/`) y sus propias dependencias. No carga nada de la raíz ni de `legacy-electron/`.
- Si existe `frontend/dist` (`npm run build:web` dentro de KHAI-DEV), el servidor sirve el front React en `/` (un solo puerto, sin Vercel). Si no, redirige a `/legacy/`.
- Ojo: `database.js` quedó duplicado (legacy-electron/src/main y KHAI-DEV/server). Los cambios nuevos van solo en KHAI-DEV.

## Etapa 6 (2026-12-08): la interfaz clásica es la principal
- Koke prefirió el diseño del front viejo (logo de Khai, tema claro/oscuro, módulos, responsive) sobre el React básico. KHAI-DEV ahora sirve ese front (`KHAI-DEV/legacy-web`) en `/`; `/legacy/` queda como alias. Paridad total de funciones.
- Las imágenes del login (bulldog) no salían porque el servidor no decodificaba `%20` en los nombres de archivo; corregido.
- Vercel: `npm run build:static` en KHAI-DEV genera `dist-static/` apuntando a `KHAI_API_URL` (Root Directory `KHAI-DEV`, Output `dist-static`).
- `frontend/` (React) queda en el repo sin uso; solo retomarlo si se decide una reescritura real con el mismo diseño.

## Etapa 7 (2026-12-08): rediseño dashboard (React)
- Paleta final: cian + turquesa como acento, azul petróleo oscuro (`--slate` #0f2b33) para menú y contraste. Tema oscuro ajustado a esa familia.
- Koke pidió un dashboard analítico con sidebar, más vivo y claro, con animaciones y responsive. `frontend/` se reescribió: sidebar colapsable (drawer en celular), tema claro por defecto con opción oscura, logo del bulldog, Inicio con KPIs (stock bajo, pedidos pendientes, salidas del mes, salud del stock por local, productos críticos), Pedidos (generar/revisar, umbrales por producto, carga de Excel), Logística (varios orígenes, editar/quitar líneas, Excel + historial), Historial (calendario + detalle), Usuarios (tarjetas + modales), notificaciones y push.
- Compila a `KHAI-DEV/public` (se commitea, así `git pull` + `npm start` bastan). KHAI-DEV sirve ese front en `/` y el clásico en `/legacy/`.
- Probado con Playwright (escritorio y móvil): login, pedido, cambio de estado, salida con Excel, historial, usuario nuevo, notificaciones, sidebar colapsado y drawer.

## Etapa 8 — Rediseño "300% mejor" (dashboard, gráficos, calendarios)
- Backend: tabla `stock_snapshot` (una foto por local/día al cargar inventario), `getStats` y op `stats:get` (series diarias de stock/pedidos/salidas, comparación con período anterior, top productos).
- Frontend: `charts.jsx` (Sparkline, AreaChart, BarChart, Donut, HBars), `Calendar.jsx` (CalendarGrid con marcadores/heat, RangePicker con atajos), `Dashboard.jsx` nuevo (hero animado, filtros por local y rango, KPIs con sparklines, tendencias, actividad reciente, salud por local).
- Historial y "Revisar pedidos" usan CalendarGrid con puntos de color por estado; filtro por día.
- Animaciones: transición de vistas, gráficos que se dibujan, contadores, skeleton, formas flotantes.
- Pruebas: Playwright desktop/oscuro/móvil sin errores de consola.
