# Guía: instalar y probar KHAI-DEV en el PC de la empresa

## 1. Instalar (una vez)
1. Instalar **Node.js 22 LTS** (nodejs.org). Verificar: `node -v`.
2. Bajar el repo: `git clone https://github.com/jsandovalsantibez/KHAI-LOGISTICS.git` (o copiar la carpeta).
3. `cd KHAI-LOGISTICS\KHAI-DEV` y `npm install`.
4. `npm start`. La consola muestra la **clave del agente** (cópiala) y el puerto 3000.
5. Abrir http://localhost:3000 (dashboard nuevo con menú lateral; el diseño anterior sigue en /legacy/). Usuario: el superusuario de la base semilla (la contraseña es la de la app actual).
   - Para usar tus datos actuales: copia `%APPDATA%\khai-logistic\khai-logistic.sqlite3` a `KHAI-DEV\data\` (créala si no existe) **antes** del paso 4.

### Usuario y contraseña
La base semilla trae el superusuario `cmeriño`. Si no sabes su contraseña (o quieres otro usuario), con el servidor detenido o encendido:
`npm run set-password -- usuario nuevaClave` (cambia la clave, o crea un superusuario si el usuario no existe).

## 2. Probar el sitio
- Desde el celular en la misma WiFi: `http://IP-DEL-PC:3000` (ver IP con `ipconfig`). Permitir el puerto 3000 en el firewall de Windows.
- Entrar, ir a Pedidos, cargar un Excel de inventario, crear un pedido.
- Instalar como app: Chrome/Edge → menú → "Instalar Khai". En Android la instalación y los avisos push requieren HTTPS (paso 4), salvo en localhost.

## 3. Agente de eleventa (lee el stock solo)
1. `cd KHAI-DEV\agent`, `npm install`.
2. Copiar `config.example.json` a `config.json`; pegar `agentKey` y poner `locationValue` (KM90-1, KM90-2, ALMARZA, SANTA_MARIA, TEMUCO o TALCA).
3. `npm run discover`: detecta MultiCaja/MonoCaja, la base PDVDATA.FDB y las columnas de PRODUCTOS. **Enviar esa salida si dice que no reconoce columnas** (no pude probarlo contra una base real).
4. `npm start`: envía el inventario cada 5 min. Si un producto pasa a stock bajo, llega notificación (y push si activaron avisos).
- Requiere que el servidor Firebird de eleventa esté corriendo (puerto 3050). El agente solo lee.

## 4. Acceso desde afuera (HTTPS)
- Cloudflare Tunnel: instalar `cloudflared`, `cloudflared tunnel --url http://localhost:3000` para probar (da una URL https). Para uso fijo, túnel con dominio propio.
- Si el front va en Vercel: proyecto con Root Directory `frontend` (Vite se detecta solo) y variable `VITE_API_URL` = URL del túnel (sin `/` final). En el servidor, `KHAI_CORS_ORIGIN` = URL de Vercel.
- Para modificar el front: en `frontend/` correr `npm install` y `npm run build` (compila a `KHAI-DEV/public`, que va versionado).

## 5. Dejarlo permanente
- Servicio de Windows (por ejemplo con NSSM): `node server\server.js` en KHAI-DEV; lo mismo para el agente y `cloudflared`.
- Respaldo: copiar `KHAI-DEV\data\` cada noche. UPS y evitar reinicios automáticos en horario de trabajo.
