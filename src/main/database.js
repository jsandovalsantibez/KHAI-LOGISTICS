const crypto = require("crypto");
const fs = require("fs");
const path = require("path");

const { app } = require("electron");
const Database = require("better-sqlite3");

const DASHBOARD_STATE_KEY = "dashboard-state";
const DJANGO_PBKDF2_PREFIX = "pbkdf2_sha256";
const DJANGO_DEFAULT_ITERATIONS = 1200000;
const SALT_ALPHABET = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";

let db;
let currentSession = null;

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
  return path.join(app.getPath("userData"), "khai-logistic.sqlite3");
}

function resolveSeedDatabasePath() {
  const candidates = [
    path.join(process.resourcesPath, "seed", "ragnar.sqlite3"),
    path.join(app.getAppPath(), "resources", "seed", "ragnar.sqlite3"),
    path.join(app.getAppPath(), "resources", "seed", "db.sqlite3"),
    path.resolve(app.getAppPath(), "resources", "seed", "ragnar.sqlite3"),
  ];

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

    CREATE INDEX IF NOT EXISTS movement_export_movement_date_idx
      ON movement_export (movement_date DESC, created_at DESC);

    CREATE INDEX IF NOT EXISTS movement_export_user_idx
      ON movement_export (user_id, created_at DESC);

    CREATE INDEX IF NOT EXISTS movement_export_sheet_export_idx
      ON movement_export_sheet (export_id, position ASC);

    CREATE INDEX IF NOT EXISTS movement_export_line_sheet_idx
      ON movement_export_line (sheet_id, position ASC);
  `);
}

function nowSql() {
  return new Date().toISOString().replace("T", " ").replace("Z", "000");
}

function currentMonthKey() {
  return new Date().toISOString().slice(0, 7);
}

function normalizeMonthKey(value) {
  const month = String(value || "").trim();
  return /^\d{4}-\d{2}$/.test(month) ? month : currentMonthKey();
}

function toSafeInteger(value) {
  const numeric = Number(value);

  if (!Number.isFinite(numeric)) {
    return 0;
  }

  return Math.max(0, Math.round(numeric));
}

function buildHistoryUserLabel(row) {
  const firstName = String(row?.first_name || "").trim();
  const lastName = String(row?.last_name || "").trim();
  const fullName = `${firstName} ${lastName}`.trim();

  return fullName || String(row?.username || "").trim() || "Sistema";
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
    sheets,
  };
}

function sanitizeUser(row) {
  if (!row) {
    return null;
  }

  return {
    id: Number(row.id),
    username: String(row.username),
    firstName: String(row.first_name || ""),
    lastName: String(row.last_name || ""),
    email: String(row.email || ""),
    isStaff: Boolean(row.is_staff),
    isSuperuser: Boolean(row.is_superuser),
    isActive: Boolean(row.is_active),
    lastLogin: row.last_login || null,
    dateJoined: row.date_joined || null,
  };
}

function getCurrentSession() {
  return currentSession;
}

function requireSession() {
  if (!currentSession) {
    throw new Error("Debes iniciar sesion para continuar.");
  }

  return currentSession;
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
  currentSession = sanitizeUser({ ...user, last_login: lastLogin });

  return currentSession;
}

function logout() {
  currentSession = null;
  return { success: true };
}

function getDashboardState() {
  const session = requireSession();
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
  const session = requireSession();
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
  const session = requireSession();
  db.prepare("DELETE FROM app_state WHERE user_id = ? AND state_key = ?").run(session.id, DASHBOARD_STATE_KEY);
  return { cleared: true };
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
  requireSession();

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

  return {
    month,
    totalExports: Number(rangeRow?.total_exports || 0),
    minMonth: rangeRow?.min_date ? String(rangeRow.min_date).slice(0, 7) : null,
    maxMonth: rangeRow?.max_date ? String(rangeRow.max_date).slice(0, 7) : null,
    items: exportRows.map((row) => {
      const sheets = sheetStmt.all(row.id).map((sheet) => mapHistorySheet(
        sheet,
        { previewRows: previewStmt.all(sheet.id).map(mapHistoryLine) },
      ));

      return mapHistoryExport(row, sheets);
    }),
  };
}

function getMovementHistoryExport(payload) {
  bootstrapDatabase();
  requireSession();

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

function listUsers() {
  requireStaffSession();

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
  }

  const existing = db.prepare("SELECT id FROM auth_user WHERE username = ? LIMIT 1").get(username);

  if (existing) {
    throw new Error("Ya existe un usuario con ese nombre.");
  }

  const passwordHash = makeDjangoPassword(password);
  const dateJoined = nowSql();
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

  return sanitizeUser(
    db.prepare(`
      SELECT id, username, first_name, last_name, email, is_staff, is_superuser, is_active, last_login, date_joined
      FROM auth_user
      WHERE id = ?
    `).get(result.lastInsertRowid),
  );
}

function updateUser(payload) {
  const session = requireStaffSession();
  const userId = Number(payload?.userId);
  const target = db.prepare("SELECT * FROM auth_user WHERE id = ? LIMIT 1").get(userId);

  if (!target) {
    throw new Error("No encontre ese usuario.");
  }

  const firstName = String(payload?.firstName ?? target.first_name).trim();
  const lastName = String(payload?.lastName ?? target.last_name).trim();
  const email = String(payload?.email ?? target.email).trim();
  let isStaff = Boolean(payload?.isStaff ?? target.is_staff);
  let isSuperuser = Boolean(payload?.isSuperuser ?? target.is_superuser);
  let isActive = Boolean(payload?.isActive ?? target.is_active);

  if (!session.isSuperuser) {
    isStaff = Boolean(target.is_staff);
    isSuperuser = Boolean(target.is_superuser);
    isActive = Boolean(target.is_active);
  }

  if (session.id === userId && session.isSuperuser && !isSuperuser) {
    throw new Error("No puedes quitarte a ti mismo el rol de superusuario.");
  }

  if (session.id === userId && session.isStaff && !isStaff) {
    throw new Error("No puedes quitarte a ti mismo el acceso administrativo.");
  }

  if (isSuperuser) {
    isStaff = true;
  }

  if (!isActive && session.id === userId) {
    throw new Error("No puedes desactivar tu propio usuario.");
  }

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

  if (currentSession && currentSession.id === userId) {
    currentSession = sanitizeUser(
      db.prepare(`
        SELECT id, username, first_name, last_name, email, is_staff, is_superuser, is_active, last_login, date_joined
        FROM auth_user
        WHERE id = ?
      `).get(userId),
    );
  }

  return sanitizeUser(
    db.prepare(`
      SELECT id, username, first_name, last_name, email, is_staff, is_superuser, is_active, last_login, date_joined
      FROM auth_user
      WHERE id = ?
    `).get(userId),
  );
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

function getAppInfo() {
  bootstrapDatabase();

  return {
    version: app.getVersion(),
    databasePath: resolveDatabasePath(),
  };
}

module.exports = {
  bootstrapDatabase,
  getAppInfo,
  getCurrentSession,
  login,
  logout,
  getDashboardState,
  saveDashboardState,
  clearDashboardState,
  saveMovementExport,
  listMovementHistoryMonth,
  getMovementHistoryExport,
  listUsers,
  createUser,
  updateUser,
  resetUserPassword,
};
