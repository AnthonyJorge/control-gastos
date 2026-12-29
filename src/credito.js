const express = require('express');
const { sql, query } = require('./db');
const v = require('./validate');
const { estimar } = require('./score');

const router = express.Router();
const TIPOS = ['tarjeta', 'personal', 'vehicular', 'hipotecario', 'otro'];

const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch((err) => {
  // 208 = tabla inexistente: falta ejecutar el script nuevo
  if (err.number === 208) {
    return res.status(503).json({ error: 'Falta ejecutar sql/04_score_crediticio.sql en tu base de datos.' });
  }
  return next(err);
});

const hoyISO = () => {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
};

function noFutura(fecha, campo) {
  if (fecha && fecha > hoyISO()) throw new v.ValidationError(`"${campo}" no puede ser futura`);
  return fecha;
}

/* ---------------- Perfil + deudas + estimación ---------------- */
router.get('/credito', wrap(async (req, res) => {
  const { anio, mes } = v.periodo(req.query);
  const [per, deu, sal] = await Promise.all([
    query(`SELECT CONVERT(char(10), PrimerCredito, 23) AS primerCredito, PeorAtraso AS peorAtraso,
                  Solicitudes6m AS solicitudes6m, ScoreReal AS scoreReal,
                  ScoreRealCentral AS scoreRealCentral,
                  CONVERT(char(10), ScoreRealFecha, 23) AS scoreRealFecha
           FROM dbo.PerfilCrediticio WHERE Id = 1`),
    query(`SELECT Id AS id, Nombre AS nombre, Tipo AS tipo, Saldo AS saldo,
                  LineaCredito AS linea, PagoMensual AS pagoMensual
           FROM dbo.Deudas ORDER BY Id`),
    // Salario del mes elegido o, si falta, el último registrado antes de ese mes
    query(`SELECT TOP 1 Anio AS anio, Mes AS mes, Monto AS monto
           FROM dbo.Salarios
           WHERE Monto > 0 AND (Anio < @anio OR (Anio = @anio AND Mes <= @mes))
           ORDER BY Anio DESC, Mes DESC`,
      { anio: [sql.SmallInt, anio], mes: [sql.TinyInt, mes] }),
  ]);
  const fila = per.recordset[0] ?? null;
  const salario = sal.recordset[0] ?? null;
  // La fila puede existir solo por el score real: sin atraso ni fecha, el perfil sigue pendiente
  const perfil = fila && (fila.peorAtraso !== null || fila.primerCredito) ? fila : null;
  res.json({
    perfil: fila, deudas: deu.recordset, salarioReferencia: salario,
    estimacion: estimar({ perfil, deudas: deu.recordset, salario: salario?.monto ?? null }),
  });
}));

const MERGE_PERFIL = (set, cols, vals) => `
  MERGE dbo.PerfilCrediticio WITH (HOLDLOCK) AS t
  USING (SELECT 1 AS Id) AS s ON t.Id = s.Id
  WHEN MATCHED THEN UPDATE SET ${set}
  WHEN NOT MATCHED THEN INSERT (Id, ${cols}) VALUES (1, ${vals});`;

router.put('/credito/perfil', wrap(async (req, res) => {
  const mes = v.text(req.body.primerCredito, 'primerCredito', { max: 7, optional: true });
  const primerCredito = mes ? noFutura(v.date(`${mes}-01`, 'primerCredito'), 'primerCredito') : null;
  if (primerCredito && primerCredito < '1950-01-01') throw new v.ValidationError('"primerCredito" inválido');
  const peorAtraso = v.int(v.text(req.body.peorAtraso, 'peorAtraso'), 'peorAtraso', { min: 0, max: 5 });
  const solicitudes = v.int(req.body.solicitudes6m || 0, 'solicitudes6m', { min: 0, max: 50 });
  await query(MERGE_PERFIL(
    'PrimerCredito = @primer, PeorAtraso = @atraso, Solicitudes6m = @solicitudes',
    'PrimerCredito, PeorAtraso, Solicitudes6m', '@primer, @atraso, @solicitudes'), {
    primer: [sql.Date, primerCredito], atraso: [sql.TinyInt, peorAtraso], solicitudes: [sql.TinyInt, solicitudes],
  });
  res.json({ ok: true });
}));

/* Score real, copiado a mano del reporte de la central (vacío = borrar) */
router.put('/credito/score-real', wrap(async (req, res) => {
  const score = v.int(req.body.score, 'score', { min: 0, max: 999, optional: true });
  const central = score === null ? null : v.text(req.body.central, 'central', { max: 40 });
  const fecha = score === null ? null : noFutura(v.date(req.body.fecha, 'fecha'), 'fecha');
  await query(MERGE_PERFIL(
    'ScoreReal = @score, ScoreRealCentral = @central, ScoreRealFecha = @fecha',
    'ScoreReal, ScoreRealCentral, ScoreRealFecha', '@score, @central, @fecha'), {
    score: [sql.SmallInt, score], central: [sql.NVarChar(40), central], fecha: [sql.Date, fecha],
  });
  res.json({ ok: true });
}));

/* ---------------- Deudas ---------------- */
function leerDeuda(b) {
  const nombre = v.text(b.nombre, 'nombre', { max: 80 });
  // Red de seguridad: no guardar números de tarjeta o cuenta
  if (/\d{8,}/.test(nombre.replace(/[\s.-]/g, ''))) {
    throw new v.ValidationError('No escribas números de tarjeta o cuenta: usa un nombre de referencia');
  }
  const tipo = String(b.tipo ?? '');
  if (!TIPOS.includes(tipo)) throw new v.ValidationError('"tipo" inválido');
  const linea = tipo === 'tarjeta' ? v.money(b.linea, 'línea de crédito') : null;
  return {
    nombre: [sql.NVarChar(80), nombre], tipo: [sql.VarChar(12), tipo],
    saldo: [sql.Decimal(12, 2), v.money(b.saldo, 'saldo', { allowZero: true })],
    linea: [sql.Decimal(12, 2), linea],
    pago: [sql.Decimal(12, 2), v.money(b.pagoMensual, 'pago mensual', { allowZero: true })],
  };
}

router.post('/deudas', wrap(async (req, res) => {
  const { recordset } = await query(
    `INSERT INTO dbo.Deudas (Nombre, Tipo, Saldo, LineaCredito, PagoMensual)
     OUTPUT INSERTED.Id VALUES (@nombre, @tipo, @saldo, @linea, @pago)`, leerDeuda(req.body));
  res.status(201).json({ id: recordset[0].Id });
}));

router.put('/deudas/:id', wrap(async (req, res) => {
  const id = v.int(req.params.id, 'id', { min: 1 });
  const { rowsAffected } = await query(
    `UPDATE dbo.Deudas SET Nombre = @nombre, Tipo = @tipo, Saldo = @saldo,
            LineaCredito = @linea, PagoMensual = @pago
     WHERE Id = @id`, { ...leerDeuda(req.body), id: [sql.Int, id] });
  if (!rowsAffected[0]) return res.status(404).json({ error: 'Deuda no encontrada' });
  res.json({ ok: true });
}));

router.delete('/deudas/:id', wrap(async (req, res) => {
  const id = v.int(req.params.id, 'id', { min: 1 });
  await query('DELETE FROM dbo.Deudas WHERE Id = @id', { id: [sql.Int, id] });
  res.status(204).end();
}));

module.exports = router;
