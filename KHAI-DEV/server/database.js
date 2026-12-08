const crypto = require("crypto");
const fs = require("fs");
const path = require("path");

const { AsyncLocalStorage } = require("async_hooks");
const Database = require("better-sqlite3");


// Sesion por contexto: en la web cada peticion corre con su propio usuario.
const sessionStore = new AsyncLocalStorage();
let globalSession = null;
const S = {
  get session() {
    const store = sessionStore.getStore();
    return store ? store.session : globalSession;
  },
  set session(value) {
    const store = sessionStore.getStore();
    if (store) store.session = value;
    else globalSession = value;
  },
};

const {
  LOCATION_DEFINITIONS,
  MODULE_DEFINITIONS,
  cloneLocations,
  cloneModules,
} = require("./catalog");

const DASHBOARD_STATE_KEY = "dashboard-state";
const DJANGO_PBKDF2_PREFIX = "pbkdf2_sha256";
const DJANGO_DEFAULT_ITERATIONS = 1200000;
const SALT_ALPHABET = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
const DEFAULT_STANDARD_MODULE_KEYS = ["dashboard", "history", "orders"];
const DEFAULT_STAFF_MODULE_KEYS = ["dashboard", "history", "orders", "admin"];
const DEFAULT_LOW_STOCK_FALLBACK = 10;
const DEFAULT_MEDIUM_STOCK_FALLBACK = 30;
const NOTIFICATION_LIMIT = 40;
const ORDER_STATUS_LABELS = {
  pending: "Pendiente",
  reviewed: "En revision",
  completed: "Completado",
};
const STOCK_STATUS_LABELS = {
  low: "Stock bajo",
  medium: "Stock medio",
  high: "Stock alto",
};

let db;

function normalizeLocationToken(value) {
  return String(value || "")
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

function normalizeModuleToken(value) {
  return String(value || "").trim().toLowerCase();
}

const LOCATION_LOOKUP = new Map(
  LOCATION_DEFINITIONS.map((location) => [normalizeLocationToken(location.value), location]),
);
const MODULE_LOOKUP = new Map(
  MODULE_DEFINITIONS.map((moduleDefinition) => [normalizeModuleToken(moduleDefinition.key), moduleDefinition]),
);

function bootstrapDatabase() {
  if (db) {
    return db;
  }

  const databasePath = resolveDatabasePath();
  const databaseDir = path.dirname(databasePath);

  fs.mkdirSync(databaseDir, { recursive: true });

  if (!fs.existsSync(databasePath)) {
    const seedPath = resolveSeedDatabasePath();

    if (seedPath) {
      fs.copyFileSync(seedPath, databasePath);
    }
  }

  db = new Database(databasePath);
  db.pragma("journal_mode = WAL");
  db.pragma("foreign_keys = ON");

  ensureAuthSchema();
  ensureAppSchema();

  return db;
}

function resolveDatabasePath() {
  const dir = process.env.KHAI_DATA_DIR || path.resolve(__dirname, "..", "data");
  fs.mkdirSync(dir, { recursive: true });
  return path.join(dir, "khai-logistic.sqlite3");
}

function resolveSeedDatabasePath() {
  const root = path.resolve(__dirname, "..");
  const candidates = [path.join(root, "seed", "ragnar.sqlite3")];

  return candidates.find((candidate) => fs.existsSync(candidate)) || null;
}

function ensureAuthSchema() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS auth_user (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      password varchar(128) NOT NULL,
      last_login datetime NULL,
      is_superuser bool NOT NULL DEFAULT 0,
      username varchar(150) NOT NULL UNIQUE,
      last_name varchar(150) NOT NULL DEFAULT '',
      email varchar(254) NOT NULL DEFAULT '',
      is_staff bool NOT NULL DEFAULT 0,
      is_active bool NOT NULL DEFAULT 1,
      date_joined datetime NOT NULL,
      first_name varchar(150) NOT NULL DEFAULT ''
    );

    CREATE UNIQUE INDEX IF NOT EXISTS auth_user_username_key ON auth_user (username);
  `);
}

function ensureAppSchema() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS app_state (
      user_id INTEGER NOT NULL,
      state_key TEXT NOT NULL,
      state_value TEXT NOT NULL,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (user_id, state_key),
      FOREIGN KEY (user_id) REFERENCES auth_user (id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS user_module_access (
      user_id INTEGER NOT NULL,
      module_key TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (user_id, module_key),
      FOREIGN KEY (user_id) REFERENCES auth_user (id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS user_location_access (
      user_id INTEGER NOT NULL,
      location_value TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (user_id, location_value),
      FOREIGN KEY (user_id) REFERENCES auth_user (id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS app_notification (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      type_key TEXT NOT NULL,
      title TEXT NOT NULL,
      message TEXT NOT NULL,
      entity_type TEXT,
      entity_id INTEGER,
      payload_json TEXT,
      is_read INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (user_id) REFERENCES auth_user (id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS inventory_upload (
      location_value TEXT PRIMARY KEY,
      file_name TEXT,
      uploaded_by_user_id INTEGER NOT NULL,
      uploaded_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      total_items INTEGER NOT NULL DEFAULT 0,
      FOREIGN KEY (uploaded_by_user_id) REFERENCES auth_user (id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS location_inventory (
      location_value TEXT NOT NULL,
      code TEXT NOT NULL,
      product TEXT NOT NULL,
      pcs INTEGER NOT NULL DEFAULT 0,
      stock REAL NOT NULL DEFAULT 0,
      cost REAL,
      sale REAL,
      source_name TEXT,
      search_text TEXT NOT NULL DEFAULT '',
      uploaded_by_user_id INTEGER NOT NULL,
      uploaded_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (location_value, code),
      FOREIGN KEY (uploaded_by_user_id) REFERENCES auth_user (id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS location_inventory_threshold (
      location_value TEXT NOT NULL,
      code TEXT NOT NULL,
      low_stock_units REAL NOT NULL,
      medium_stock_units REAL NOT NULL,
      updated_by_user_id INTEGER NOT NULL,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (location_value, code),
      FOREIGN KEY (updated_by_user_id) REFERENCES auth_user (id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS order_request (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      location_value TEXT NOT NULL,
      created_by_user_id INTEGER NOT NULL,
      created_by_name TEXT NOT NULL,
      note TEXT,
      status_key TEXT NOT NULL DEFAULT 'pending',
      line_count INTEGER NOT NULL DEFAULT 0,
      total_requested_units REAL NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (created_by_user_id) REFERENCES auth_user (id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS order_request_line (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_id INTEGER NOT NULL,
      position INTEGER NOT NULL,
      code TEXT NOT NULL,
      product TEXT NOT NULL,
      pcs INTEGER NOT NULL DEFAULT 0,
      current_stock REAL NOT NULL DEFAULT 0,
      requested_packs INTEGER NOT NULL DEFAULT 0,
      requested_units REAL NOT NULL DEFAULT 0,
      total_requested_units REAL NOT NULL DEFAULT 0,
      threshold_status TEXT NOT NULL DEFAULT 'medium',
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (order_id) REFERENCES order_request (id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS movement_export (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      movement_date TEXT NOT NULL,
      title TEXT NOT NULL,
      destination_value TEXT,
      destination_label TEXT NOT NULL,
      origin_value TEXT,
      origin_label TEXT,
      secondary_origin_value TEXT,
      secondary_origin_label TEXT,
      is_mixed INTEGER NOT NULL DEFAULT 0,
      sheet_count INTEGER NOT NULL DEFAULT 0,
      line_count INTEGER NOT NULL DEFAULT 0,
      total_packs INTEGER NOT NULL DEFAULT 0,
      total_units INTEGER NOT NULL DEFAULT 0,
      file_name TEXT,
      file_path TEXT,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (user_id) REFERENCES auth_user (id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS movement_export_sheet (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      export_id INTEGER NOT NULL,
      position INTEGER NOT NULL,
      sheet_name TEXT NOT NULL,
      title TEXT NOT NULL,
      origin_value TEXT,
      origin_label TEXT,
      destination_value TEXT,
      destination_label TEXT,
      line_count INTEGER NOT NULL DEFAULT 0,
      total_packs INTEGER NOT NULL DEFAULT 0,
      total_units INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (export_id) REFERENCES movement_export (id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS movement_export_line (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      sheet_id INTEGER NOT NULL,
      position INTEGER NOT NULL,
      code TEXT NOT NULL,
      product TEXT NOT NULL,
      packs INTEGER NOT NULL DEFAULT 0,
      pcs INTEGER NOT NULL DEFAULT 0,
      total INTEGER NOT NULL DEFAULT 0,
      origin_value TEXT,
      origin_label TEXT,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (sheet_id) REFERENCES movement_export_sheet (id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS app_notification_user_idx
      ON app_notification (user_id, is_read, created_at DESC);

    CREATE INDEX IF NOT EXISTS location_inventory_location_idx
      ON location_inventory (location_value, product COLLATE NOCASE ASC);

    CREATE INDEX IF NOT EXISTS order_request_location_idx
      ON order_request (location_value, status_key, created_at DESC);

    CREATE INDEX IF NOT EXISTS order_request_creator_idx
      ON order_request (created_by_user_id, created_at DESC);

    CREATE INDEX IF NOT EXISTS order_request_line_order_idx
      ON order_request_line (order_id, position ASC);

    CREATE INDEX IF NOT EXISTS movement_export_movement_date_idx
      ON movement_export (movement_date DESC, created_at DESC);

    CREATE INDEX IF NOT EXISTS movement_export_user_idx
      ON movement_export (user_id, created_at DESC);

    CREATE INDEX IF NOT EXISTS movement_export_sheet_export_idx
      ON movement_export_sheet (export_id, position ASC);

    CREATE INDEX IF NOT EXISTS movement_export_line_sheet_idx
      ON movement_export_line (sheet_id, position ASC);
  `);

  db.exec(`
    CREATE TABLE IF NOT EXISTS stock_snapshot (
      location_value TEXT NOT NULL,
      day TEXT NOT NULL,
      total INTEGER NOT NULL DEFAULT 0,
      low INTEGER NOT NULL DEFAULT 0,
      medium INTEGER NOT NULL DEFAULT 0,
      high INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (location_value, day)
    );
  `);

  // Migraciones: Inv. Minimo / Maximo de eleventa por producto.
  const inventoryColumns = db.prepare("PRAGMA table_info(location_inventory)").all().map((column) => column.name);

  if (!inventoryColumns.includes("min_stock")) {
    db.exec("ALTER TABLE location_inventory ADD COLUMN min_stock REAL NOT NULL DEFAULT 0");
  }

  if (!inventoryColumns.includes("max_stock")) {
    db.exec("ALTER TABLE location_inventory ADD COLUMN max_stock REAL NOT NULL DEFAULT 0");
  }
}

