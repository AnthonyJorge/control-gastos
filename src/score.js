/**
 * Estimación propia y transparente del score crediticio (0 a 100).
 * NO es el score oficial: Equifax (Infocorp), Experian y Sentinel usan modelos
 * privados. Los pesos se inspiran en los que FICO publica (pagos 35, montos
 * adeudados 30, antigüedad 15, crédito nuevo 10, variedad 10), adaptados para
 * dar un lugar propio a la carga de deuda sobre el ingreso.
 */
const PESOS = { puntualidad: 35, utilizacion: 20, carga: 15, antiguedad: 15, solicitudes: 10, variedad: 5 };

// Tramos de atraso de la SBS para créditos de consumo. "tope" = puntaje máximo posible.
const ATRASOS = [
  { texto: 'Sin atrasos', f: 1, tope: 100 },
  { texto: 'De 1 a 8 días', f: 0.85, tope: 100 },
  { texto: 'De 9 a 30 días', f: 0.5, tope: 74 },
  { texto: 'De 31 a 60 días', f: 0.25, tope: 60 },
  { texto: 'De 61 a 120 días', f: 0.1, tope: 45 },
  { texto: 'Más de 120 días', f: 0, tope: 30 },
];

const NIVELES = [
  { min: 75, id: 'alto', texto: 'Alto' },
  { min: 50, id: 'medio', texto: 'Medio' },
  { min: 0, id: 'bajo', texto: 'Bajo' },
];

/** Interpolación lineal sobre una curva [[x, y], ...] con x creciente. */
function curva(x, puntos) {
  if (x <= puntos[0][0]) return puntos[0][1];
  for (let i = 1; i < puntos.length; i++) {
    const [x1, y1] = puntos[i - 1];
    const [x2, y2] = puntos[i];
    if (x <= x2) return y1 + ((x - x1) / (x2 - x1)) * (y2 - y1);
  }
  return puntos[puntos.length - 1][1];
}

