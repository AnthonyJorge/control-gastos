const express = require('express');
const { sql, query } = require('./db');
const v = require('./validate');

const router = express.Router();
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

function rangoMes(anio, mes) {
  const pad = (n) => String(n).padStart(2, '0');
  const desde = `${anio}-${pad(mes)}-01`;
  const sig = mes === 12 ? { a: anio + 1, m: 1 } : { a: anio, m: mes + 1 };
  return { desde, hasta: `${sig.a}-${pad(sig.m)}-01` };
}

/* ---------------- Categorías ---------------- */
router.get('/categorias', wrap(async (_req, res) => {
  const { recordset } = await query(`
    SELECT Id, Nombre, CategoriaPadreId, Color
    FROM dbo.Categorias WHERE Activa = 1
    ORDER BY CASE WHEN CategoriaPadreId IS NULL THEN 0 ELSE 1 END, Nombre`);
  const principales = recordset
    .filter((c) => c.CategoriaPadreId === null)
    .map((c) => ({ id: c.Id, nombre: c.Nombre, color: c.Color, subcategorias: [] }));
  const porId = new Map(principales.map((c) => [c.id, c]));
  for (const c of recordset) {
    if (c.CategoriaPadreId !== null && porId.has(c.CategoriaPadreId)) {
      porId.get(c.CategoriaPadreId).subcategorias.push({ id: c.Id, nombre: c.Nombre });
    }
  }
  res.json(principales);
}));

router.post('/categorias', wrap(async (req, res) => {
  const nombre = v.text(req.body.nombre, 'nombre', { max: 80 });
  const padreId = v.int(req.body.padreId, 'padreId', { min: 1, optional: true });
  const color = v.color(req.body.color);

  if (padreId) {
    const { recordset } = await query(
      'SELECT 1 AS ok FROM dbo.Categorias WHERE Id = @id AND CategoriaPadreId IS NULL AND Activa = 1',
      { id: [sql.Int, padreId] });
    if (!recordset.length) throw new v.ValidationError('La categoría padre no existe o ya es una subcategoría');
  }
  const { recordset: dup } = await query(
    `SELECT 1 AS ok FROM dbo.Categorias
     WHERE Nombre = @nombre AND Activa = 1
       AND ((@padreId IS NULL AND CategoriaPadreId IS NULL) OR CategoriaPadreId = @padreId)`,
    { nombre: [sql.NVarChar(80), nombre], padreId: [sql.Int, padreId] });
  if (dup.length) throw new v.ValidationError('Ya existe una categoría con ese nombre');

  const { recordset } = await query(
    `INSERT INTO dbo.Categorias (Nombre, CategoriaPadreId, Color)
     OUTPUT INSERTED.Id VALUES (@nombre, @padreId, @color)`,
    { nombre: [sql.NVarChar(80), nombre], padreId: [sql.Int, padreId], color: [sql.Char(7), color] });
  res.status(201).json({ id: recordset[0].Id });
}));

router.delete('/categorias/:id', wrap(async (req, res) => {
  const id = v.int(req.params.id, 'id', { min: 1 });
  // Baja lógica: los gastos históricos conservan su categoría
  await query(
    'UPDATE dbo.Categorias SET Activa = 0 WHERE Id = @id OR CategoriaPadreId = @id',
    { id: [sql.Int, id] });
  res.status(204).end();
}));

/* ---------------- Salario ---------------- */
router.get('/salario', wrap(async (req, res) => {
  const { anio, mes } = v.periodo(req.query);
  const { recordset } = await query(
    'SELECT Monto FROM dbo.Salarios WHERE Anio = @anio AND Mes = @mes',
    { anio: [sql.SmallInt, anio], mes: [sql.TinyInt, mes] });
  res.json({ anio, mes, monto: recordset[0]?.Monto ?? null });
}));