// Hora de Chile (America/Santiago) sin importar la zona del PC o servidor: las pantallas muestran estos textos tal cual.
const CHILE_TIME = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "America/Santiago",
  year: "numeric", month: "2-digit", day: "2-digit",
  hour: "2-digit", minute: "2-digit", second: "2-digit",
  hourCycle: "h23",
});

function nowSql() {
  return `${CHILE_TIME.format(new Date())}.000`;
}

function currentMonthKey() {
  return CHILE_TIME.format(new Date()).slice(0, 7);
}

function normalizeMonthKey(value) {
  const month = String(value || "").trim();
  return /^\d{4}-\d{2}$/.test(month) ? month : currentMonthKey();
}

function uniqueValues(values) {
  return Array.from(new Set(values.filter(Boolean)));
}

function getLocationDefinition(value) {
  return LOCATION_LOOKUP.get(normalizeLocationToken(value)) || null;
}

function getModuleDefinition(value) {
  return MODULE_LOOKUP.get(normalizeModuleToken(value)) || null;
}

function normalizeLocationValue(value) {
  return getLocationDefinition(value)?.value || null;
}

function normalizeModuleKey(value) {
  return getModuleDefinition(value)?.key || null;
}

function getAllLocationValues() {
  return LOCATION_DEFINITIONS.map((location) => location.value);
}

function getAllModuleKeys() {
  return MODULE_DEFINITIONS.map((moduleDefinition) => moduleDefinition.key);
}

function normalizeLocationValues(values) {
  const source = Array.isArray(values) ? values : [];
  return uniqueValues(source.map((value) => normalizeLocationValue(value)).filter(Boolean));
}

function normalizeModuleKeys(values) {
  const source = Array.isArray(values) ? values : [];
  return uniqueValues(source.map((value) => normalizeModuleKey(value)).filter(Boolean));
}

function buildDisplayName(firstName, lastName, username) {
  const fullName = [String(firstName || "").trim(), String(lastName || "").trim()].filter(Boolean).join(" ");
  return fullName || String(username || "").trim() || "Sistema";
}

function parseFlexibleNumber(value) {
  if (typeof value === "number" && Number.isFinite(value)) {
    return value;
  }

  const raw = String(value ?? "").trim();

  if (!raw || raw === "-") {
    return null;
  }

  let normalized = raw.replace(/\s+/g, "");

  if (normalized.includes(",") && normalized.includes(".")) {
    normalized = normalized.lastIndexOf(",") > normalized.lastIndexOf(".")
      ? normalized.replace(/\./g, "").replace(",", ".")
      : normalized.replace(/,/g, "");
  } else if (normalized.includes(",")) {
    const parts = normalized.split(",");
    normalized = parts.length === 2 && parts[1].length <= 2
      ? `${parts[0].replace(/\./g, "")}.${parts[1]}`
      : normalized.replace(/,/g, "");
  } else if ((normalized.match(/\./g) || []).length > 1) {
    normalized = normalized.replace(/\./g, "");
  }

  const parsed = Number(normalized.replace(/[^\d.-]/g, ""));
  return Number.isFinite(parsed) ? parsed : null;
}

function toSafeNumber(value) {
  const numeric = parseFlexibleNumber(value);
  return Number.isFinite(numeric) ? numeric : 0;
}

function toOptionalNumber(value) {
  const numeric = parseFlexibleNumber(value);
  return Number.isFinite(numeric) ? numeric : null;
}

function toSafeInteger(value) {
  const numeric = Number(value);

  if (!Number.isFinite(numeric)) {
    return 0;
  }

  return Math.max(0, Math.round(numeric));
}

function normalizeSearchText(value) {
  return String(value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9]+/g, " ")
    .trim()
    .toLowerCase();
}

function cleanProductCode(value) {
  return String(value ?? "")
    .trim()
    .toUpperCase()
    .replace(/\.0+$/, "")
    .replace(/\s+/g, "")
    .replace(/^LR/, "");
}

function buildInventorySearchText(item) {
  return normalizeSearchText(
    `${item.locationLabel} ${item.code} ${item.product} ${item.pcs} ${item.stock} ${item.cost ?? ""} ${item.sale ?? ""}`,
  );
}

function buildInClause(values) {
  const items = uniqueValues(values);
  return {
    clause: items.map(() => "?").join(", "),
    params: items,
  };
}

function resolveStockThresholds(pcs, customLow, customMedium, minStock = 0, maxStock = 0) {
  const packagingUnits = Math.max(0, toSafeInteger(pcs));
  const min = Math.max(0, toSafeNumber(minStock));
  const max = Math.max(0, toSafeNumber(maxStock));

  // Prioridad: umbral propio del producto > Inv. Minimo/Maximo de eleventa > calculo por embalaje.
  if (customLow == null && customMedium == null && min > 0) {
    const medium = max > min ? Math.max(min + 1, Math.round((min + max) / 2)) : Math.max(min + 1, Math.ceil(min * 1.5));
    return { low: min, medium };
  }

  const low = customLow != null
    ? Math.max(0, toSafeNumber(customLow))
    : packagingUnits > 0
      ? Math.max(1, Math.ceil(packagingUnits * 0.6))
      : DEFAULT_LOW_STOCK_FALLBACK;
  const medium = customMedium != null
    ? Math.max(low + 1, toSafeNumber(customMedium))
    : packagingUnits > 0
      ? Math.max(low + 1, Math.ceil(packagingUnits * 1.5))
      : Math.max(low + 1, DEFAULT_MEDIUM_STOCK_FALLBACK);

  return { low, medium };
}

function resolveStockStatusKey(stockValue, thresholds) {
  const stock = toSafeNumber(stockValue);

  if (stock <= thresholds.low) {
    return "low";
  }

  if (stock <= thresholds.medium) {
    return "medium";
  }

  return "high";
}

function readUserModuleAccess(userId) {
  return normalizeModuleKeys(
    db.prepare("SELECT module_key FROM user_module_access WHERE user_id = ? ORDER BY module_key ASC")
      .all(userId)
      .map((row) => row.module_key),
  );
}

function readUserLocationAccess(userId) {
  return normalizeLocationValues(
    db.prepare("SELECT location_value FROM user_location_access WHERE user_id = ? ORDER BY location_value ASC")
      .all(userId)
      .map((row) => row.location_value),
  );
}

function resolveUserAccess(row) {
  if (!row) {
    return { moduleAccess: [], locationAccess: [] };
  }

  if (Boolean(row.is_superuser)) {
    return {
      moduleAccess: getAllModuleKeys(),
      locationAccess: getAllLocationValues(),
    };
  }

  let moduleAccess = readUserModuleAccess(row.id);
  let locationAccess = readUserLocationAccess(row.id);

  if (!moduleAccess.length) {
    moduleAccess = Boolean(row.is_staff) ? DEFAULT_STAFF_MODULE_KEYS : DEFAULT_STANDARD_MODULE_KEYS;
  }

  if (Boolean(row.is_staff) && !moduleAccess.includes("admin")) {
    moduleAccess.push("admin");
  }

  if (!Boolean(row.is_staff)) {
    moduleAccess = moduleAccess.filter((moduleKey) => moduleKey !== "admin");
  }

  if (!locationAccess.length) {
    locationAccess = getAllLocationValues();
  }

  return {
    moduleAccess: uniqueValues(moduleAccess),
    locationAccess: uniqueValues(locationAccess),
  };
}

function fetchUserRow(userId) {
  return db.prepare("SELECT * FROM auth_user WHERE id = ? LIMIT 1").get(userId);
}

function sanitizeUser(row, options = {}) {
  if (!row) {
    return null;
  }

  const access = options.access || resolveUserAccess(row);

  return {
    id: Number(row.id),
    username: String(row.username),
    firstName: String(row.first_name || ""),
    lastName: String(row.last_name || ""),
    displayName: buildDisplayName(row.first_name, row.last_name, row.username),
    email: String(row.email || ""),
    isStaff: Boolean(row.is_staff),
    isSuperuser: Boolean(row.is_superuser),
    isActive: Boolean(row.is_active),
    lastLogin: row.last_login || null,
    dateJoined: row.date_joined || null,
    moduleAccess: access.moduleAccess,
    locationAccess: access.locationAccess,
  };
}

function getCurrentSession() {
  bootstrapDatabase();

  if (!S.session) {
    return null;
  }

  const freshRow = fetchUserRow(S.session.id);

  if (!freshRow || !Boolean(freshRow.is_active)) {
    S.session = null;
    return null;
  }

  S.session = sanitizeUser(freshRow);
  return S.session;
}

function requireSession() {
  const session = getCurrentSession();

  if (!session) {
    throw new Error("Debes iniciar sesion para continuar.");
  }

  return session;
}

function requireStaffSession() {
  const session = requireSession();

  if (!session.isStaff && !session.isSuperuser) {
    throw new Error("No tienes permisos para administrar usuarios.");
  }

  return session;
}

function requireSuperuserSession() {
  const session = requireSession();

  if (!session.isSuperuser) {
    throw new Error("Solo un superusuario puede cambiar esos permisos.");
  }

  return session;
}

function requireModuleAccess(moduleKey) {
  const session = requireSession();
  const normalizedModuleKey = normalizeModuleKey(moduleKey);

  if (!normalizedModuleKey) {
    throw new Error("No reconoci ese modulo.");
  }

  if (session.isSuperuser) {
    return session;
  }

  if (normalizedModuleKey === "admin" && !session.isStaff) {
    throw new Error("No tienes permisos para administrar usuarios.");
  }

  if (!session.moduleAccess.includes(normalizedModuleKey)) {
    throw new Error(`No tienes permisos para usar el modulo ${getModuleDefinition(normalizedModuleKey)?.label || normalizedModuleKey}.`);
  }

  return session;
}

function requireLocationAccess(locationValue) {
  const session = requireSession();
  const normalizedLocation = normalizeLocationValue(locationValue);

  if (!normalizedLocation) {
    throw new Error("No reconoci ese local o bodega.");
  }

  if (session.isSuperuser) {
    return normalizedLocation;
  }

  if (!session.locationAccess.includes(normalizedLocation)) {
    throw new Error("No tienes acceso al local seleccionado.");
  }

  return normalizedLocation;
}

