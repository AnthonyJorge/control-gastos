const sql = require('mssql');

const config = {
  server: process.env.DB_SERVER || 'localhost',
  port: Number(process.env.DB_PORT || 1433),
  database: process.env.DB_NAME || 'GestionCostos',
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  options: {
    encrypt: process.env.DB_ENCRYPT !== 'false',
    trustServerCertificate: process.env.DB_TRUST_CERT === 'true',
  },
  pool: { max: 10, min: 0, idleTimeoutMillis: 30000 },
};

let poolPromise;

function getPool() {
  if (!poolPromise) {
    poolPromise = new sql.ConnectionPool(config).connect().catch((err) => {
      poolPromise = undefined; // permite reintentar en la próxima petición
      throw err;
    });
  }
  return poolPromise;
}

/**
 * Ejecuta una consulta parametrizada.
 * @param {string} text  SQL con parámetros @nombre
 * @param {Record<string, [any, any]>} params  { nombre: [sql.Tipo, valor] }
 */
async function query(text, params = {}) {
  const pool = await getPool();
  const req = pool.request();
  for (const [name, [type, value]] of Object.entries(params)) {
    req.input(name, type, value);
  }
  return req.query(text);
}

module.exports = { sql, query, getPool };