router.put('/salario', wrap(async (req, res) => {
  const { anio, mes } = v.periodo(req.body);
  const monto = v.money(req.body.monto, 'monto', { allowZero: true });
  await query(`
    MERGE dbo.Salarios WITH (HOLDLOCK) AS t
    USING (SELECT @anio AS Anio, @mes AS Mes) AS s
      ON t.Anio = s.Anio AND t.Mes = s.Mes
    WHEN MATCHED THEN UPDATE SET Monto = @monto
    WHEN NOT MATCHED THEN INSERT (Anio, Mes, Monto) VALUES (@anio, @mes, @monto);`,
    { anio: [sql.SmallInt, anio], mes: [sql.TinyInt, mes], monto: [sql.Decimal(12, 2), monto] });
  res.json({ anio, mes, monto });
}));

/* ---------------- Gastos ---------------- */
router.get('/gastos', wrap(async (req, res) => {
  const { anio, mes } = v.periodo(req.query);
  const { desde, hasta } = rangoMes(anio, mes);
  const { recordset } = await query(`
    SELECT g.Id AS id, CONVERT(char(10), g.Fecha, 23) AS fecha, g.Monto AS monto,
           g.Descripcion AS descripcion, g.CategoriaId AS categoriaId,
           c.Nombre AS categoria, p.Nombre AS categoriaPadre
    FROM dbo.Gastos g
    JOIN dbo.Categorias c ON c.Id = g.CategoriaId
    LEFT JOIN dbo.Categorias p ON p.Id = c.CategoriaPadreId
    WHERE g.Fecha >= @desde AND g.Fecha < @hasta
    ORDER BY g.Fecha DESC, g.Id DESC`,
    { desde: [sql.Date, desde], hasta: [sql.Date, hasta] });
  res.json(recordset);
}));

router.post('/gastos', wrap(async (req, res) => {
  const fecha = v.date(req.body.fecha, 'fecha');
  const monto = v.money(req.body.monto, 'monto');
  const categoriaId = v.int(req.body.categoriaId, 'categoriaId', { min: 1 });
  const descripcion = v.text(req.body.descripcion, 'descripcion', { max: 200, optional: true });

  const { recordset: cat } = await query(
    'SELECT 1 AS ok FROM dbo.Categorias WHERE Id = @id AND Activa = 1', { id: [sql.Int, categoriaId] });
  if (!cat.length) throw new v.ValidationError('Categoría no válida');

  const { recordset } = await query(
    `INSERT INTO dbo.Gastos (Fecha, Monto, CategoriaId, Descripcion)
     OUTPUT INSERTED.Id VALUES (@fecha, @monto, @categoriaId, @descripcion)`,
    {
      fecha: [sql.Date, fecha],
      monto: [sql.Decimal(12, 2), monto],
      categoriaId: [sql.Int, categoriaId],
      descripcion: [sql.NVarChar(200), descripcion],
    });
  res.status(201).json({ id: recordset[0].Id });
}));

router.delete('/gastos/:id', wrap(async (req, res) => {
  const id = v.int(req.params.id, 'id', { min: 1 });
  await query('DELETE FROM dbo.Gastos WHERE Id = @id', { id: [sql.Int, id] });
  res.status(204).end();
}));

/* ---------------- Presupuestos ---------------- */
router.put('/presupuestos', wrap(async (req, res) => {
  const { anio, mes } = v.periodo(req.body);
  const categoriaId = v.int(req.body.categoriaId, 'categoriaId', { min: 1 });
  const monto = v.money(req.body.monto, 'monto', { allowZero: true });
  const params = {
    anio: [sql.SmallInt, anio], mes: [sql.TinyInt, mes],
    categoriaId: [sql.Int, categoriaId], monto: [sql.Decimal(12, 2), monto],
  };
  if (monto === 0) {
    await query('DELETE FROM dbo.Presupuestos WHERE CategoriaId=@categoriaId AND Anio=@anio AND Mes=@mes', params);
  } else {
    await query(`
      MERGE dbo.Presupuestos WITH (HOLDLOCK) AS t
      USING (SELECT @categoriaId AS CategoriaId, @anio AS Anio, @mes AS Mes) AS s
        ON t.CategoriaId = s.CategoriaId AND t.Anio = s.Anio AND t.Mes = s.Mes
      WHEN MATCHED THEN UPDATE SET Monto = @monto
      WHEN NOT MATCHED THEN INSERT (CategoriaId, Anio, Mes, Monto)
                            VALUES (@categoriaId, @anio, @mes, @monto);`, params);
  }
  res.json({ categoriaId, anio, mes, monto });
}));