function buildSalt(length = 22) {
  let salt = "";

  while (salt.length < length) {
    const byte = crypto.randomBytes(1)[0];
    salt += SALT_ALPHABET[byte % SALT_ALPHABET.length];
  }

  return salt;
}

function makeDjangoPassword(password) {
  const salt = buildSalt();
  const digest = crypto
    .pbkdf2Sync(password, salt, DJANGO_DEFAULT_ITERATIONS, 32, "sha256")
    .toString("base64");

  return `${DJANGO_PBKDF2_PREFIX}$${DJANGO_DEFAULT_ITERATIONS}$${salt}$${digest}`;
}

function verifyDjangoPassword(password, encodedPassword) {
  if (!encodedPassword || typeof encodedPassword !== "string") {
    return false;
  }

  const [algorithm, iterationsRaw, salt, expectedDigest] = encodedPassword.split("$");

  if (algorithm !== DJANGO_PBKDF2_PREFIX || !iterationsRaw || !salt || !expectedDigest) {
    return false;
  }

  const iterations = Number(iterationsRaw);

  if (!Number.isInteger(iterations) || iterations <= 0) {
    return false;
  }

  const expectedBuffer = Buffer.from(expectedDigest, "base64");
  const actualBuffer = crypto.pbkdf2Sync(password, salt, iterations, expectedBuffer.length || 32, "sha256");

  if (actualBuffer.length !== expectedBuffer.length) {
    return false;
  }

  return crypto.timingSafeEqual(actualBuffer, expectedBuffer);
}

function refreshCurrentSession(userId) {
  const row = fetchUserRow(userId);
  S.session = row ? sanitizeUser(row) : null;
  return S.session;
}

function login(credentials) {
  bootstrapDatabase();

  const username = String(credentials?.username || "").trim();
  const password = String(credentials?.password || "");

  if (!username || !password) {
    throw new Error("Debes ingresar usuario y contrasena.");
  }

  const user = db.prepare("SELECT * FROM auth_user WHERE username = ? LIMIT 1").get(username);

  if (!user || !Boolean(user.is_active) || !verifyDjangoPassword(password, user.password)) {
    throw new Error("Usuario o contrasena incorrectos.");
  }

  const lastLogin = nowSql();
  db.prepare("UPDATE auth_user SET last_login = ? WHERE id = ?").run(lastLogin, user.id);
  S.session = sanitizeUser({ ...user, last_login: lastLogin });

  return S.session;
}

function logout() {
  S.session = null;
  return { success: true };
}

function getDashboardState() {
  const session = requireModuleAccess("dashboard");
  const row = db.prepare("SELECT state_value FROM app_state WHERE user_id = ? AND state_key = ?").get(session.id, DASHBOARD_STATE_KEY);

  if (!row) {
    return null;
  }

  try {
    return JSON.parse(row.state_value);
  } catch (error) {
    db.prepare("DELETE FROM app_state WHERE user_id = ? AND state_key = ?").run(session.id, DASHBOARD_STATE_KEY);
    return null;
  }
}

function saveDashboardState(payload) {
  const session = requireModuleAccess("dashboard");
  const statePayload = {
    config: payload?.config || null,
    lines: Array.isArray(payload?.lines) ? payload.lines : [],
    inventory: payload?.inventory || null,
  };

  db.prepare(`
    INSERT INTO app_state (user_id, state_key, state_value, updated_at)
    VALUES (?, ?, ?, ?)
    ON CONFLICT(user_id, state_key) DO UPDATE SET
      state_value = excluded.state_value,
      updated_at = excluded.updated_at
  `).run(session.id, DASHBOARD_STATE_KEY, JSON.stringify(statePayload), nowSql());

  return { saved: true };
}

function clearDashboardState() {
  const session = requireModuleAccess("dashboard");
  db.prepare("DELETE FROM app_state WHERE user_id = ? AND state_key = ?").run(session.id, DASHBOARD_STATE_KEY);
  return { cleared: true };
}

function buildHistoryUserLabel(row) {
  return buildDisplayName(row?.first_name, row?.last_name, row?.username);
}

function mapHistoryLine(row) {
  return {
    id: Number(row.id || 0),
    position: Number(row.position || 0),
    code: String(row.code || ""),
    product: String(row.product || ""),
    packs: Number(row.packs || 0),
    pcs: Number(row.pcs || 0),
    total: Number(row.total || 0),
    originValue: row.origin_value || null,
    originLabel: row.origin_label || null,
  };
}

function mapHistoryOrderLine(row) {
  return {
    id: Number(row.id || 0),
    position: Number(row.position || 0),
    code: String(row.code || ""),
    product: String(row.product || ""),
    packs: Number(row.requested_packs || 0),
    pcs: Number(row.pcs || 0),
    total: Number(row.total_requested_units || 0),
    originValue: null,
    originLabel: null,
  };
}

function mapHistorySheet(row, options = {}) {
  return {
    id: Number(row.id || 0),
    position: Number(row.position || 0),
    sheetName: String(row.sheet_name || "Movimiento"),
    title: String(row.title || ""),
    originValue: row.origin_value || null,
    originLabel: row.origin_label || null,
    destinationValue: row.destination_value || null,
    destinationLabel: row.destination_label || null,
    lineCount: Number(row.line_count || 0),
    totalPacks: Number(row.total_packs || 0),
    totalUnits: Number(row.total_units || 0),
    previewRows: Array.isArray(options.previewRows) ? options.previewRows : [],
    lines: Array.isArray(options.lines) ? options.lines : [],
  };
}

function mapHistoryExport(row, sheets = []) {
  return {
    id: Number(row.id || 0),
    historyKey: `movement:${Number(row.id || 0)}`,
    entryType: "movement",
    entryTypeLabel: "Salida",
    entryTone: "movement",
    movementDate: String(row.movement_date || ""),
    title: String(row.title || ""),
    destinationValue: row.destination_value || null,
    destinationLabel: row.destination_label || null,
    originValue: row.origin_value || null,
    originLabel: row.origin_label || null,
    secondaryOriginValue: row.secondary_origin_value || null,
    secondaryOriginLabel: row.secondary_origin_label || null,
    isMixed: Boolean(row.is_mixed),
    sheetCount: Number(row.sheet_count || 0),
    lineCount: Number(row.line_count || 0),
    totalPacks: Number(row.total_packs || 0),
    totalUnits: Number(row.total_units || 0),
    fileName: row.file_name || null,
    filePath: row.file_path || null,
    createdAt: row.created_at || null,
    userId: Number(row.user_id || 0),
    username: row.username || null,
    userDisplayName: buildHistoryUserLabel(row),
    statusKey: null,
    statusLabel: null,
    sheets,
  };
}

function resolveHistoryOrderTone(statusKey) {
  if (statusKey === "completed") {
    return "order-completed";
  }

  if (statusKey === "reviewed") {
    return "order-reviewed";
  }

  return "order-pending";
}

function mapHistoryOrderRecord(row, lines = [], options = {}) {
  const locationDefinition = getLocationDefinition(row.location_value);
  const locationLabel = locationDefinition?.label || row.location_value || "";
  const statusKey = String(row.status_key || "pending");
  const statusLabel = ORDER_STATUS_LABELS[statusKey] || ORDER_STATUS_LABELS.pending;
  const previewRows = Array.isArray(options.previewRows) ? options.previewRows : [];
  const totalPacks = lines.length
    ? lines.reduce((acc, line) => acc + Number(line.packs || 0), 0)
    : Number(row.total_requested_packs || 0);
  const sheet = mapHistorySheet({
    id: Number(row.id || 0),
    position: 1,
    sheet_name: "Pedido",
    title: `${locationLabel} | ${statusLabel}`,
    origin_value: null,
    origin_label: null,
    destination_value: row.location_value || null,
    destination_label: locationLabel,
    line_count: Number(row.line_count || lines.length || 0),
    total_packs: totalPacks,
    total_units: Number(row.total_requested_units || 0),
  }, {
    previewRows,
    lines,
  });

  return {
    id: Number(row.id || 0),
    historyKey: `order:${Number(row.id || 0)}`,
    entryType: "order",
    entryTypeLabel: "Pedido",
    entryTone: resolveHistoryOrderTone(statusKey),
    movementDate: String(row.created_at || "").slice(0, 10),
    title: `Pedido ${locationLabel} #${Number(row.id || 0)}`,
    destinationValue: row.location_value || null,
    destinationLabel: locationLabel,
    originValue: null,
    originLabel: null,
    secondaryOriginValue: null,
    secondaryOriginLabel: null,
    isMixed: false,
    sheetCount: 1,
    lineCount: Number(row.line_count || lines.length || 0),
    totalPacks,
    totalUnits: Number(row.total_requested_units || 0),
    fileName: null,
    filePath: null,
    createdAt: row.created_at || null,
    userId: Number(row.created_by_user_id || 0),
    username: row.username || null,
    userDisplayName: buildDisplayName(row.first_name, row.last_name, row.username || row.created_by_name),
    statusKey,
    statusLabel,
    sheets: [sheet],
  };
}

function compareHistoryRecordsDesc(left, right) {
  const leftDate = String(left?.movementDate || "");
  const rightDate = String(right?.movementDate || "");

  if (leftDate !== rightDate) {
    return rightDate.localeCompare(leftDate);
  }

  const leftCreatedAt = String(left?.createdAt || "");
  const rightCreatedAt = String(right?.createdAt || "");

  if (leftCreatedAt !== rightCreatedAt) {
    return rightCreatedAt.localeCompare(leftCreatedAt);
  }

  return Number(right?.id || 0) - Number(left?.id || 0);
}