const pct = (r) => `${Math.round(r * 100)}%`;
const soles = (n) => `S/ ${n.toLocaleString('es-PE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const suma = (xs, k) => xs.reduce((s, x) => s + Number(x[k] || 0), 0);

function mesesDesde(fecha, hoy) {
  const [a, m] = fecha.split('-').map(Number);
  return Math.max(0, (hoy.getFullYear() - a) * 12 + hoy.getMonth() + 1 - m);
}

function textoMeses(n) {
  const a = Math.floor(n / 12);
  const m = n % 12;
  const partes = [];
  if (a) partes.push(`${a} ${a === 1 ? 'año' : 'años'}`);
  if (m || !a) partes.push(`${m} ${m === 1 ? 'mes' : 'meses'}`);
  return partes.join(' y ');
}

/**
 * @param {object} d
 * @param {{primerCredito:?string, peorAtraso:?number, solicitudes6m:number}|null} d.perfil
 * @param {{tipo:string, saldo:number, linea:?number, pagoMensual:number}[]} d.deudas
 * @param {?number} d.salario   ingreso mensual de referencia
 * @param {Date} [d.hoy]
 */
function estimar({ perfil, deudas, salario, hoy = new Date() }) {
  const tarjetas = deudas.filter((d) => d.tipo === 'tarjeta');
  const saldoTarjetas = suma(tarjetas, 'saldo');
  const lineaTotal = suma(tarjetas, 'linea');
  const cuotas = suma(deudas, 'pagoMensual');
  const utilizacion = lineaTotal > 0 ? saldoTarjetas / lineaTotal : null;
  const ingreso = Number(salario) > 0 ? Number(salario) : null;
  const carga = ingreso ? cuotas / ingreso : null;
  const meses = perfil?.primerCredito ? mesesDesde(perfil.primerCredito, hoy) : null;
  const atraso = perfil?.peorAtraso ?? null;
  const solicitudes = perfil?.solicitudes6m ?? 0;
  const tipos = new Set(deudas.map((d) => d.tipo)).size;

  const indicadores = {
    utilizacion, carga, saldoTarjetas, lineaTotal, cuotas,
    deudaTotal: suma(deudas, 'saldo'), ingreso,
  };

  // Sin créditos no hay nada que puntuar: se dice, no se inventa un número
  if (perfil && meses === null && !deudas.length) {
    return { estado: 'sin_historial', indicadores, factores: [], recomendaciones: [
      { titulo: 'Construye historial con un crédito pequeño',
        detalle: 'Una tarjeta de línea baja, usada poco y pagada completa cada mes, empieza a generar historial.' },
    ] };
  }
  if (atraso === null) return { estado: 'incompleto', indicadores, factores: [], recomendaciones: [] };

  // f: 0 a 1 (null = no aplica o falta el dato; su peso se reparte entre los demás)
  const base = [
    { id: 'puntualidad', nombre: 'Puntualidad de pagos', f: ATRASOS[atraso].f,
      detalle: `${ATRASOS[atraso].texto} en los últimos 12 meses` },
    { id: 'utilizacion', nombre: 'Uso de tarjetas',
      f: utilizacion === null ? null
        : curva(utilizacion, [[0, 1], [0.1, 1], [0.3, 0.85], [0.5, 0.55], [0.75, 0.3], [1, 0.1], [1.2, 0]]),
      detalle: utilizacion === null ? 'No aplica: no registraste tarjetas'
        : `${pct(utilizacion)} de tu línea (ideal: menos de 30%)` },
    { id: 'carga', nombre: 'Carga de deuda',
      f: carga === null ? null : curva(carga, [[0, 1], [0.1, 1], [0.3, 0.85], [0.35, 0.7], [0.5, 0.3], [0.7, 0]]),
      detalle: carga === null ? 'Falta tu salario'
        : `${pct(carga)} de tu ingreso va a cuotas (ideal: menos de 30 a 35%)` },
    { id: 'antiguedad', nombre: 'Antigüedad crediticia',
      f: meses === null ? null : curva(meses, [[0, 0.1], [12, 0.35], [24, 0.55], [60, 0.85], [120, 1]]),
      detalle: meses === null ? 'Falta la fecha de tu primer crédito' : `${textoMeses(meses)} de historial` },
    { id: 'solicitudes', nombre: 'Solicitudes recientes',
      f: curva(solicitudes, [[0, 1], [1, 0.85], [2, 0.6], [3, 0.35], [4, 0.15], [5, 0]]),
      detalle: `${solicitudes} en los últimos 6 meses` },
    { id: 'variedad', nombre: 'Variedad de créditos', f: tipos === 0 ? 0.3 : tipos === 1 ? 0.6 : 1,
      detalle: tipos === 0 ? 'Sin créditos vigentes' : `${tipos} ${tipos === 1 ? 'tipo' : 'tipos'} de crédito` },
  ];

  const pesoActivo = base.reduce((s, x) => s + (x.f === null ? 0 : PESOS[x.id]), 0);
  const factores = base.map(({ f, ...x }) => {
    const maximo = f === null ? null : (PESOS[x.id] * 100) / pesoActivo;
    return { ...x, maximo, puntos: f === null ? null : f * maximo,
      nivel: f === null ? null : f >= 0.75 ? 'ok' : f >= 0.45 ? 'aviso' : 'peligro' };
  });
  const bruto = Math.round(factores.reduce((s, x) => s + (x.puntos ?? 0), 0));
  const { tope } = ATRASOS[atraso];
  const puntaje = Math.min(bruto, tope);
  const nivel = NIVELES.find((n) => puntaje >= n.min);

  return {
    estado: 'ok', puntaje, nivel: { id: nivel.id, texto: nivel.texto },
    topeAplicado: bruto > tope ? tope : null,
    faltantes: factores.filter((x) => x.puntos === null && x.id !== 'utilizacion').map((x) => x.nombre),
    indicadores, factores,
    recomendaciones: recomendar({ factores, tarjetas, indicadores, atraso, meses, solicitudes }),
  };
}

function recomendar({ factores, tarjetas, indicadores, atraso, meses, solicitudes }) {
  const { utilizacion, carga, saldoTarjetas, lineaTotal, cuotas, ingreso } = indicadores;
  const perdidos = Object.fromEntries(factores.map((x) => [x.id, x.puntos === null ? 0 : x.maximo - x.puntos]));
  const r = [];
  if (atraso >= 1) {
    r.push({ peso: perdidos.puntualidad, titulo: 'Ponte al día y no vuelvas a atrasarte',
      detalle: atraso >= 2
        ? 'Un atraso de más de 8 días ya te saca de la categoría Normal de la SBS en créditos de consumo. Prioriza las cuotas vencidas y programa el débito automático.'
        : 'Programa el débito automático o un recordatorio unos días antes del vencimiento.' });
  }
  if (utilizacion !== null && utilizacion > 0.3) {
    const peor = [...tarjetas].sort((a, b) => b.saldo / b.linea - a.saldo / a.linea)[0];
    r.push({ peso: perdidos.utilizacion, titulo: 'Baja el uso de tus tarjetas a menos de 30%',
      detalle: `Necesitas reducir el saldo en ${soles(saldoTarjetas - lineaTotal * 0.3)}.`
        + (tarjetas.length > 1 ? ` Empieza por ${peor.nombre}, que está al ${pct(peor.saldo / peor.linea)}.` : '') });
  }
  if (carga !== null && carga > 0.3) {
    r.push({ peso: perdidos.carga, titulo: 'Reduce tus cuotas mensuales',
      detalle: `Pagas ${soles(cuotas)} al mes. Para llegar al 30% de tu ingreso deberían bajar a ${soles(ingreso * 0.3)}. Evita deudas nuevas y evalúa consolidar o refinanciar.` });
  }
  if (solicitudes >= 2) {
    r.push({ peso: perdidos.solicitudes, titulo: 'Pausa las solicitudes de crédito',
      detalle: 'Pedir varios créditos en poco tiempo se interpreta como riesgo. Espera unos 6 meses antes de pedir otro.' });
  }
  if (meses !== null && meses < 24) {
    r.push({ peso: perdidos.antiguedad, titulo: 'Conserva tu crédito más antiguo',
      detalle: 'La antigüedad solo crece con el tiempo. Si tu primera tarjeta no te cuesta mantenerla, no la canceles.' });
  }
  r.sort((a, b) => b.peso - a.peso);
  if (!r.length) {
    r.push({ titulo: 'Mantén lo que vienes haciendo',
      detalle: 'Paga a tiempo y conserva el uso de tus tarjetas por debajo de 30%.' });
  }
  return r.map(({ titulo, detalle }) => ({ titulo, detalle }));
}

module.exports = { estimar, ATRASOS, PESOS };