/* ---------------- Metas de ahorro ---------------- */
router.get('/metas', wrap(async (_req, res) => {
  const { recordset } = await query(`
    SELECT m.Id AS id, m.Nombre AS nombre, m.MontoObjetivo AS objetivo,
           CONVERT(char(10), m.FechaObjetivo, 23) AS fechaObjetivo,
           ISNULL(SUM(a.Monto), 0) AS ahorrado
    FROM dbo.MetasAhorro m
    LEFT JOIN dbo.AportesMeta a ON a.MetaId = m.Id
    GROUP BY m.Id, m.Nombre, m.MontoObjetivo, m.FechaObjetivo
    ORDER BY m.Id`);
  res.json(recordset);
}));

router.post('/metas', wrap(async (req, res) => {
  const nombre = v.text(req.body.nombre, 'nombre', { max: 100 });
  const objetivo = v.money(req.body.objetivo, 'objetivo');
  const fechaObjetivo = v.date(req.body.fechaObjetivo, 'fechaObjetivo', { optional: true });
  const { recordset } = await query(
    `INSERT INTO dbo.MetasAhorro (Nombre, MontoObjetivo, FechaObjetivo)
     OUTPUT INSERTED.Id VALUES (@nombre, @objetivo, @fecha)`,
    { nombre: [sql.NVarChar(100), nombre], objetivo: [sql.Decimal(12, 2), objetivo], fecha: [sql.Date, fechaObjetivo] });
  res.status(201).json({ id: recordset[0].Id });
}));

router.post('/metas/:id/aportes', wrap(async (req, res) => {
  const id = v.int(req.params.id, 'id', { min: 1 });
  const monto = v.money(req.body.monto, 'monto', { allowNegative: true }); // negativo = retiro
  const { rowsAffected } = await query(
    `INSERT INTO dbo.AportesMeta (MetaId, Monto)
     SELECT Id, @monto FROM dbo.MetasAhorro WHERE Id = @id`,
    { id: [sql.Int, id], monto: [sql.Decimal(12, 2), monto] });
  if (!rowsAffected[0]) return res.status(404).json({ error: 'Meta no encontrada' });
  res.status(201).json({ ok: true });
}));

router.delete('/metas/:id', wrap(async (req, res) => {
  const id = v.int(req.params.id, 'id', { min: 1 });
  await query('DELETE FROM dbo.MetasAhorro WHERE Id = @id', { id: [sql.Int, id] });
  res.status(204).end();
}));

/* ---------------- Resumen, alertas y datos para gráficos ---------------- */
const UMBRAL_AVISO = Number(process.env.ALERTA_UMBRAL || 0.8);