function saveMovementExport(payload) {
  bootstrapDatabase();

  const session = requireSession();
  const movementDate = String(payload?.movementDate || "").trim();
  const title = String(payload?.title || "").trim();
  const destinationValue = String(payload?.destinationValue || "").trim() || null;
  const destinationLabel = String(payload?.destinationLabel || destinationValue || "").trim();
  const originValue = String(payload?.originValue || "").trim() || null;
  const originLabel = String(payload?.originLabel || originValue || "").trim() || null;
  const secondaryOriginValue = String(payload?.secondaryOriginValue || "").trim() || null;
  const secondaryOriginLabel = String(payload?.secondaryOriginLabel || secondaryOriginValue || "").trim() || null;
  const fileName = String(payload?.fileName || "").trim() || null;
  const filePath = String(payload?.filePath || "").trim() || null;
  const isMixed = Boolean(payload?.isMixed);
  const rawSheets = Array.isArray(payload?.sheets) ? payload.sheets : [];

  if (!/^\d{4}-\d{2}-\d{2}$/.test(movementDate)) {
    throw new Error("La fecha del movimiento no es valida.");
  }

  if (!title) {
    throw new Error("Necesito un titulo para guardar la salida en historial.");
  }

  if (!destinationLabel) {
    throw new Error("Necesito un destino para guardar la salida en historial.");
  }

  const normalizedSheets = rawSheets
    .map((sheet, sheetIndex) => {
      const sheetOriginValue = String(sheet?.originValue || originValue || "").trim() || null;
      const sheetOriginLabel = String(sheet?.originLabel || sheetOriginValue || originLabel || "").trim() || null;
      const sheetDestinationValue = String(sheet?.destinationValue || destinationValue || "").trim() || destinationValue || null;
      const sheetDestinationLabel = String(sheet?.destinationLabel || sheetDestinationValue || destinationLabel || "").trim();
      const sheetTitle = String(sheet?.title || title).trim() || title;
      const sheetName = String(sheet?.sheetName || `Movimiento ${sheetIndex + 1}`).trim() || `Movimiento ${sheetIndex + 1}`;
      const rawLines = Array.isArray(sheet?.lines) ? sheet.lines : [];
      const lines = rawLines
        .map((line) => {
          const code = String(line?.code || "").trim();
          const product = String(line?.product || "").trim();
          const packs = toSafeInteger(line?.packs);
          const pcs = toSafeInteger(line?.pcs);
          const total = toSafeInteger(line?.total || packs * pcs);
          const lineOriginValue = String(line?.originValue || line?.origin || sheetOriginValue || "").trim() || null;
          const lineOriginLabel = String(line?.originLabel || lineOriginValue || sheetOriginLabel || "").trim() || null;

          if (!code || !product) {
            return null;
          }

          return {
            code,
            product,
            packs,
            pcs,
            total,
            originValue: lineOriginValue,
            originLabel: lineOriginLabel,
          };
        })
        .filter(Boolean);

      return {
        sheetName,
        title: sheetTitle,
        originValue: sheetOriginValue,
        originLabel: sheetOriginLabel,
        destinationValue: sheetDestinationValue,
        destinationLabel: sheetDestinationLabel,
        lineCount: lines.length,
        totalPacks: lines.reduce((acc, line) => acc + line.packs, 0),
        totalUnits: lines.reduce((acc, line) => acc + line.total, 0),
        lines,
      };
    })
    .filter((sheet) => sheet.lineCount > 0);

  if (!normalizedSheets.length) {
    throw new Error("No encontre filas validas para guardar en historial.");
  }

  const timestamp = nowSql();
  const totalPacks = normalizedSheets.reduce((acc, sheet) => acc + sheet.totalPacks, 0);
  const totalUnits = normalizedSheets.reduce((acc, sheet) => acc + sheet.totalUnits, 0);
  const lineCount = normalizedSheets.reduce((acc, sheet) => acc + sheet.lineCount, 0);
  const insertExport = db.prepare(`
    INSERT INTO movement_export (
      user_id,
      movement_date,
      title,
      destination_value,
      destination_label,
      origin_value,
      origin_label,
      secondary_origin_value,
      secondary_origin_label,
      is_mixed,
      sheet_count,
      line_count,
      total_packs,
      total_units,
      file_name,
      file_path,
      created_at
    )
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const insertSheet = db.prepare(`
    INSERT INTO movement_export_sheet (
      export_id,
      position,
      sheet_name,
      title,
      origin_value,
      origin_label,
      destination_value,
      destination_label,
      line_count,
      total_packs,
      total_units,
      created_at
    )
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const insertLine = db.prepare(`
    INSERT INTO movement_export_line (
      sheet_id,
      position,
      code,
      product,
      packs,
      pcs,
      total,
      origin_value,
      origin_label,
      created_at
    )
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const transaction = db.transaction(() => {
    const exportResult = insertExport.run(
      session.id,
      movementDate,
      title,
      destinationValue,
      destinationLabel,
      originValue,
      originLabel,
      secondaryOriginValue,
      secondaryOriginLabel,
      isMixed ? 1 : 0,
      normalizedSheets.length,
      lineCount,
      totalPacks,
      totalUnits,
      fileName,
      filePath,
      timestamp,
    );
    const exportId = Number(exportResult.lastInsertRowid);

    normalizedSheets.forEach((sheet, sheetIndex) => {
      const sheetResult = insertSheet.run(
        exportId,
        sheetIndex + 1,
        sheet.sheetName,
        sheet.title,
        sheet.originValue,
        sheet.originLabel,
        sheet.destinationValue,
        sheet.destinationLabel,
        sheet.lineCount,
        sheet.totalPacks,
        sheet.totalUnits,
        timestamp,
      );
      const sheetId = Number(sheetResult.lastInsertRowid);

      sheet.lines.forEach((line, lineIndex) => {
        insertLine.run(
          sheetId,
          lineIndex + 1,
          line.code,
          line.product,
          line.packs,
          line.pcs,
          line.total,
          line.originValue,
          line.originLabel,
          timestamp,
        );
      });
    });

    return exportId;
  });

  return {
    id: transaction(),
    saved: true,
  };
}

function listMovementHistoryMonth(payload) {
  bootstrapDatabase();
  const session = requireModuleAccess("history");

  const month = normalizeMonthKey(payload?.month);
  const exportRows = db.prepare(`
    SELECT
      movement_export.*,
      auth_user.username,
      auth_user.first_name,
      auth_user.last_name
    FROM movement_export
    LEFT JOIN auth_user ON auth_user.id = movement_export.user_id
    WHERE substr(movement_export.movement_date, 1, 7) = ?
    ORDER BY movement_export.movement_date DESC, movement_export.created_at DESC, movement_export.id DESC
  `).all(month);
  const rangeRow = db.prepare(`
    SELECT
      COUNT(*) AS total_exports,
      MIN(movement_date) AS min_date,
      MAX(movement_date) AS max_date
    FROM movement_export
  `).get();
  const sheetStmt = db.prepare(`
    SELECT
      id,
      export_id,
      position,
      sheet_name,
      title,
      origin_value,
      origin_label,
      destination_value,
      destination_label,
      line_count,
      total_packs,
      total_units
    FROM movement_export_sheet
    WHERE export_id = ?
    ORDER BY position ASC
  `);
  const previewStmt = db.prepare(`
    SELECT
      id,
      position,
      code,
      product,
      packs,
      pcs,
      total,
      origin_value,
      origin_label
    FROM movement_export_line
    WHERE sheet_id = ?
    ORDER BY position ASC
    LIMIT 4
  `);
  const orderPreviewStmt = db.prepare(`
    SELECT
      id,
      position,
      code,
      product,
      pcs,
      requested_packs,
      total_requested_units
    FROM order_request_line
    WHERE order_id = ?
    ORDER BY position ASC
    LIMIT 4
  `);
  const accessibleLocations = session.isSuperuser ? [] : session.locationAccess;
  let orderRows = [];
  let orderRangeRow = { total_orders: 0, min_date: null, max_date: null };

  if (session.isSuperuser) {
    orderRows = db.prepare(`
      SELECT
        order_request.*,
        auth_user.username,
        auth_user.first_name,
        auth_user.last_name,
        COALESCE(SUM(order_request_line.requested_packs), 0) AS total_requested_packs
      FROM order_request
      LEFT JOIN auth_user ON auth_user.id = order_request.created_by_user_id
      LEFT JOIN order_request_line ON order_request_line.order_id = order_request.id
      WHERE substr(order_request.created_at, 1, 7) = ?
      GROUP BY order_request.id
      ORDER BY order_request.created_at DESC, order_request.id DESC
    `).all(month);
    orderRangeRow = db.prepare(`
      SELECT
        COUNT(*) AS total_orders,
        MIN(substr(created_at, 1, 10)) AS min_date,
        MAX(substr(created_at, 1, 10)) AS max_date
      FROM order_request
    `).get();
  } else if (accessibleLocations.length) {
    const { clause, params } = buildInClause(accessibleLocations);
    orderRows = db.prepare(`
      SELECT
        order_request.*,
        auth_user.username,
        auth_user.first_name,
        auth_user.last_name,
        COALESCE(SUM(order_request_line.requested_packs), 0) AS total_requested_packs
      FROM order_request
      LEFT JOIN auth_user ON auth_user.id = order_request.created_by_user_id
      LEFT JOIN order_request_line ON order_request_line.order_id = order_request.id
      WHERE substr(order_request.created_at, 1, 7) = ?
        AND order_request.location_value IN (${clause})
      GROUP BY order_request.id
      ORDER BY order_request.created_at DESC, order_request.id DESC
    `).all(month, ...params);
    orderRangeRow = db.prepare(`
      SELECT
        COUNT(*) AS total_orders,
        MIN(substr(created_at, 1, 10)) AS min_date,
        MAX(substr(created_at, 1, 10)) AS max_date
      FROM order_request
      WHERE location_value IN (${clause})
    `).get(...params);
  }

  const exportItems = exportRows.map((row) => {
    const sheets = sheetStmt.all(row.id).map((sheet) => mapHistorySheet(
      sheet,
      { previewRows: previewStmt.all(sheet.id).map(mapHistoryLine) },
    ));

    return mapHistoryExport(row, sheets);
  });
  const orderItems = orderRows.map((row) => mapHistoryOrderRecord(
    row,
    [],
    { previewRows: orderPreviewStmt.all(row.id).map(mapHistoryOrderLine) },
  ));
  const allItems = [...exportItems, ...orderItems].sort(compareHistoryRecordsDesc);
  const minDates = [rangeRow?.min_date, orderRangeRow?.min_date].filter(Boolean).sort();
  const maxDates = [rangeRow?.max_date, orderRangeRow?.max_date].filter(Boolean).sort();
  const totalRecords = Number(rangeRow?.total_exports || 0) + Number(orderRangeRow?.total_orders || 0);

  return {
    month,
    totalExports: totalRecords,
    minMonth: minDates.length ? String(minDates[0]).slice(0, 7) : null,
    maxMonth: maxDates.length ? String(maxDates[maxDates.length - 1]).slice(0, 7) : null,
    items: allItems,
  };
}

function getMovementHistoryExport(payload) {
  bootstrapDatabase();
  requireModuleAccess("history");

  const exportId = Number(payload?.exportId);

  if (!Number.isInteger(exportId) || exportId <= 0) {
    throw new Error("No encontre esa salida en el historial.");
  }

  const row = db.prepare(`
    SELECT
      movement_export.*,
      auth_user.username,
      auth_user.first_name,
      auth_user.last_name
    FROM movement_export
    LEFT JOIN auth_user ON auth_user.id = movement_export.user_id
    WHERE movement_export.id = ?
    LIMIT 1
  `).get(exportId);

  if (!row) {
    throw new Error("No encontre esa salida en el historial.");
  }

  const sheets = db.prepare(`
    SELECT
      id,
      export_id,
      position,
      sheet_name,
      title,
      origin_value,
      origin_label,
      destination_value,
      destination_label,
      line_count,
      total_packs,
      total_units
    FROM movement_export_sheet
    WHERE export_id = ?
    ORDER BY position ASC
  `).all(exportId).map((sheet) => mapHistorySheet(
    sheet,
    {
      lines: db.prepare(`
        SELECT
          id,
          position,
          code,
          product,
          packs,
          pcs,
          total,
          origin_value,
          origin_label
        FROM movement_export_line
        WHERE sheet_id = ?
        ORDER BY position ASC
      `).all(sheet.id).map(mapHistoryLine),
    },
  ));

  return mapHistoryExport(row, sheets);
}

function getHistoryRecord(payload) {
  bootstrapDatabase();
  requireModuleAccess("history");

  const entryType = String(payload?.entryType || "movement").trim().toLowerCase();
  const recordId = Number(payload?.recordId);

  if (!Number.isInteger(recordId) || recordId <= 0) {
    throw new Error("No encontre ese registro del historial.");
  }

  if (entryType === "order") {
    const row = db.prepare(`
      SELECT
        order_request.*,
        auth_user.username,
        auth_user.first_name,
        auth_user.last_name
      FROM order_request
      LEFT JOIN auth_user ON auth_user.id = order_request.created_by_user_id
      WHERE order_request.id = ?
      LIMIT 1
    `).get(recordId);

    if (!row) {
      throw new Error("No encontre ese pedido en el historial.");
    }

    requireLocationAccess(row.location_value);

    const lines = db.prepare(`
      SELECT
        id,
        position,
        code,
        product,
        pcs,
        requested_packs,
        total_requested_units
      FROM order_request_line
      WHERE order_id = ?
      ORDER BY position ASC
    `).all(recordId).map(mapHistoryOrderLine);

    return mapHistoryOrderRecord(row, lines);
  }

  return getMovementHistoryExport({ exportId: recordId });
}

function saveUserAccess(userId, moduleAccess, locationAccess) {
  const normalizedModuleAccess = normalizeModuleKeys(moduleAccess);
  const normalizedLocationAccess = normalizeLocationValues(locationAccess);
  const insertModule = db.prepare(`
    INSERT INTO user_module_access (user_id, module_key, created_at)
    VALUES (?, ?, ?)
  `);
  const insertLocation = db.prepare(`
    INSERT INTO user_location_access (user_id, location_value, created_at)
    VALUES (?, ?, ?)
  `);
  const transaction = db.transaction(() => {
    db.prepare("DELETE FROM user_module_access WHERE user_id = ?").run(userId);
    db.prepare("DELETE FROM user_location_access WHERE user_id = ?").run(userId);

    normalizedModuleAccess.forEach((moduleKey) => {
      insertModule.run(userId, moduleKey, nowSql());
    });

    normalizedLocationAccess.forEach((locationValue) => {
      insertLocation.run(userId, locationValue, nowSql());
    });
  });

  transaction();
}

function listUsers() {
  requireModuleAccess("admin");

  return db
    .prepare(`
      SELECT id, username, first_name, last_name, email, is_staff, is_superuser, is_active, last_login, date_joined
      FROM auth_user
      ORDER BY username COLLATE NOCASE ASC
    `)
    .all()
    .map(sanitizeUser);
}

function createUser(payload) {
  const session = requireStaffSession();
  const username = String(payload?.username || "").trim();
  const password = String(payload?.password || "");
  const firstName = String(payload?.firstName || "").trim();
  const lastName = String(payload?.lastName || "").trim();
  const email = String(payload?.email || "").trim();
  let isStaff = Boolean(payload?.isStaff);
  let isSuperuser = Boolean(payload?.isSuperuser);
  const isActive = payload?.isActive !== false;
  let moduleAccess = normalizeModuleKeys(payload?.moduleAccess);
  let locationAccess = normalizeLocationValues(payload?.locationAccess);

  if (!username) {
    throw new Error("El usuario es obligatorio.");
  }

  if (password.length < 6) {
    throw new Error("La contrasena debe tener al menos 6 caracteres.");
  }

  if (!session.isSuperuser) {
    isStaff = false;
    isSuperuser = false;
  }

  if (isSuperuser) {
    isStaff = true;
    moduleAccess = getAllModuleKeys();
    locationAccess = getAllLocationValues();
  } else {
    if (!moduleAccess.length) {
      throw new Error("Selecciona al menos un modulo para este usuario.");
    }

    if (!locationAccess.length) {
      throw new Error("Debes asignar al menos un local o bodega.");
    }

    if (!isStaff) {
      moduleAccess = moduleAccess.filter((moduleKey) => moduleKey !== "admin");
    }

    if (isStaff && !moduleAccess.includes("admin")) {
      moduleAccess.push("admin");
    }
  }

  const existing = db.prepare("SELECT id FROM auth_user WHERE username = ? LIMIT 1").get(username);

  if (existing) {
    throw new Error("Ya existe un usuario con ese nombre.");
  }

  const passwordHash = makeDjangoPassword(password);
  const dateJoined = nowSql();
  const transaction = db.transaction(() => {
    const result = db.prepare(`
      INSERT INTO auth_user (
        password,
        last_login,
        is_superuser,
        username,
        last_name,
        email,
        is_staff,
        is_active,
        date_joined,
        first_name
      )
      VALUES (?, NULL, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      passwordHash,
      isSuperuser ? 1 : 0,
      username,
      lastName,
      email,
      isStaff ? 1 : 0,
      isActive ? 1 : 0,
      dateJoined,
      firstName,
    );
    const userId = Number(result.lastInsertRowid);
    saveUserAccess(userId, moduleAccess, locationAccess);
    return userId;
  });

  return sanitizeUser(fetchUserRow(transaction()));
}

