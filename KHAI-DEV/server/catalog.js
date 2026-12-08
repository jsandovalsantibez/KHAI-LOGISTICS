const LOCATION_DEFINITIONS = [
  { value: "KM90-1", label: "KM90-1", sheet: "KM90-1", kind: "bodega" },
  { value: "KM90-2", label: "KM90-2", sheet: "KM90-2", kind: "bodega" },
  { value: "ALMARZA", label: "Almarza", sheet: "ALMARZA", kind: "bodega" },
  { value: "SANTA_MARIA", label: "Santa Maria", sheet: "STA MARIA", kind: "local" },
  { value: "TEMUCO", label: "Temuco", sheet: "TEMUCO", kind: "local" },
  { value: "TALCA", label: "Talca", sheet: "TALCA", kind: "local" },
];

const MODULE_DEFINITIONS = [
  {
    key: "dashboard",
    label: "Logistica",
    description: "Inventario, salidas y exportacion XLSX desde el escritorio.",
    page: "dashboard.html",
  },
  {
    key: "history",
    label: "Historial",
    description: "Revision de tablas guardadas y trazabilidad operativa.",
    page: "history.html",
  },
  {
    key: "orders",
    label: "Pedidos",
    description: "Stock por local, alertas, armado de pedidos y bandeja de recepcion.",
    page: "orders.html",
  },
  {
    key: "admin",
    label: "Administracion",
    description: "Usuarios, permisos por modulo y asignacion de locales.",
    page: "admin.html",
    adminOnly: true,
  },
];

function cloneLocations() {
  return LOCATION_DEFINITIONS.map((location) => ({ ...location }));
}

function cloneModules() {
  return MODULE_DEFINITIONS.map((module) => ({ ...module }));
}

module.exports = {
  LOCATION_DEFINITIONS,
  MODULE_DEFINITIONS,
  cloneLocations,
  cloneModules,
};
