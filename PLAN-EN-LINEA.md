# Khai Logistic en línea: lo aprendido (2026-12-08)

Documento completo: https://claude.ai/artifact/2fLzpJoUuccNQ4TbvPTusT

## eleventa
- eleventa clásico (MonoCaja/MultiCaja) no tiene API. Guarda todo en Firebird: `PDVDATA.FDB`.
  - MultiCaja: `C:\Program Files (x86)\AbarrotesMultiCaja\db\PDVDATA.FDB` (trae su servidor Firebird).
  - MonoCaja: `C:\Program Files (x86)\AbarrotesPDV\db\PDVDATA.FDB` (instalar Firebird 2.5 aparte).
  - Conectar por `localhost:3050` vía servidor, nunca abrir el archivo directo (bloquea la caja).
  - Tabla `PRODUCTOS` (CODIGO, DESCRIPCION, PCOSTO, PVENTA, DEPT, ELIMINADO_EN) + MEDIDAS + ALMACENES.
- eleventa 6 = nube por suscripción, exporta a Excel, no menciona API. pulso eleventa = app de ventas, sin stock.
- Cada local tiene su propia base (códigos distintos entre K90 y Almarza).

## Arquitectura propuesta
- Agente solo lectura en el PC con eleventa de cada local → envía cambios cada 1-5 min por Tailscale.
- PC en casa (recomendado Debian; Kali posible con Docker): API Node + PostgreSQL + worker de alertas.
- Exposición: Cloudflare Tunnel + Access, sin abrir puertos.
- Frontend: PWA en Vercel; Web Push (iPhone: iOS 16.4+ y app en pantalla de inicio).
- Migración: tablas SQLite → Postgres con timestamptz (arregla el desfase de 3 h).
- Voz: primero atajo Siri/Google contra la API; luego modelo con herramientas si hace falta.

## Variante recomendada: KHAI-DEV en el PC administrativo de la sucursal (2026-12-08)
- Backend portátil: un servicio Node (API + worker + agente eleventa) como servicio de Windows, SQLite WAL, cloudflared como servicio, todo el estado en `data/`.
- Sin Docker en Windows (WSL2 pesa mucho para una caja).
- Mover = instalar KHAI-DEV en otro PC y copiar/restaurar `data/`. El PC Kali queda de respaldo.
- Ese PC NO es caja de ventas: es el PC administrativo con eleventa que controla todo el inventario de la sucursal de la pareja.
- Riesgos: si cae ese PC caen eleventa local y sistema; respaldo nocturno de `data/` a la nube; UPS; reinicios de Windows fuera de horario.

## Fases
0 Confirmar versión eleventa por local → 1 Agente piloto en un local → 2 Servidor + PWA + push → 3 Seis locales y equivalencias → 4 Voz.

## Preguntas abiertas
- Versión de eleventa por local; PC de caja por local y si quedan prendidos.
- ¿Reinstalar el PC de casa con Debian? ¿iPhone o Android? ¿Dominio propio?