function updateUser(payload) {
  const session = requireStaffSession();
  const userId = Number(payload?.userId);
  const target = db.prepare("SELECT * FROM auth_user WHERE id = ? LIMIT 1").get(userId);

  if (!target) {
    throw new Error("No encontre ese usuario.");
  }

  const targetAccess = resolveUserAccess(target);
  const firstName = String(payload?.firstName ?? target.first_name).trim();
  const lastName = String(payload?.lastName ?? target.last_name).trim();
  const email = String(payload?.email ?? target.email).trim();
  let isStaff = Boolean(payload?.isStaff ?? target.is_staff);
  let isSuperuser = Boolean(payload?.isSuperuser ?? target.is_superuser);
  let isActive = Boolean(payload?.isActive ?? target.is_active);
  let moduleAccess = payload?.moduleAccess != null
    ? normalizeModuleKeys(payload.moduleAccess)
    : targetAccess.moduleAccess;
  let locationAccess = payload?.locationAccess != null
    ? normalizeLocationValues(payload.locationAccess)
    : targetAccess.locationAccess;

  if (!session.isSuperuser) {
    isStaff = Boolean(target.is_staff);
    isSuperuser = Boolean(target.is_superuser);
    isActive = Boolean(target.is_active);
    moduleAccess = targetAccess.moduleAccess;
    locationAccess = targetAccess.locationAccess;
  }

  if (session.id === userId && session.isSuperuser && !isSuperuser) {
    throw new Error("No puedes quitarte a ti mismo el rol de superusuario.");
  }

  if (session.id === userId && session.isStaff && !isStaff) {
    throw new Error("No puedes quitarte a ti mismo el acceso administrativo.");
  }

  if (isSuperuser) {
    isStaff = true;
    moduleAccess = getAllModuleKeys();
    locationAccess = getAllLocationValues();
  } else {
    if (!moduleAccess.length) {
      throw new Error("Selecciona al menos un modulo para este usuario.");
    }

    if (!locationAccess.length) {
      throw new Error("Debes asignar al menos un local o bodega.");
    }

    if (!isStaff) {
      moduleAccess = moduleAccess.filter((moduleKey) => moduleKey !== "admin");
    }

    if (isStaff && !moduleAccess.includes("admin")) {
      moduleAccess.push("admin");
    }
  }

  if (!isActive && session.id === userId) {
    throw new Error("No puedes desactivar tu propio usuario.");
  }

  const transaction = db.transaction(() => {
    db.prepare(`
      UPDATE auth_user
      SET first_name = ?, last_name = ?, email = ?, is_staff = ?, is_superuser = ?, is_active = ?
      WHERE id = ?
    `).run(
      firstName,
      lastName,
      email,
      isStaff ? 1 : 0,
      isSuperuser ? 1 : 0,
      isActive ? 1 : 0,
      userId,
    );

    saveUserAccess(userId, moduleAccess, locationAccess);
  });

  transaction();

  if (S.session && S.session.id === userId) {
    refreshCurrentSession(userId);
  }

  return sanitizeUser(fetchUserRow(userId));
}

function resetUserPassword(payload) {
  const session = requireStaffSession();
  const userId = Number(payload?.userId);
  const newPassword = String(payload?.newPassword || "");
  const target = db.prepare("SELECT id, is_staff, is_superuser FROM auth_user WHERE id = ? LIMIT 1").get(userId);

  if (!target) {
    throw new Error("No encontre ese usuario.");
  }

  if (newPassword.length < 6) {
    throw new Error("La nueva contrasena debe tener al menos 6 caracteres.");
  }

  if (!session.isSuperuser && (Boolean(target.is_staff) || Boolean(target.is_superuser))) {
    throw new Error("Solo un superusuario puede resetear contrasenas administrativas.");
  }

  db.prepare("UPDATE auth_user SET password = ? WHERE id = ?").run(makeDjangoPassword(newPassword), userId);
  return { updated: true };
}

function getAppCatalog() {
  bootstrapDatabase();

  return {
    modules: cloneModules(),
    locations: cloneLocations(),
    stockStatuses: Object.entries(STOCK_STATUS_LABELS).map(([key, label]) => ({ key, label })),
    orderStatuses: Object.entries(ORDER_STATUS_LABELS).map(([key, label]) => ({ key, label })),
  };
}

