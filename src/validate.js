class ValidationError extends Error {
  constructor(msg) {
    super(msg);
    this.status = 400;
  }
}

function int(value, field, { min = -Infinity, max = Infinity, optional = false } = {}) {
  if (optional && (value === undefined || value === null || value === '')) return null;
  const n = Number(value);
  if (!Number.isInteger(n) || n < min || n > max) throw new ValidationError(`"${field}" inválido`);
  return n;
}

function money(value, field, { allowZero = false, allowNegative = false } = {}) {
  const n = Number(value);
  if (!Number.isFinite(n)) throw new ValidationError(`"${field}" debe ser numérico`);
  if (!allowNegative && n < 0) throw new ValidationError(`"${field}" no puede ser negativo`);
  if (!allowZero && n === 0) throw new ValidationError(`"${field}" debe ser distinto de 0`);
  if (Math.abs(n) > 9999999999.99) throw new ValidationError(`"${field}" fuera de rango`);
  return Math.round(n * 100) / 100;
}

function text(value, field, { max = 100, optional = false } = {}) {
  if (value === undefined || value === null || String(value).trim() === '') {
    if (optional) return null;
    throw new ValidationError(`"${field}" es obligatorio`);
  }
  const s = String(value).trim();
  if (s.length > max) throw new ValidationError(`"${field}" supera ${max} caracteres`);
  return s;
}

function date(value, field, { optional = false } = {}) {
  if (optional && (value === undefined || value === null || value === '')) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value)) || Number.isNaN(Date.parse(value))) {
    throw new ValidationError(`"${field}" debe tener formato AAAA-MM-DD`);
  }
  return String(value);
}

function color(value) {
  if (value === undefined || value === null || value === '') return null;
  if (!/^#[0-9a-fA-F]{6}$/.test(value)) throw new ValidationError('"color" debe ser #RRGGBB');
  return value.toUpperCase();
}

function periodo(q) {
  const now = new Date();
  return {
    anio: int(q.anio ?? now.getFullYear(), 'anio', { min: 2000, max: 2100 }),
    mes: int(q.mes ?? now.getMonth() + 1, 'mes', { min: 1, max: 12 }),
  };
}

module.exports = { ValidationError, int, money, text, date, color, periodo };