router.get('/resumen', wrap(async (req, res) => {
  const { anio, mes } = v.periodo(req.query);
  const { desde, hasta } = rangoMes(anio, mes);
  const p = {
    anio: [sql.SmallInt, anio], mes: [sql.TinyInt, mes],
    desde: [sql.Date, desde], hasta: [sql.Date, hasta],
  };

  const [sal, cats, subs, evo] = await Promise.all([
    query('SELECT Monto FROM dbo.Salarios WHERE Anio=@anio AND Mes=@mes', p),
    query(`
      WITH G AS (
        SELECT COALESCE(c.CategoriaPadreId, c.Id) AS RaizId, SUM(g.Monto) AS Gastado
        FROM dbo.Gastos g JOIN dbo.Categorias c ON c.Id = g.CategoriaId
        WHERE g.Fecha >= @desde AND g.Fecha < @hasta
        GROUP BY COALESCE(c.CategoriaPadreId, c.Id))
      SELECT r.Id AS id, r.Nombre AS nombre, r.Color AS color,
             ISNULL(G.Gastado, 0) AS gastado, pr.Monto AS presupuesto
      FROM dbo.Categorias r
      LEFT JOIN G ON G.RaizId = r.Id
      LEFT JOIN dbo.Presupuestos pr ON pr.CategoriaId = r.Id AND pr.Anio = @anio AND pr.Mes = @mes
      WHERE r.CategoriaPadreId IS NULL AND (r.Activa = 1 OR G.Gastado > 0)
      ORDER BY gastado DESC, r.Nombre`, p),
    query(`
      SELECT p.Nombre AS categoria, c.Nombre AS subcategoria, SUM(g.Monto) AS gastado
      FROM dbo.Gastos g
      JOIN dbo.Categorias c ON c.Id = g.CategoriaId
      JOIN dbo.Categorias p ON p.Id = c.CategoriaPadreId
      WHERE g.Fecha >= @desde AND g.Fecha < @hasta
      GROUP BY p.Nombre, c.Nombre
      ORDER BY p.Nombre, gastado DESC`, p),
    query(`
      WITH Meses AS (
        SELECT DATEADD(MONTH, -n, @desde) AS Inicio
        FROM (VALUES (0),(1),(2),(3),(4),(5)) v(n))
      SELECT YEAR(m.Inicio) AS anio, MONTH(m.Inicio) AS mes,
             ISNULL((SELECT SUM(Monto) FROM dbo.Gastos
                     WHERE Fecha >= m.Inicio AND Fecha < DATEADD(MONTH, 1, m.Inicio)), 0) AS gastos,
             (SELECT Monto FROM dbo.Salarios s
              WHERE s.Anio = YEAR(m.Inicio) AND s.Mes = MONTH(m.Inicio)) AS salario
      FROM Meses m ORDER BY m.Inicio`, p),
  ]);

  const salario = sal.recordset[0]?.Monto ?? null;
  const porCategoria = cats.recordset;
  const totalGastado = porCategoria.reduce((s, c) => s + Number(c.gastado), 0);
  const disponible = salario === null ? null : salario - totalGastado;

  const alertas = [];
  if (salario === null) {
    alertas.push({ nivel: 'info', mensaje: 'Aún no registraste tu salario de este mes.' });
  } else if (salario > 0) {
    const r = totalGastado / salario;
    if (r >= 1) alertas.push({ nivel: 'peligro', mensaje: `Gastaste más que tu salario (${Math.round(r * 100)}%).` });
    else if (r >= UMBRAL_AVISO) alertas.push({ nivel: 'aviso', mensaje: `Ya usaste el ${Math.round(r * 100)}% de tu salario.` });
  }
  for (const c of porCategoria) {
    if (!c.presupuesto) continue;
    const r = Number(c.gastado) / Number(c.presupuesto);
    if (r >= 1) {
      alertas.push({ nivel: 'peligro', categoria: c.nombre,
        mensaje: `${c.nombre}: superaste el presupuesto (${Math.round(r * 100)}%).` });
    } else if (r >= UMBRAL_AVISO) {
      alertas.push({ nivel: 'aviso', categoria: c.nombre,
        mensaje: `${c.nombre}: llevas el ${Math.round(r * 100)}% del presupuesto.` });
    }
  }

  res.json({
    anio, mes, salario, totalGastado, disponible,
    tasaAhorro: salario ? disponible / salario : null,
    porCategoria, porSubcategoria: subs.recordset, evolucion: evo.recordset, alertas,
  });
}));

module.exports = router;