function normalizeInventoryItem(rawItem, locationValue, sourceName) {
  const code = cleanProductCode(rawItem?.code);
  const product = String(rawItem?.product || "").trim();
  const pcs = toSafeInteger(rawItem?.pcs);
  const stock = toSafeNumber(rawItem?.stock);
  const cost = toOptionalNumber(rawItem?.cost);
  const sale = toOptionalNumber(rawItem?.sale);
  const minStock = Math.max(0, toSafeNumber(rawItem?.minStock));
  const maxStock = Math.max(0, toSafeNumber(rawItem?.maxStock));
  const locationDefinition = getLocationDefinition(locationValue);

  if (!locationDefinition || !code || !product) {
    return null;
  }

  const item = {
    locationValue: locationDefinition.value,
    locationLabel: locationDefinition.label,
    sourceName: String(sourceName || rawItem?.sourceName || "").trim() || null,
    code,
    product,
    pcs,
    stock,
    cost,
    sale,
    minStock,
    maxStock,
  };

  return {
    ...item,
    searchText: buildInventorySearchText(item),
  };
}

function mapInventoryItem(row) {
  const locationDefinition = getLocationDefinition(row.location_value);
  const thresholds = resolveStockThresholds(
    row.pcs,
    row.custom_low_stock_units,
    row.custom_medium_stock_units,
    row.min_stock,
    row.max_stock,
  );
  const stockStatus = resolveStockStatusKey(row.stock, thresholds);

  return {
    locationValue: row.location_value,
    locationLabel: locationDefinition?.label || row.location_value,
    code: String(row.code || ""),
    product: String(row.product || ""),
    pcs: Number(row.pcs || 0),
    stock: Number(row.stock || 0),
    cost: row.cost == null ? null : Number(row.cost),
    sale: row.sale == null ? null : Number(row.sale),
    sourceName: row.source_name || null,
    stockStatus,
    stockStatusLabel: STOCK_STATUS_LABELS[stockStatus] || STOCK_STATUS_LABELS.medium,
    lowThresholdUnits: Number(thresholds.low || 0),
    mediumThresholdUnits: Number(thresholds.medium || 0),
    minStock: Number(row.min_stock || 0),
    maxStock: Number(row.max_stock || 0),
    hasCustomThreshold: row.custom_low_stock_units != null || row.custom_medium_stock_units != null,
    uploadedAt: row.uploaded_at || null,
  };
}

function dedupeInventoryItems(items) {
  const byCode = new Map();

  items.forEach((item) => {
    if (!item?.code) {
      return;
    }

    byCode.set(item.code, item);
  });

  return Array.from(byCode.values());
}

function getInventoryOverview(payload) {
  bootstrapDatabase();
  requireModuleAccess("orders");

  const requestedLocation = payload?.locationValue || requireSession().locationAccess[0] || getAllLocationValues()[0];
  const locationValue = requireLocationAccess(requestedLocation);
  const uploadRow = db.prepare(`
    SELECT
      inventory_upload.*,
      auth_user.username AS uploaded_by_username,
      auth_user.first_name AS uploaded_by_first_name,
      auth_user.last_name AS uploaded_by_last_name
    FROM inventory_upload
    LEFT JOIN auth_user ON auth_user.id = inventory_upload.uploaded_by_user_id
    WHERE inventory_upload.location_value = ?
    LIMIT 1
  `).get(locationValue);
  const items = db.prepare(`
    SELECT
      location_inventory.*,
      location_inventory_threshold.low_stock_units AS custom_low_stock_units,
      location_inventory_threshold.medium_stock_units AS custom_medium_stock_units
    FROM location_inventory
    LEFT JOIN location_inventory_threshold
      ON location_inventory_threshold.location_value = location_inventory.location_value
      AND location_inventory_threshold.code = location_inventory.code
    WHERE location_inventory.location_value = ?
    ORDER BY location_inventory.product COLLATE NOCASE ASC
  `).all(locationValue).map(mapInventoryItem)
    .sort((left, right) => {
      const leftWeight = left.stockStatus === "low" ? 0 : left.stockStatus === "medium" ? 1 : 2;
      const rightWeight = right.stockStatus === "low" ? 0 : right.stockStatus === "medium" ? 1 : 2;

      if (leftWeight !== rightWeight) {
        return leftWeight - rightWeight;
      }

      if (left.stock !== right.stock) {
        return left.stock - right.stock;
      }

      return left.product.localeCompare(right.product, "es-CL");
    });

  const summary = items.reduce((acc, item) => {
    acc.total += 1;
    acc[item.stockStatus] += 1;
    return acc;
  }, { total: 0, low: 0, medium: 0, high: 0 });

  return {
    locationValue,
    locationLabel: getLocationDefinition(locationValue)?.label || locationValue,
    fileName: uploadRow?.file_name || null,
    uploadedAt: uploadRow?.uploaded_at || null,
    uploadedBy: uploadRow
      ? buildDisplayName(uploadRow.uploaded_by_first_name, uploadRow.uploaded_by_last_name, uploadRow.uploaded_by_username)
      : null,
    totalItems: Number(uploadRow?.total_items || items.length),
    summary,
    items,
  };
}

