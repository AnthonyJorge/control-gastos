require('dotenv').config();
const path = require('path');
const express = require('express');
const { getPool } = require('./db');
const routes = require('./routes');
const credito = require('./credito');

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '20kb' }));

// Cabeceras de seguridad básicas
app.use((_req, res, next) => {
  res.set({
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'no-referrer',
    'Content-Security-Policy': "default-src 'self'; img-src 'self' data:",
  });
  next();
});

app.use('/api', routes);
app.use('/api', credito);
app.use(express.static(path.join(__dirname, '..', 'public')));
// Chart.js servido localmente (sin depender de un CDN)
app.use('/vendor', express.static(path.join(__dirname, '..', 'node_modules', 'chart.js', 'dist')));

app.get('/api/health', async (_req, res) => {
  try {
    await getPool();
    res.json({ ok: true });
  } catch {
    res.status(503).json({ ok: false });
  }
});

// Manejo de errores centralizado (sin filtrar detalles internos al cliente)
app.use((err, _req, res, _next) => {
  if (err.status === 400) return res.status(400).json({ error: err.message });
  if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'JSON inválido' });
  console.error(err);
  res.status(500).json({ error: 'Error interno. Revisa la conexión a la base de datos.' });
});

const HOST = process.env.HOST || '127.0.0.1'; // sin login: por defecto solo accesible desde tu PC
const PORT = Number(process.env.PORT || 3000);
app.listen(PORT, HOST, () => console.log(`Gestión de Costos en http://${HOST}:${PORT}`));
