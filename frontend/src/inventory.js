// Lee el Excel de inventario de eleventa (REPORTE DE INVENTARIO). Misma logica que el front de escritorio.
const HEADERS = {
  code: ["codigo", "cod", "codigo producto", "codigo articulo", "r"],
  product: ["producto", "descripcion", "descripcion producto", "nombre", "articulo"],
  cost: ["precio costo", "costo", "precio de costo", "preciocosto", "p costo"],
  sale: ["precio venta", "venta", "precio de venta", "precioventa", "p venta"],
  stock: ["existencia", "existencias", "stock", "inventario", "inv actual"],
  min: ["inv minimo", "inventario minimo", "minimo", "stock minimo"],
  max: ["inv maximo", "inventario maximo", "maximo", "stock maximo"],
};

const norm = (v) => String(v ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-zA-Z0-9]+/g, " ").trim().toLowerCase();
const cell = (row, cands) => { for (const [k, v] of Object.entries(row)) if (cands.includes(norm(k))) return v; return ""; };
const num = (v) => {
  const n = Number(String(v ?? "").trim().replace(/\./g, "").replace(",", ".").replace(/[^\d.-]/g, ""));
  return Number.isFinite(n) ? n : 0;
};
const packOf = (product) => {
  const m = String(product ?? "").match(/\/\s*(\d+(?:[.,]\d+)?)\s*(?=\/|$)/);
  return m ? parseInt(m[1].replace(/[^\d]/g, ""), 10) || 0 : 0;
};
const cleanCode = (v) => String(v ?? "").trim().toUpperCase().replace(/\.0+$/, "").replace(/\s+/g, "").replace(/^LR/, "");

export async function readInventoryFile(file) {
  const XLSX = await import("xlsx");
  const wb = XLSX.read(await file.arrayBuffer(), { type: "array" });
  const rows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { defval: "", raw: false });
  const items = rows.map((row) => {
    const code = cleanCode(cell(row, HEADERS.code));
    const product = String(cell(row, HEADERS.product)).trim();
    if (!code || !product) return null;
    return {
      code, product, pcs: packOf(product),
      stock: num(cell(row, HEADERS.stock)), cost: num(cell(row, HEADERS.cost)), sale: num(cell(row, HEADERS.sale)),
      minStock: num(cell(row, HEADERS.min)), maxStock: num(cell(row, HEADERS.max)),
    };
  }).filter(Boolean);
  if (!items.length) throw new Error("No encontré columnas válidas de código y producto en el archivo.");
  return items;
}