function saveInventoryUpload(payload) {
  bootstrapDatabase();

  const session = requireModuleAccess("orders");
  const locationValue = requireLocationAccess(payload?.locationValue);
  const fileName = String(payload?.fileName || "").trim() || null;
  const rawItems = Array.isArray(payload?.items) ? payload.items : [];
  const normalizedItems = dedupeInventoryItems(rawItems
    .map((item) => normalizeInventoryItem(item, locationValue, fileName))
    .filter(Boolean));

  if (!normalizedItems.length) {
    throw new Error("No encontre filas validas para ese inventario.");
  }

  const timestamp = nowSql();
  const insertItem = db.prepare(`
    INSERT INTO location_inventory (
      location_value,
      code,
      product,
      pcs,
      stock,
      cost,
      sale,
      source_name,
      search_text,
      uploaded_by_user_id,
      uploaded_at,
      min_stock,
      max_stock
    )
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const transaction = db.transaction(() => {
    db.prepare("DELETE FROM location_inventory WHERE location_value = ?").run(locationValue);

    normalizedItems.forEach((item) => {
      insertItem.run(
        item.locationValue,
        item.code,
        item.product,
        item.pcs,
        item.stock,
        item.cost,
        item.sale,
        item.sourceName,
        item.searchText,
        session.id,
        timestamp,
        item.minStock,
        item.maxStock,
      );
    });

    db.prepare(`
      INSERT INTO inventory_upload (
        location_value,
        file_name,
        uploaded_by_user_id,
        uploaded_at,
        total_items
      )
      VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(location_value) DO UPDATE SET
        file_name = excluded.file_name,
        uploaded_by_user_id = excluded.uploaded_by_user_id,
        uploaded_at = excluded.uploaded_at,
        total_items = excluded.total_items
    `).run(locationValue, fileName, session.id, timestamp, normalizedItems.length);
  });

  transaction();

  const overview = getInventoryOverview({ locationValue });
  recordStockSnapshot(locationValue, overview.summary);
  return overview;
}

// Foto diaria del stock por local (alimenta las tendencias del dashboard).
function recordStockSnapshot(locationValue, summary) {
  db.prepare(`
    INSERT INTO stock_snapshot (location_value, day, total, low, medium, high) VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(location_value, day) DO UPDATE SET total = excluded.total, low = excluded.low, medium = excluded.medium, high = excluded.high
  `).run(locationValue, nowSql().slice(0, 10), summary.total, summary.low, summary.medium, summary.high);
}

function updateInventoryThreshold(payload) {
  bootstrapDatabase();
  requireModuleAccess("orders");

  const session = requireSession();
  const locationValue = requireLocationAccess(payload?.locationValue);
  const code = cleanProductCode(payload?.code);
  const lowStockUnits = Math.max(0, toSafeNumber(payload?.lowStockUnits));
  const mediumStockUnits = Math.max(lowStockUnits + 1, toSafeNumber(payload?.mediumStockUnits));
  const inventoryRow = db.prepare("SELECT code FROM location_inventory WHERE location_value = ? AND code = ? LIMIT 1").get(locationValue, code);

  if (!inventoryRow) {
    throw new Error("No encontre ese producto dentro del inventario activo.");
  }

  db.prepare(`
    INSERT INTO location_inventory_threshold (
      location_value,
      code,
      low_stock_units,
      medium_stock_units,
      updated_by_user_id,
      updated_at
    )
    VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(location_value, code) DO UPDATE SET
      low_stock_units = excluded.low_stock_units,
      medium_stock_units = excluded.medium_stock_units,
      updated_by_user_id = excluded.updated_by_user_id,
      updated_at = excluded.updated_at
  `).run(locationValue, code, lowStockUnits, mediumStockUnits, session.id, nowSql());

  return getInventoryOverview({ locationValue });
}

function mapOrderLine(row) {
  return {
    id: Number(row.id || 0),
    position: Number(row.position || 0),
    code: String(row.code || ""),
    product: String(row.product || ""),
    pcs: Number(row.pcs || 0),
    currentStock: Number(row.current_stock || 0),
    requestedPacks: Number(row.requested_packs || 0),
    requestedUnits: Number(row.requested_units || 0),
    totalRequestedUnits: Number(row.total_requested_units || 0),
    thresholdStatus: String(row.threshold_status || "medium"),
    thresholdStatusLabel: STOCK_STATUS_LABELS[String(row.threshold_status || "medium")] || STOCK_STATUS_LABELS.medium,
  };
}

function mapOrderRecord(row, lines = []) {
  const locationDefinition = getLocationDefinition(row.location_value);

  return {
    id: Number(row.id || 0),
    locationValue: row.location_value || null,
    locationLabel: locationDefinition?.label || row.location_value || "",
    createdByUserId: Number(row.created_by_user_id || 0),
    createdByDisplayName: buildDisplayName(row.first_name, row.last_name, row.username || row.created_by_name),
    createdByName: row.created_by_name || null,
    note: row.note || "",
    statusKey: String(row.status_key || "pending"),
    statusLabel: ORDER_STATUS_LABELS[String(row.status_key || "pending")] || ORDER_STATUS_LABELS.pending,
    lineCount: Number(row.line_count || 0),
    totalRequestedUnits: Number(row.total_requested_units || 0),
    createdAt: row.created_at || null,
    updatedAt: row.updated_at || null,
    lines,
  };
}

function createNotification(userId, payload) {
  db.prepare(`
    INSERT INTO app_notification (
      user_id,
      type_key,
      title,
      message,
      entity_type,
      entity_id,
      payload_json,
      is_read,
      created_at
    )
    VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?)
  `).run(
    userId,
    String(payload?.typeKey || "info").trim() || "info",
    String(payload?.title || "").trim() || "Notificacion",
    String(payload?.message || "").trim() || "",
    payload?.entityType ? String(payload.entityType).trim() : null,
    payload?.entityId != null ? Number(payload.entityId) : null,
    payload?.payload ? JSON.stringify(payload.payload) : null,
    nowSql(),
  );
}

function createNotifications(userIds, payload) {
  uniqueValues(userIds.map((userId) => Number(userId)).filter((userId) => Number.isInteger(userId) && userId > 0))
    .forEach((userId) => createNotification(userId, payload));
}

function listActiveSuperuserIds() {
  return db.prepare("SELECT id FROM auth_user WHERE is_superuser = 1 AND is_active = 1").all().map((row) => Number(row.id));
}

function createOrderRequest(payload) {
  bootstrapDatabase();

  const session = requireModuleAccess("orders");
  const locationValue = requireLocationAccess(payload?.locationValue);
  const locationDefinition = getLocationDefinition(locationValue);
  const note = String(payload?.note || "").trim() || null;
  const rawLines = Array.isArray(payload?.lines) ? payload.lines : [];
  const normalizedLines = rawLines
    .map((rawLine, index) => {
      const code = cleanProductCode(rawLine?.code);
      const inventoryRow = code
        ? db.prepare("SELECT * FROM location_inventory WHERE location_value = ? AND code = ? LIMIT 1").get(locationValue, code)
        : null;
      const product = String(rawLine?.product || inventoryRow?.product || "").trim();
      const pcs = toSafeInteger(rawLine?.pcs ?? inventoryRow?.pcs);
      const requestedPacks = toSafeInteger(rawLine?.requestedPacks);
      const requestedUnits = Math.max(0, toSafeNumber(rawLine?.requestedUnits));
      const totalRequestedUnits = Math.max(0, requestedPacks * pcs + requestedUnits);
      const currentStock = toSafeNumber(rawLine?.currentStock ?? inventoryRow?.stock);
      const customThreshold = code
        ? db.prepare(`
          SELECT low_stock_units, medium_stock_units
          FROM location_inventory_threshold
          WHERE location_value = ? AND code = ?
          LIMIT 1
        `).get(locationValue, code)
        : null;
      const thresholdStatus = resolveStockStatusKey(currentStock, resolveStockThresholds(
        pcs,
        customThreshold?.low_stock_units,
        customThreshold?.medium_stock_units,
        inventoryRow?.min_stock,
        inventoryRow?.max_stock,
      ));

      if (!code || !product || totalRequestedUnits <= 0) {
        return null;
      }

      return {
        position: index + 1,
        code,
        product,
        pcs,
        currentStock,
        requestedPacks,
        requestedUnits,
        totalRequestedUnits,
        thresholdStatus,
      };
    })
    .filter(Boolean);

  if (!normalizedLines.length) {
    throw new Error("Agrega al menos una linea valida antes de enviar el pedido.");
  }

  const timestamp = nowSql();
  const creatorName = session.displayName || session.username;
  const totalRequestedUnits = normalizedLines.reduce((acc, line) => acc + line.totalRequestedUnits, 0);
  const transaction = db.transaction(() => {
    const orderResult = db.prepare(`
      INSERT INTO order_request (
        location_value,
        created_by_user_id,
        created_by_name,
        note,
        status_key,
        line_count,
        total_requested_units,
        created_at,
        updated_at
      )
      VALUES (?, ?, ?, ?, 'pending', ?, ?, ?, ?)
    `).run(
      locationValue,
      session.id,
      creatorName,
      note,
      normalizedLines.length,
      totalRequestedUnits,
      timestamp,
      timestamp,
    );
    const orderId = Number(orderResult.lastInsertRowid);
    const insertLine = db.prepare(`
      INSERT INTO order_request_line (
        order_id,
        position,
        code,
        product,
        pcs,
        current_stock,
        requested_packs,
        requested_units,
        total_requested_units,
        threshold_status,
        created_at
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    normalizedLines.forEach((line) => {
      insertLine.run(
        orderId,
        line.position,
        line.code,
        line.product,
        line.pcs,
        line.currentStock,
        line.requestedPacks,
        line.requestedUnits,
        line.totalRequestedUnits,
        line.thresholdStatus,
        timestamp,
      );
    });

    createNotification(session.id, {
      typeKey: "order-sent",
      title: "Pedido enviado",
      message: `Tu pedido para ${locationDefinition?.label || locationValue} fue enviado correctamente.`,
      entityType: "order",
      entityId: orderId,
      payload: { locationValue },
    });

    createNotifications(
      listActiveSuperuserIds().filter((userId) => userId !== session.id),
      {
        typeKey: "order-received",
        title: "Nuevo pedido recibido",
        message: `${creatorName} envio un pedido para ${locationDefinition?.label || locationValue}.`,
        entityType: "order",
        entityId: orderId,
        payload: { locationValue, createdByUserId: session.id },
      },
    );

    return orderId;
  });

  return getOrderRequest({ orderId: transaction() });
}

function listOrders(payload) {
  bootstrapDatabase();

  const session = requireModuleAccess("orders");
  const selectedLocation = payload?.locationValue ? requireLocationAccess(payload.locationValue) : null;
  const accessibleLocations = session.isSuperuser
    ? (selectedLocation ? [selectedLocation] : getAllLocationValues())
    : (selectedLocation ? [selectedLocation] : session.locationAccess);

  if (!accessibleLocations.length) {
    return {
      availableLocations: session.locationAccess,
      selectedLocation: selectedLocation || null,
      items: [],
    };
  }

  const { clause, params } = buildInClause(accessibleLocations);
  const rows = db.prepare(`
    SELECT
      order_request.*,
      auth_user.username,
      auth_user.first_name,
      auth_user.last_name
    FROM order_request
    LEFT JOIN auth_user ON auth_user.id = order_request.created_by_user_id
    WHERE order_request.location_value IN (${clause})
    ORDER BY
      CASE order_request.status_key
        WHEN 'pending' THEN 0
        WHEN 'reviewed' THEN 1
        WHEN 'completed' THEN 2
        ELSE 3
      END ASC,
      order_request.created_at DESC,
      order_request.id DESC
  `).all(...params);

  return {
    availableLocations: session.isSuperuser ? getAllLocationValues() : session.locationAccess,
    selectedLocation: selectedLocation || null,
    items: rows.map((row) => mapOrderRecord(row)),
  };
}

function getOrderRequest(payload) {
  bootstrapDatabase();

  requireModuleAccess("orders");
  const orderId = Number(payload?.orderId);

  if (!Number.isInteger(orderId) || orderId <= 0) {
    throw new Error("No encontre ese pedido.");
  }

  const row = db.prepare(`
    SELECT
      order_request.*,
      auth_user.username,
      auth_user.first_name,
      auth_user.last_name
    FROM order_request
    LEFT JOIN auth_user ON auth_user.id = order_request.created_by_user_id
    WHERE order_request.id = ?
    LIMIT 1
  `).get(orderId);

  if (!row) {
    throw new Error("No encontre ese pedido.");
  }

  requireLocationAccess(row.location_value);

  const lines = db.prepare(`
    SELECT
      id,
      position,
      code,
      product,
      pcs,
      current_stock,
      requested_packs,
      requested_units,
      total_requested_units,
      threshold_status
    FROM order_request_line
    WHERE order_id = ?
    ORDER BY position ASC
  `).all(orderId).map(mapOrderLine);

  return mapOrderRecord(row, lines);
}

function updateOrderStatus(payload) {
  bootstrapDatabase();

  const session = requireSuperuserSession();
  const orderId = Number(payload?.orderId);
  const statusKey = String(payload?.statusKey || "").trim().toLowerCase();

  if (!Number.isInteger(orderId) || orderId <= 0) {
    throw new Error("No encontre ese pedido.");
  }

  if (!ORDER_STATUS_LABELS[statusKey]) {
    throw new Error("No reconoci ese estado de pedido.");
  }

  const order = db.prepare("SELECT * FROM order_request WHERE id = ? LIMIT 1").get(orderId);

  if (!order) {
    throw new Error("No encontre ese pedido.");
  }

  if (order.status_key === statusKey) {
    return getOrderRequest({ orderId });
  }

  db.prepare(`
    UPDATE order_request
    SET status_key = ?, updated_at = ?
    WHERE id = ?
  `).run(statusKey, nowSql(), orderId);

  createNotification(order.created_by_user_id, {
    typeKey: "order-status",
    title: "Estado del pedido actualizado",
    message: `${session.displayName} dejo tu pedido ${ORDER_STATUS_LABELS[statusKey].toLowerCase()}.`,
    entityType: "order",
    entityId: orderId,
    payload: { statusKey },
  });

  return getOrderRequest({ orderId });
}

function mapNotification(row) {
  let payload = null;

  if (row?.payload_json) {
    try {
      payload = JSON.parse(row.payload_json);
    } catch (error) {
      payload = null;
    }
  }

  return {
    id: Number(row.id || 0),
    typeKey: String(row.type_key || "info"),
    title: String(row.title || "Notificacion"),
    message: String(row.message || ""),
    entityType: row.entity_type || null,
    entityId: row.entity_id == null ? null : Number(row.entity_id),
    isRead: Boolean(row.is_read),
    createdAt: row.created_at || null,
    payload,
  };
}

function listNotifications() {
  bootstrapDatabase();

  const session = requireSession();
  const items = db.prepare(`
    SELECT
      id,
      type_key,
      title,
      message,
      entity_type,
      entity_id,
      payload_json,
      is_read,
      created_at
    FROM app_notification
    WHERE user_id = ?
    ORDER BY is_read ASC, created_at DESC, id DESC
    LIMIT ?
  `).all(session.id, NOTIFICATION_LIMIT).map(mapNotification);
  const unreadCount = Number(
    db.prepare("SELECT COUNT(*) AS total FROM app_notification WHERE user_id = ? AND is_read = 0")
      .get(session.id)?.total || 0,
  );

  return {
    unreadCount,
    items,
  };
}

function markNotificationRead(payload) {
  bootstrapDatabase();

  const session = requireSession();
  const notificationId = Number(payload?.notificationId);

  if (!Number.isInteger(notificationId) || notificationId <= 0) {
    throw new Error("No encontre esa notificacion.");
  }

  db.prepare(`
    UPDATE app_notification
    SET is_read = 1
    WHERE id = ? AND user_id = ?
  `).run(notificationId, session.id);

  return listNotifications();
}

function markAllNotificationsRead() {
  bootstrapDatabase();

  const session = requireSession();
  db.prepare("UPDATE app_notification SET is_read = 1 WHERE user_id = ?").run(session.id);
  return listNotifications();
}

function getAppInfo() {
  bootstrapDatabase();

  return {
    version: require("../package.json").version,
    databasePath: resolveDatabasePath(),
  };
}

// Carga de inventario desde el agente de eleventa (sin usuario). Devuelve productos que pasaron a stock bajo.
function ingestAgentInventory(payload) {
  bootstrapDatabase();
  const owner = db.prepare("SELECT id FROM auth_user WHERE is_superuser = 1 AND is_active = 1 ORDER BY id LIMIT 1").get();

  if (!owner) {
    throw new Error("No hay un superusuario activo para registrar la carga.");
  }

  return sessionStore.run({ session: null }, () => {
    refreshCurrentSession(owner.id);
    const locationValue = requireLocationAccess(payload?.locationValue);
    let before = null;

    try {
      before = getInventoryOverview({ locationValue });
    } catch (_) {}

    const previous = new Map((before?.items || []).map((item) => [item.code, item.stockStatus]));
    const after = saveInventoryUpload({ ...payload, locationValue, fileName: payload?.fileName || "eleventa (agente)" });
    const newlyLow = previous.size
      ? after.items.filter((item) => item.stockStatus === "low" && previous.has(item.code) && previous.get(item.code) !== "low")
      : [];
    const userIds = new Set(listActiveSuperuserIds());

    db.prepare(`
      SELECT user_location_access.user_id AS id FROM user_location_access
      JOIN auth_user ON auth_user.id = user_location_access.user_id
      WHERE user_location_access.location_value = ? AND auth_user.is_active = 1
    `).all(locationValue).forEach((row) => userIds.add(Number(row.id)));

    let notified = [];

    if (newlyLow.length) {
      const names = newlyLow.slice(0, 3).map((item) => item.product).join(", ");
      const message = `${newlyLow.length} producto(s) quedaron con stock bajo en ${after.locationLabel}: ${names}${newlyLow.length > 3 ? "..." : ""}`;
      notified = [...userIds];
      createNotifications(notified, {
        typeKey: "stock-low",
        title: "Quiebre de stock",
        message,
        payload: { locationValue, codes: newlyLow.map((item) => item.code).slice(0, 50) },
      });
      return { summary: after.summary, totalItems: after.totalItems, newlyLow: newlyLow.length, notified, pushText: { title: "Quiebre de stock", body: message } };
    }

    return { summary: after.summary, totalItems: after.totalItems, newlyLow: 0, notified, pushText: null };
  });
}

function shiftDay(day, delta) {
  const date = new Date(`${day}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + delta);
  return date.toISOString().slice(0, 10);
}

// Estadisticas del dashboard inicial: tendencias, comparacion con el periodo anterior y rankings.
function getStats(payload) {
  bootstrapDatabase();
  const session = requireSession();
  const allowed = session.isSuperuser ? getAllLocationValues() : session.locationAccess;
  const wanted = Array.isArray(payload?.locations) ? payload.locations.map(normalizeLocationValue).filter(Boolean) : [];
  const locations = wanted.length ? wanted.filter((value) => allowed.includes(value)) : allowed;
  const today = nowSql().slice(0, 10);
  const valid = (value) => /^\d{4}-\d{2}-\d{2}$/.test(String(value || ""));
  const to = valid(payload?.to) ? payload.to : today;
  const from = valid(payload?.from) ? payload.from : shiftDay(to, -29);
  const empty = {
    from, to, locations, days: [], stock: [], orders: [], moves: [], totals: { orders: 0, ordersUnits: 0, moves: 0, movesUnits: 0 },
    prev: { orders: 0, ordersUnits: 0, moves: 0, movesUnits: 0 }, topMoved: [], topRequested: [], ordersByLocation: [], movesByDestination: [], ordersByStatus: {},
  };

  if (!locations.length || from > to) {
    return empty;
  }

  const days = [];
  for (let day = from; day <= to && days.length < 400; day = shiftDay(day, 1)) {
    days.push(day);
  }

  const { clause, params } = buildInClause(locations);
  const span = days.length;
  const prevTo = shiftDay(from, -1);
  const prevFrom = shiftDay(prevTo, -(span - 1));

  const snapshots = db.prepare(`SELECT location_value, day, total, low, medium, high FROM stock_snapshot WHERE location_value IN (${clause}) AND day <= ? ORDER BY day ASC`).all(...params, to);
  const lastByLocation = new Map();
  let cursor = 0;
  const stock = [];

  days.forEach((day) => {
    while (cursor < snapshots.length && snapshots[cursor].day <= day) {
      lastByLocation.set(snapshots[cursor].location_value, snapshots[cursor]);
      cursor += 1;
    }

    if (lastByLocation.size) {
      const acc = { date: day, total: 0, low: 0, medium: 0, high: 0 };
      lastByLocation.forEach((row) => { acc.total += row.total; acc.low += row.low; acc.medium += row.medium; acc.high += row.high; });
      stock.push(acc);
    }
  });

  const orderRows = db.prepare(`
    SELECT substr(created_at, 1, 10) AS day, status_key, COUNT(*) AS c, COALESCE(SUM(total_requested_units), 0) AS u
    FROM order_request WHERE location_value IN (${clause}) AND substr(created_at, 1, 10) BETWEEN ? AND ? GROUP BY day, status_key
  `).all(...params, from, to);
  const orderMap = new Map();
  const ordersByStatus = {};
  orderRows.forEach((row) => {
    const entry = orderMap.get(row.day) || { date: row.day, count: 0, units: 0 };
    entry.count += row.c; entry.units += row.u; orderMap.set(row.day, entry);
    ordersByStatus[row.status_key] = (ordersByStatus[row.status_key] || 0) + row.c;
  });

  const moveRows = db.prepare(`
    SELECT movement_date AS day, COUNT(*) AS c, COALESCE(SUM(total_units), 0) AS u
    FROM movement_export WHERE destination_value IN (${clause}) AND movement_date BETWEEN ? AND ? GROUP BY movement_date
  `).all(...params, from, to);
  const moveMap = new Map(moveRows.map((row) => [row.day, { date: row.day, count: row.c, units: row.u }]));

  const sumOrders = (a, b) => db.prepare(`SELECT COUNT(*) AS c, COALESCE(SUM(total_requested_units), 0) AS u FROM order_request WHERE location_value IN (${clause}) AND substr(created_at, 1, 10) BETWEEN ? AND ?`).get(...params, a, b);
  const sumMoves = (a, b) => db.prepare(`SELECT COUNT(*) AS c, COALESCE(SUM(total_units), 0) AS u FROM movement_export WHERE destination_value IN (${clause}) AND movement_date BETWEEN ? AND ?`).get(...params, a, b);
  const o = sumOrders(from, to), m = sumMoves(from, to), po = sumOrders(prevFrom, prevTo), pm = sumMoves(prevFrom, prevTo);

  const topMoved = db.prepare(`
    SELECT l.code AS code, MAX(l.product) AS product, SUM(l.total) AS units
    FROM movement_export_line l JOIN movement_export_sheet s ON s.id = l.sheet_id JOIN movement_export e ON e.id = s.export_id
    WHERE e.destination_value IN (${clause}) AND e.movement_date BETWEEN ? AND ? GROUP BY l.code ORDER BY units DESC LIMIT 6
  `).all(...params, from, to);
  const topRequested = db.prepare(`
    SELECT l.code AS code, MAX(l.product) AS product, SUM(l.total_requested_units) AS units
    FROM order_request_line l JOIN order_request r ON r.id = l.order_id
    WHERE r.location_value IN (${clause}) AND substr(r.created_at, 1, 10) BETWEEN ? AND ? GROUP BY l.code ORDER BY units DESC LIMIT 6
  `).all(...params, from, to);
  const ordersByLocation = db.prepare(`SELECT location_value AS value, COUNT(*) AS count FROM order_request WHERE location_value IN (${clause}) AND substr(created_at, 1, 10) BETWEEN ? AND ? GROUP BY location_value ORDER BY count DESC`).all(...params, from, to);
  const movesByDestination = db.prepare(`SELECT destination_value AS value, COALESCE(SUM(total_units), 0) AS units, COUNT(*) AS count FROM movement_export WHERE destination_value IN (${clause}) AND movement_date BETWEEN ? AND ? GROUP BY destination_value ORDER BY units DESC`).all(...params, from, to);

  return {
    from, to, locations, days, stock,
    orders: days.map((day) => orderMap.get(day) || { date: day, count: 0, units: 0 }),
    moves: days.map((day) => moveMap.get(day) || { date: day, count: 0, units: 0 }),
    totals: { orders: o.c, ordersUnits: o.u, moves: m.c, movesUnits: m.u },
    prev: { orders: po.c, ordersUnits: po.u, moves: pm.c, movesUnits: pm.u },
    topMoved, topRequested, ordersByLocation, movesByDestination, ordersByStatus,
  };
}

function getRawDb() {
  bootstrapDatabase();
  return db;
}

function runWithSession(userId, fn) {
  return sessionStore.run({ session: null }, () => {
    bootstrapDatabase();
    if (userId) refreshCurrentSession(userId);
    return fn(S.session);
  });
}

module.exports = {
  getStats,
  ingestAgentInventory,
  getRawDb,
  runWithSession,
  bootstrapDatabase,
  getAppInfo,
  getAppCatalog,
  getCurrentSession,
  login,
  logout,
  getDashboardState,
  saveDashboardState,
  clearDashboardState,
  saveMovementExport,
  listMovementHistoryMonth,
  getMovementHistoryExport,
  getHistoryRecord,
  listUsers,
  createUser,
  updateUser,
  resetUserPassword,
  saveInventoryUpload,
  getInventoryOverview,
  updateInventoryThreshold,
  createOrderRequest,
  listOrders,
  getOrderRequest,
  updateOrderStatus,
  listNotifications,
  markNotificationRead,
  markAllNotificationsRead,
};
