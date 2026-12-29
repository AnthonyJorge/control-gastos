'use strict';

/* ---------- Utilidades ---------- */
const $ = (sel) => document.querySelector(sel);
// Moneda: soles peruanos con formato local (S/ 1,234.50)
const MONEDA = 'PEN';
const LOCALE = 'es-PE';
const fmt = new Intl.NumberFormat(LOCALE, { style: 'currency', currency: MONEDA, minimumFractionDigits: 2 });
const fmt0 = new Intl.NumberFormat(LOCALE, { maximumFractionDigits: 0 });
const money = (n) => (n === null || n === undefined ? '—' : fmt.format(Number(n)));
const pct = (r) => `${Math.round(r * 100)}%`;
const MESES = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
const MESES_LARGO = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const SVG_NS = 'http://www.w3.org/2000/svg';
const N_SLOTS = 8;      // colores categóricos validados; a partir del 9.º, "Otros"
const MAX_SEGMENTOS = 6; // la barra segmentada muestra hasta 5 categorías + "Otros"

/** Crea elementos sin innerHTML (evita inyección de HTML con datos del usuario). */
function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') node.className = v;
    else if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
    else if (v !== null && v !== undefined && v !== false) node.setAttribute(k, v);
  }
  for (const c of children.flat()) if (c !== null && c !== undefined) node.append(c);
  return node;
}

function svg(tag, attrs = {}) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) if (v !== null && v !== undefined) node.setAttribute(k, v);
  return node;
}

let toastTimer;
function toast(msg, error = false) {
  const t = $('#toast');
  t.textContent = msg;
  t.className = 'toast' + (error ? ' error' : '');
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.hidden = true), 3000);
}

async function api(path, { method = 'GET', body } = {}) {
  const res = await fetch('/api' + path, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  if (res.status === 204) return null;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Error ${res.status}`);
  return data;
}

const formData = (form) => Object.fromEntries(new FormData(form).entries());

/* ---------- Tema claro / oscuro ---------- */
function leerTema() { try { return localStorage.getItem('tema'); } catch { return null; } }
function guardarTema(t) { try { localStorage.setItem('tema', t); } catch { /* sin almacenamiento */ } }
function aplicarTema(t) {
  if (t === 'light' || t === 'dark') document.documentElement.dataset.theme = t;
  else delete document.documentElement.dataset.theme;
}
aplicarTema(leerTema());
$('#btn-tema').addEventListener('click', () => {
  const actual = document.documentElement.dataset.theme
    || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
  const nuevo = actual === 'dark' ? 'light' : 'dark';
  aplicarTema(nuevo);
  guardarTema(nuevo);
});

/* ---------- Estado ---------- */
const estado = { anio: 0, mes: 0, categorias: [], slots: new Map(), evolucion: [] };

function periodoQS() {
  return `anio=${estado.anio}&mes=${estado.mes}`;
}

/**
 * El color sigue a la categoría, nunca a su posición en el ranking:
 * se asigna por orden de creación (id) y no cambia al filtrar o reordenar.
 */
function asignarSlots(ids) {
  const todos = [...new Set([...estado.slots.keys(), ...ids.map(Number)])].sort((a, b) => a - b);
  estado.slots = new Map(todos.map((id, i) => [id, i < N_SLOTS ? i + 1 : 0]));
}
const slotDe = (id) => estado.slots.get(Number(id)) || 0;
const colorSlot = (s) => (s ? `var(--s${s})` : 'var(--s-otros)');

/* ---------- Tooltip compartido ---------- */
const tip = $('#tooltip');
function mostrarTip(x, y, titulo, filas) {
  tip.replaceChildren(
    el('div', { class: 'tooltip__titulo' }, titulo),
    ...filas.map((f) => el('div', { class: 'tooltip__fila' },
      f.color ? keyLinea(f.color) : null,
      el('strong', {}, f.valor),
      el('span', {}, f.etiqueta))));
  tip.hidden = false;
  const r = tip.getBoundingClientRect();
  let left = x + 14;
  let top = y + 14;
  if (left + r.width > innerWidth - 8) left = x - r.width - 14;
  if (top + r.height > innerHeight - 8) top = y - r.height - 14;
  tip.style.left = `${Math.max(8, left)}px`;
  tip.style.top = `${Math.max(8, top)}px`;
}
function ocultarTip() { tip.hidden = true; }
function keyLinea(color) {
  const k = el('span', { class: 'key--linea' });
  k.style.background = color;
  return k;
}

/* ---------- Carga ---------- */
async function cargarCategorias() {
  estado.categorias = await api('/categorias');
  asignarSlots(estado.categorias.map((c) => c.id));
  const sel = $('#sel-categoria');
  const selPadre = $('#sel-padre');
  const previo = sel.value;
  sel.replaceChildren(el('option', { value: '' }, 'Selecciona…'));
  selPadre.replaceChildren(el('option', { value: '' }, '— Categoría principal —'));

  for (const c of estado.categorias) {
    const grupo = el('optgroup', { label: c.nombre });
    grupo.append(el('option', { value: c.id }, `${c.nombre} (general)`));
    for (const s of c.subcategorias) grupo.append(el('option', { value: s.id }, s.nombre));
    sel.append(grupo);
    selPadre.append(el('option', { value: c.id }, `Subcategoría de ${c.nombre}`));
  }
  sel.value = previo;
  renderCategorias();
}

async function cargarTodo() {
  cargarCredito();
  const main = $('#contenido');
  main.classList.add('cargando');
  try {
    const [resumen, gastos, metas] = await Promise.all([
      api('/resumen?' + periodoQS()),
      api('/gastos?' + periodoQS()),
      api('/metas'),
    ]);
    renderResumen(resumen);
    renderGastos(gastos);
    renderMetas(metas, resumen);
  } catch (e) {
    toast(e.message, true);
  } finally {
    main.classList.remove('cargando');
  }
}

/* ---------- Resumen (cifra principal + indicadores) ---------- */
function renderResumen(r) {
  asignarSlots(r.porCategoria.map((c) => c.id));
  $('#salario').value = r.salario ?? '';

  const salario = r.salario === null ? null : Number(r.salario);
  const gastado = Number(r.totalGastado);

  // Cifra principal: disponible
  const disp = $('#kpi-disponible');
  disp.textContent = money(r.disponible);
  disp.classList.toggle('neg', r.disponible !== null && r.disponible < 0);
  const usado = salario ? gastado / salario : 0;
  $('#hero-sub').textContent = salario === null
    ? 'Registra tu salario para ver cuánto te queda.'
    : `Gastaste ${money(gastado)} de ${money(salario)} en ${MESES_LARGO[estado.mes - 1]}.`;
  const heroMed = $('#hero-medidor');
  heroMed.className = 'medidor medidor--hero' + (usado >= 1 ? ' peligro' : usado >= 0.8 ? ' aviso' : '');
  $('#hero-fill').style.width = `${Math.min(usado, 1) * 100}%`;
  $('#hero-uso').textContent = salario ? `${pct(usado)} del salario usado` : 'Sin salario registrado';
  heroMed.setAttribute('aria-label', salario ? `${pct(usado)} del salario usado` : 'Sin salario registrado');

  // Gastado + variación contra el mes anterior
  $('#kpi-gastado').textContent = money(gastado);
  const evo = r.evolucion || [];
  const anterior = evo.length >= 2 ? Number(evo[evo.length - 2].gastos) : 0;
  const delta = $('#kpi-delta');
  if (anterior > 0) {
    const d = (gastado - anterior) / anterior;
    const flecha = d > 0 ? '▲' : d < 0 ? '▼' : '■';
    delta.textContent = `${flecha} ${Math.abs(Math.round(d * 100))}% vs. ${MESES_LARGO[(estado.mes + 10) % 12]}`;
    delta.className = 'delta' + (d > 0.005 ? ' sube' : d < -0.005 ? ' baja' : '');
  } else {
    delta.textContent = 'Sin datos del mes anterior';
    delta.className = 'delta';
  }

  // Tasa de ahorro
  const tasa = r.tasaAhorro;
  $('#kpi-ahorro').textContent = tasa === null ? '—' : pct(tasa);
  const ahorro = tasa === null ? 0 : Math.max(0, Math.min(tasa, 1));
  $('#kpi-barra').style.width = `${ahorro * 100}%`;
  const nivel = tasa === null ? '' : tasa <= 0 ? 'peligro' : ahorro < 0.2 ? 'aviso' : 'ok';
  $('#ahorro-medidor').className = 'medidor' + (nivel ? ` ${nivel}` : '');
  $('#ahorro-estado').textContent = {
    ok: '✓ Saludable (20% o más)', aviso: '! Bajo: apunta al 20%', peligro: '✕ Sin margen de ahorro', '': '',
  }[nivel];

  // Alertas con icono + texto
  const iconos = { info: 'i', aviso: '!', peligro: '✕' };
  $('#alertas').replaceChildren(...r.alertas.map((a) => el('div', { class: `alerta alerta--${a.nivel}` },
    el('span', { class: 'alerta__icono', 'aria-hidden': 'true' }, iconos[a.nivel] || 'i'),
    el('span', {}, a.mensaje))));

  estado.evolucion = evo;
  renderDistribucion(r.porCategoria, r.porSubcategoria || [], gastado);
  renderPresupuestos(r.porCategoria);
  renderEvolucion(evo);
}

/* ---------- ¿En qué se va mi dinero? ---------- */
function renderDistribucion(cats, subs, total) {
  const conGasto = cats.filter((c) => Number(c.gastado) > 0);
  $('#dona-vacio').hidden = conGasto.length > 0;
  $('#dist').hidden = conGasto.length === 0;
  if (!conGasto.length) { $('#dist-sub').textContent = 'Reparto del gasto del mes por categoría.'; return; }

  // Ranking por monto; más de 6 partes → las menores se agrupan en "Otros"
  const ranking = [...conGasto].sort((a, b) => b.gastado - a.gastado);
  let partes = ranking.map((c) => ({ id: c.id, nombre: c.nombre, monto: Number(c.gastado), slot: slotDe(c.id) }));
  if (partes.length > MAX_SEGMENTOS) {
    const resto = partes.slice(MAX_SEGMENTOS - 1);
    partes = partes.slice(0, MAX_SEGMENTOS - 1);
    partes.push({ id: null, nombre: `Otros (${resto.length})`, monto: resto.reduce((s, p) => s + p.monto, 0), slot: 0 });
  }
  const mayor = ranking[0];
  $('#dist-sub').textContent = `${mayor.nombre} es tu mayor gasto: ${pct(mayor.gastado / total)} del total.`;

  // Barra segmentada: bloques en orden fijo de color (el orden validado), "Otros" al final
  const enOrden = [...partes].sort((a, b) => (a.slot || 99) - (b.slot || 99));
  const bar = $('#segbar');
  bar.replaceChildren(...enOrden.map((p) => {
    const share = p.monto / total;
    const seg = el('div', {
      class: 'seg', role: 'listitem', tabindex: '0', 'data-s': p.slot,
      'aria-label': `${p.nombre}: ${money(p.monto)}, ${pct(share)}`,
    }, el('span', { class: 'seg__txt' }, pct(share)));
    seg.style.flex = `${p.monto} 1 0`;
    seg.style.background = colorSlot(p.slot);
    const mostrar = (e) => {
      const rect = seg.getBoundingClientRect();
      const x = e && e.clientX !== undefined ? e.clientX : rect.left + rect.width / 2;
      const y = e && e.clientY !== undefined ? e.clientY : rect.bottom;
      mostrarTip(x, y, p.nombre, [{ color: colorSlot(p.slot), valor: money(p.monto), etiqueta: pct(share) }]);
    };
    seg.addEventListener('pointermove', mostrar);
    seg.addEventListener('focus', () => mostrar());
    seg.addEventListener('pointerleave', ocultarTip);
    seg.addEventListener('blur', ocultarTip);
    return seg;
  }));
  // Una etiqueta que no entra con holgura no se recorta: se oculta (el valor sigue en la lista)
  requestAnimationFrame(() => {
    for (const seg of bar.children) {
      const txt = seg.firstChild;
      txt.classList.remove('oculto');
      if (txt.offsetWidth + 16 > seg.clientWidth) txt.classList.add('oculto');
    }
  });

  // Lista: nombre, monto, porcentaje y subcategorías principales
  const subsDe = (nombre) => subs.filter((s) => s.categoria === nombre).slice(0, 3)
    .map((s) => `${s.subcategoria} ${money(s.gastado)}`).join(' · ');
  $('#ranking').replaceChildren(...ranking.map((c) => {
    const sw = el('span', { class: 'swatch' });
    sw.style.background = colorSlot(slotDe(c.id));
    const detalle = subsDe(c.nombre);
    return el('li', { class: 'rank' },
      sw,
      el('span', { class: 'rank__nombre' }, c.nombre),
      el('span', { class: 'rank__monto' }, money(c.gastado), el('small', {}, pct(c.gastado / total))),
      detalle ? el('p', { class: 'rank__subs' }, detalle) : null);
  }));
}

/* ---------- Presupuestos: un medidor por categoría ---------- */
function renderPresupuestos(cats) {
  const lista = $('#lista-presupuestos');
  lista.replaceChildren(...cats.map((c) => {
    const gastado = Number(c.gastado);
    const tope = c.presupuesto ? Number(c.presupuesto) : 0;
    const ratio = tope ? gastado / tope : 0;
    const nivel = !tope ? '' : ratio >= 1 ? 'peligro' : ratio >= 0.8 ? 'aviso' : 'ok';

    const input = el('input', {
      type: 'number', min: '0', step: '0.01', value: c.presupuesto ?? '', placeholder: 'Sin tope',
      'aria-label': `Presupuesto de ${c.nombre}`,
    });
    input.addEventListener('change', async () => {
      try {
        await api('/presupuestos', {
          method: 'PUT',
          body: { anio: estado.anio, mes: estado.mes, categoriaId: c.id, monto: input.value || 0 },
        });
        toast('Presupuesto actualizado');
        cargarTodo();
      } catch (e) { toast(e.message, true); }
    });

    const fill = el('div', { class: 'medidor__fill' });
    fill.style.width = tope ? `${Math.min(ratio, 1) * 100}%` : '0%';
    const dot = el('span', { class: 'dot' });
    dot.style.background = colorSlot(slotDe(c.id));
    const chip = {
      ok: el('span', { class: 'chip-estado ok' }, 'En orden'),
      aviso: el('span', { class: 'chip-estado aviso' }, 'Cerca del tope'),
      peligro: el('span', { class: 'chip-estado peligro' }, 'Superado'),
      '': el('span', { class: 'muted' }, 'Sin tope'),
    }[nivel];

    return el('li', { class: 'pres' },
      el('span', { class: 'pres__nombre' }, dot, el('span', {}, c.nombre)),
      el('label', { class: 'pres__input' }, 'Tope S/', input),
      el('div', {
        class: 'medidor' + (nivel ? ` ${nivel}` : ' sin-tope'), role: 'img',
        'aria-label': tope ? `${c.nombre}: ${pct(ratio)} del presupuesto` : `${c.nombre}: sin presupuesto`,
      }, fill),
      el('div', { class: 'pres__detalle' },
        el('span', {}, tope ? `${money(gastado)} de ${money(tope)} · ${pct(ratio)}` : `${money(gastado)} gastado`),
        chip));
  }));
}

/* ---------- Últimos 6 meses: gráfico de líneas (un solo eje) ---------- */
function ticksLimpios(max, n = 4) {
  if (max <= 0) return [0, 250, 500, 750, 1000];
  const bruto = max / n;
  const mag = 10 ** Math.floor(Math.log10(bruto));
  const paso = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((p) => p >= bruto);
  const ticks = [];
  for (let v = 0; v <= max + paso * 0.001; v += paso) ticks.push(v);
  if (ticks[ticks.length - 1] < max) ticks.push(ticks[ticks.length - 1] + paso);
  return ticks;
}
function etiquetaEje(v, max) {
  if (max >= 10000) return `S/ ${fmt0.format(v / 1000)}K`;
  return `S/ ${fmt0.format(v)}`;
}

function renderEvolucion(evo) {
  const cont = $('#chart-evolucion');
  const W = cont.clientWidth || 600;
  const H = cont.clientHeight || 280;
  const m = { top: 12, right: W < 480 ? 16 : 96, bottom: 28, left: 64 };
  const iw = W - m.left - m.right;
  const ih = H - m.top - m.bottom;

  const series = [
    { clave: 'salario', nombre: 'Salario', color: 'var(--s1)' },
    { clave: 'gastos', nombre: 'Gastos', color: 'var(--s2)' },
  ];
  const valor = (d, k) => (d[k] === null || d[k] === undefined ? null : Number(d[k]));
  const maxV = Math.max(0, ...evo.flatMap((d) => series.map((s) => valor(d, s.clave) ?? 0)));
  const ticks = ticksLimpios(maxV);
  const top = ticks[ticks.length - 1];
  const x = (i) => m.left + (evo.length <= 1 ? iw / 2 : (i * iw) / (evo.length - 1));
  const y = (v) => m.top + ih - (v / top) * ih;
  const etiquetaMes = (d) => `${MESES[d.mes - 1]} ${String(d.anio).slice(2)}`;

  const root = svg('svg', { viewBox: `0 0 ${W} ${H}`, 'aria-hidden': 'true' });

  // Rejilla y eje Y (líneas finas, sólidas, discretas)
  for (const t of ticks) {
    root.append(svg('line', { class: t === 0 ? 'base' : 'grid-y', x1: m.left, x2: m.left + iw, y1: y(t), y2: y(t) }));
    const lbl = svg('text', { class: 'tick', x: m.left - 10, y: y(t) + 4, 'text-anchor': 'end' });
    lbl.textContent = etiquetaEje(t, top);
    root.append(lbl);
  }
  evo.forEach((d, i) => {
    const lbl = svg('text', { class: 'tick', x: x(i), y: H - 8, 'text-anchor': 'middle' });
    lbl.textContent = etiquetaMes(d);
    root.append(lbl);
  });

  // Área suave bajo los gastos (10% de opacidad)
  const ptsG = evo.map((d, i) => [x(i), y(valor(d, 'gastos') ?? 0)]);
  if (ptsG.length > 1) {
    const area = `M${ptsG[0][0]},${y(0)} ` + ptsG.map((p) => `L${p[0]},${p[1]}`).join(' ') + ` L${ptsG[ptsG.length - 1][0]},${y(0)} Z`;
    root.append(svg('path', { class: 'area', d: area, fill: 'var(--s2)', 'fill-opacity': '0.10' }));
  }

  // Líneas (con huecos donde no hay salario registrado)
  const finales = [];
  for (const s of series) {
    let d = '';
    let pluma = false;
    evo.forEach((p, i) => {
      const v = valor(p, s.clave);
      if (v === null) { pluma = false; return; }
      d += `${pluma ? 'L' : 'M'}${x(i)},${y(v)} `;
      pluma = true;
    });
    if (d) root.append(svg('path', { class: 'linea', d, stroke: s.color }));
    // Punto aislado (mes con dato entre dos huecos) + punto final
    evo.forEach((p, i) => {
      const v = valor(p, s.clave);
      if (v === null) return;
      const prev = i > 0 ? valor(evo[i - 1], s.clave) : null;
      const next = i < evo.length - 1 ? valor(evo[i + 1], s.clave) : null;
      if (i === evo.length - 1 || (prev === null && next === null)) {
        root.append(svg('circle', { class: 'punto', cx: x(i), cy: y(v), r: 4.5, fill: s.color }));
      }
    });
    const ult = evo.length ? valor(evo[evo.length - 1], s.clave) : null;
    if (ult !== null) finales.push({ s, v: ult, py: y(ult) });
  }

  // Etiquetas directas al final, solo si no chocan (si chocan, quedan la leyenda y el tooltip)
  if (W >= 480 && finales.length && (finales.length < 2 || Math.abs(finales[0].py - finales[1].py) >= 16)) {
    for (const f of finales) {
      const t = svg('text', { class: 'etq-fin', x: x(evo.length - 1) + 10, y: f.py + 4 });
      t.textContent = `${f.s.nombre} ${etiquetaEje(f.v, 0)}`;
      root.append(t);
    }
  }

  // Capa de interacción: la cruz encuentra el mes más cercano
  const cruz = svg('line', { class: 'cruz', y1: m.top, y2: m.top + ih, visibility: 'hidden' });
  const marcas = series.map((s) => svg('circle', { class: 'punto', r: 4.5, fill: s.color, visibility: 'hidden' }));
  root.append(cruz, ...marcas);
  const hit = svg('rect', { x: m.left - 12, y: m.top, width: iw + 24, height: ih, fill: 'transparent' });
  root.append(hit);

  const mostrar = (i, cx, cy) => {
    const d = evo[i];
    cruz.setAttribute('x1', x(i)); cruz.setAttribute('x2', x(i)); cruz.setAttribute('visibility', 'visible');
    series.forEach((s, k) => {
      const v = valor(d, s.clave);
      if (v === null) { marcas[k].setAttribute('visibility', 'hidden'); return; }
      marcas[k].setAttribute('cx', x(i)); marcas[k].setAttribute('cy', y(v)); marcas[k].setAttribute('visibility', 'visible');
    });
    const sal = valor(d, 'salario');
    const gas = valor(d, 'gastos') ?? 0;
    const filas = series.map((s) => ({ color: s.color, valor: money(valor(d, s.clave)), etiqueta: s.nombre }));
    if (sal !== null) filas.push({ valor: money(Math.abs(sal - gas)), etiqueta: sal - gas >= 0 ? 'Te quedó' : 'Te faltó' });
    mostrarTip(cx, cy, `${MESES_LARGO[d.mes - 1]} ${d.anio}`, filas);
  };
  const ocultar = () => {
    cruz.setAttribute('visibility', 'hidden');
    marcas.forEach((mk) => mk.setAttribute('visibility', 'hidden'));
    ocultarTip();
  };
  hit.addEventListener('pointermove', (e) => {
    if (!evo.length) return;
    const r = root.getBoundingClientRect();
    const px = ((e.clientX - r.left) / r.width) * W;
    const i = Math.max(0, Math.min(evo.length - 1, Math.round(((px - m.left) / (iw || 1)) * (evo.length - 1))));
    mostrar(i, e.clientX, e.clientY);
  });
  hit.addEventListener('pointerleave', ocultar);

  // Teclado: flechas recorren los meses
  cont.tabIndex = 0;
  let foco = evo.length - 1;
  cont.onkeydown = (e) => {
    if (!evo.length || !['ArrowLeft', 'ArrowRight'].includes(e.key)) return;
    e.preventDefault();
    foco = Math.max(0, Math.min(evo.length - 1, foco + (e.key === 'ArrowRight' ? 1 : -1)));
    const r = root.getBoundingClientRect();
    mostrar(foco, r.left + (x(foco) / W) * r.width, r.top + r.height * 0.3);
  };
  cont.onblur = ocultar;

  cont.replaceChildren(root);

  // Vista de tabla (los valores nunca dependen solo del hover)
  $('#tabla-evolucion tbody').replaceChildren(...evo.map((d) => {
    const sal = valor(d, 'salario');
    const gas = valor(d, 'gastos') ?? 0;
    const dif = sal === null ? null : sal - gas;
    return el('tr', {},
      el('td', {}, `${MESES_LARGO[d.mes - 1]} ${d.anio}`),
      el('td', { class: 'num' }, money(sal)),
      el('td', { class: 'num' }, money(gas)),
      el('td', { class: 'num' + (dif !== null && dif < 0 ? ' neg' : '') }, money(dif)));
  }));
}

let resizeTimer;
addEventListener('resize', () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => renderEvolucion(estado.evolucion), 150);
});

/* ---------- Tabla de gastos ---------- */
function renderGastos(gastos) {
  $('#gastos-vacio').hidden = gastos.length > 0;
  $('#tabla-gastos').hidden = gastos.length === 0;
  const raizDe = (g) => estado.categorias.find((c) => c.nombre === (g.categoriaPadre || g.categoria));
  $('#tabla-gastos tbody').replaceChildren(...gastos.map((g) => {
    const dot = el('span', { class: 'dot' });
    const raiz = raizDe(g);
    if (raiz) dot.style.background = colorSlot(slotDe(raiz.id));
    return el('tr', {},
      el('td', {}, g.fecha),
      el('td', {}, el('span', { class: 'cat-celda' }, dot,
        g.categoriaPadre ? `${g.categoriaPadre} › ${g.categoria}` : g.categoria)),
      el('td', {}, g.descripcion || ''),
      el('td', { class: 'num' }, money(g.monto)),
      el('td', { class: 'num' }, el('button', {
        class: 'btn btn--ghost', title: 'Eliminar', 'aria-label': 'Eliminar gasto',
        onclick: async () => {
          if (!confirm('¿Eliminar este gasto?')) return;
          try { await api(`/gastos/${g.id}`, { method: 'DELETE' }); toast('Gasto eliminado'); cargarTodo(); }
          catch (e) { toast(e.message, true); }
        },
      }, '✕')));
  }));
}

/* ---------- Metas de ahorro ---------- */
function renderMetas(metas, resumen) {
  const lista = $('#lista-metas');
  if (!metas.length) {
    lista.replaceChildren(el('li', { class: 'muted' }, 'Crea tu primera meta de ahorro.'));
    return;
  }
  lista.replaceChildren(...metas.map((m) => {
    const p = Math.max(0, Math.min(m.ahorrado / m.objetivo, 1));
    const falta = Math.max(m.objetivo - m.ahorrado, 0);
    let ritmo = '';
    if (m.fechaObjetivo && falta > 0) {
      const hoy = new Date();
      const fin = new Date(m.fechaObjetivo + 'T00:00:00');
      const meses = Math.max(1, (fin.getFullYear() - hoy.getFullYear()) * 12 + fin.getMonth() - hoy.getMonth());
      ritmo = ` · Ahorra ${money(falta / meses)}/mes hasta ${m.fechaObjetivo}`;
    }
    const fill = el('div', { class: 'medidor__fill' });
    fill.style.width = `${p * 100}%`;
    const input = el('input', { type: 'number', step: '0.01', placeholder: 'Monto', 'aria-label': `Aporte a ${m.nombre}` });
    if (resumen.disponible > 0) input.placeholder = `Disp. ${money(resumen.disponible)}`;

    return el('li', { class: 'meta' },
      el('div', { class: 'meta__top' },
        el('strong', {}, m.nombre),
        el('span', { class: 'meta__pct' }, pct(p))),
      el('div', { class: 'medidor' + (p >= 1 ? ' ok' : ''), role: 'img', 'aria-label': `${m.nombre}: ${pct(p)}` }, fill),
      el('p', { class: 'muted' }, `${money(m.ahorrado)} de ${money(m.objetivo)}`),
      el('p', { class: 'muted' }, p >= 1 ? '✓ ¡Meta cumplida!' : `Faltan ${money(falta)}${ritmo}`),
      el('div', { class: 'meta__acciones' },
        input,
        el('button', { class: 'btn btn--sm', onclick: async () => {
          if (!input.value) return;
          try {
            await api(`/metas/${m.id}/aportes`, { method: 'POST', body: { monto: input.value } });
            toast(Number(input.value) < 0 ? 'Retiro registrado' : 'Aporte registrado');
            cargarTodo();
          } catch (e) { toast(e.message, true); }
        } }, 'Aportar'),
        el('button', { class: 'btn btn--ghost', 'aria-label': `Eliminar meta ${m.nombre}`, onclick: async () => {
          if (!confirm(`¿Eliminar la meta "${m.nombre}"?`)) return;
          try { await api(`/metas/${m.id}`, { method: 'DELETE' }); cargarTodo(); }
          catch (e) { toast(e.message, true); }
        } }, '✕')));
  }));
}

/* ---------- Categorías ---------- */
function renderCategorias() {
  const borrar = (id, nombre) => async () => {
    if (!confirm(`¿Ocultar "${nombre}"? Los gastos ya registrados se conservan.`)) return;
    try { await api(`/categorias/${id}`, { method: 'DELETE' }); await cargarCategorias(); cargarTodo(); }
    catch (e) { toast(e.message, true); }
  };
  $('#lista-categorias').replaceChildren(...estado.categorias.map((c) => {
    const dot = el('span', { class: 'dot' });
    dot.style.background = colorSlot(slotDe(c.id));
    return el('li', { class: 'cat' },
      el('span', { class: 'cat__nombre' }, dot, c.nombre),
      el('button', { class: 'btn btn--ghost', 'aria-label': `Eliminar ${c.nombre}`, onclick: borrar(c.id, c.nombre) }, '✕'),
      c.subcategorias.length ? el('div', { class: 'cat__subs' },
        ...c.subcategorias.map((s) => el('span', { class: 'chip' }, s.nombre,
          el('button', { class: 'btn btn--ghost', 'aria-label': `Eliminar ${s.nombre}`, onclick: borrar(s.id, s.nombre) }, '✕'))))
        : null);
  }));
}

/* ---------- Score crediticio estimado ---------- */
const TIPOS_DEUDA = {
  tarjeta: 'Tarjeta de crédito', personal: 'Préstamo personal', vehicular: 'Crédito vehicular',
  hipotecario: 'Crédito hipotecario', otro: 'Otro',
};

/** Se carga aparte: si falta el script SQL 04, el resto de la página sigue funcionando. */
async function cargarCredito() {
  const qs = periodoQS();
  try {
    const datos = await api('/credito?' + qs);
    if (qs !== periodoQS()) return; // el usuario ya cambió de mes
    $('#score-error').hidden = true;
    $('#score-contenido').hidden = false;
    renderCredito(datos);
  } catch (e) {
    $('#score-contenido').hidden = true;
    $('#score-error').hidden = false;
    $('#score-error').textContent = `Score crediticio no disponible. ${e.message}`;
  }
}

function renderCredito({ perfil, deudas, salarioReferencia: sal, estimacion: e }) {
  const listo = e.estado === 'ok';
  const clase = listo ? { alto: 'ok', medio: 'aviso', bajo: 'peligro' }[e.nivel.id] : '';
  $('#score-valor').textContent = listo ? e.puntaje : '—';
  $('#score-nivel').className = `chip-estado ${clase}`;
  $('#score-nivel').hidden = !listo;
  $('#score-nivel').textContent = listo ? `Nivel ${e.nivel.texto.toLowerCase()}` : '';
  $('#score-medidor').className = `medidor medidor--hero ${clase}`;
  $('#score-medidor').setAttribute('aria-label', listo ? `Score estimado: ${e.puntaje} de 100` : 'Sin score estimado');
  $('#score-fill').style.width = `${listo ? e.puntaje : 0}%`;

  const notas = [];
  if (e.estado === 'incompleto') notas.push('Completa «Tu historial crediticio» para ver tu estimación.');
  if (e.estado === 'sin_historial') notas.push('Aún no tienes créditos registrados, así que no hay historial que puntuar.');
  if (e.topeAplicado) notas.push(`Tu atraso reciente limita el puntaje a un máximo de ${e.topeAplicado}.`);
  if (e.faltantes?.length) notas.push(`Estimación parcial. Faltan datos de: ${e.faltantes.join(', ').toLowerCase()}.`);
  $('#score-nota').textContent = notas.join(' ');
  $('#score-nota').hidden = !notas.length;

  const real = $('#score-real');
  real.hidden = perfil?.scoreReal === null || perfil?.scoreReal === undefined;
  if (!real.hidden) {
    real.replaceChildren('Score real: ', el('strong', {}, perfil.scoreReal),
      ` en ${perfil.scoreRealCentral}, ${perfil.scoreRealFecha}. Usa otra escala: no se compara con el estimado.`);
  }

  $('#score-consejos').replaceChildren(...(e.recomendaciones.length
    ? e.recomendaciones.map((r) => el('li', {}, el('strong', {}, r.titulo), el('span', {}, r.detalle)))
    : [el('li', { class: 'muted' }, 'Las recomendaciones aparecerán con tu estimación.')]));

  // Factores (o solo los dos indicadores, si todavía no hay puntaje)
  $('#score-ingreso').textContent = sal
    ? `Calculado con tu salario de ${MESES_LARGO[sal.mes - 1]} ${sal.anio}: ${money(sal.monto)}.`
    : 'Registra tu salario para calcular la carga de deuda.';
  const i = e.indicadores;
  const factores = listo ? e.factores : [
    { nombre: 'Uso de tarjetas', ratio: i.utilizacion, detalle: i.utilizacion === null ? 'Agrega una tarjeta para calcularlo' : `${pct(i.utilizacion)} de tu línea (ideal: menos de 30%)` },
    { nombre: 'Carga de deuda', ratio: i.carga, detalle: i.carga === null ? 'Falta tu salario' : `${pct(i.carga)} de tu ingreso va a cuotas (ideal: menos de 30 a 35%)` },
  ];
  $('#score-factores').replaceChildren(...factores.map((f) => {
    const conPuntos = f.puntos !== null && f.puntos !== undefined;
    const lleno = conPuntos ? f.puntos / f.maximo : 0;
    const fill = el('div', { class: 'medidor__fill' });
    fill.style.width = `${lleno * 100}%`;
    const puntos = conPuntos ? `${Math.round(f.puntos)} de ${Math.round(f.maximo)} pts` : '';
    return el('li', { class: 'factor' },
      el('div', { class: 'factor__top' }, el('strong', {}, f.nombre), el('span', {}, puntos)),
      conPuntos ? el('div', { class: `medidor ${f.nivel}`, role: 'img', 'aria-label': `${f.nombre}: ${puntos}` }, fill) : null,
      el('p', { class: 'muted' }, f.detalle));
  }), ...(deudas.length ? [el('li', { class: 'factor factor--total' },
    el('div', { class: 'factor__top' }, el('strong', {}, 'Deuda total'), el('span', {}, money(i.deudaTotal))),
    el('div', { class: 'factor__top' }, el('strong', {}, 'Cuotas al mes'), el('span', {}, money(i.cuotas))))] : []));

  renderDeudas(deudas);

  // No pisar lo que el usuario está escribiendo y aún no guardó
  const fp = $('#form-perfil');
  if (!fp.dataset.editado) {
    fp.peorAtraso.value = perfil?.peorAtraso ?? '';
    fp.primerCredito.value = perfil?.primerCredito?.slice(0, 7) ?? '';
    fp.solicitudes6m.value = perfil?.solicitudes6m ?? 0;
  }
  const fr = $('#form-score-real');
  if (!fr.dataset.editado) {
    fr.score.value = perfil?.scoreReal ?? '';
    if (perfil?.scoreRealCentral) fr.central.value = perfil.scoreRealCentral;
    fr.fecha.value = perfil?.scoreRealFecha ?? hoyISO();
  }
}

function renderDeudas(deudas) {
  if (!deudas.length) {
    $('#lista-deudas').replaceChildren(el('li', { class: 'muted' }, 'Sin deudas registradas. Agrega también las tarjetas que tengas con saldo 0.'));
    return;
  }
  $('#lista-deudas').replaceChildren(...deudas.map((d) => {
    const campo = (clave, etiqueta, min) => {
      const input = el('input', { type: 'number', min, step: '0.01', required: '', value: d[clave], 'aria-label': `${etiqueta} de ${d.nombre}` });
      input.addEventListener('change', async () => {
        if (!input.reportValidity()) return;
        try {
          await api(`/deudas/${d.id}`, { method: 'PUT', body: { ...d, [clave]: input.value } });
          d[clave] = input.value;
          toast('Deuda actualizada');
        } catch (e) { toast(e.message, true); }
        cargarCredito();
      });
      return el('label', {}, etiqueta, input);
    };
    const uso = d.tipo === 'tarjeta' ? d.saldo / d.linea : null;
    const nivel = uso === null ? '' : uso >= 0.75 ? 'peligro' : uso > 0.3 ? 'aviso' : 'ok';
    return el('li', { class: 'deuda' },
      el('div', { class: 'deuda__top' },
        el('span', {}, el('strong', {}, d.nombre), el('span', { class: 'muted' }, ` ${TIPOS_DEUDA[d.tipo]}`)),
        uso === null ? null : el('span', { class: `chip-estado ${nivel}` }, `${pct(uso)} usado`),
        el('button', {
          type: 'button', class: 'btn btn--ghost', 'aria-label': `Eliminar deuda ${d.nombre}`, onclick: async () => {
            if (!confirm(`¿Eliminar "${d.nombre}"?`)) return;
            try { await api(`/deudas/${d.id}`, { method: 'DELETE' }); toast('Deuda eliminada'); cargarCredito(); }
            catch (e) { toast(e.message, true); }
          },
        }, '✕')),
      el('div', { class: 'deuda__campos' },
        campo('saldo', 'Saldo S/', '0'),
        d.tipo === 'tarjeta' ? campo('linea', 'Línea S/', '0.01') : null,
        campo('pagoMensual', 'Pago al mes S/', '0')));
  }));
}

/* ---------- Eventos ---------- */
function hoyISO() {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}

function fijarPeriodo(valor) {
  const [a, m] = valor.split('-').map(Number);
  estado.anio = a;
  estado.mes = m;
  const fecha = $('#form-gasto [name=fecha]');
  // Si el mes elegido es el actual, fecha = hoy; si no, el día 1 de ese mes
  fecha.value = hoyISO().startsWith(valor) ? hoyISO() : `${valor}-01`;
}

$('#periodo').addEventListener('change', (e) => {
  if (!e.target.value) return;
  fijarPeriodo(e.target.value);
  cargarTodo();
});

$('#form-salario').addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    await api('/salario', { method: 'PUT', body: { anio: estado.anio, mes: estado.mes, monto: $('#salario').value } });
    toast('Salario guardado');
    cargarTodo();
  } catch (err) { toast(err.message, true); }
});

$('#form-gasto').addEventListener('submit', async (e) => {
  e.preventDefault();
  const form = e.target;
  try {
    await api('/gastos', { method: 'POST', body: formData(form) });
    toast('Gasto registrado');
    form.monto.value = '';
    form.descripcion.value = '';
    form.monto.focus();
    cargarTodo();
  } catch (err) { toast(err.message, true); }
});

$('#form-meta').addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    await api('/metas', { method: 'POST', body: formData(e.target) });
    e.target.reset();
    toast('Meta creada');
    cargarTodo();
  } catch (err) { toast(err.message, true); }
});

$('#form-categoria').addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    await api('/categorias', { method: 'POST', body: formData(e.target) });
    e.target.reset();
    toast('Categoría agregada');
    await cargarCategorias();
    cargarTodo();
  } catch (err) { toast(err.message, true); }
});

/* Score crediticio */
$('#sel-tipo-deuda').append(...Object.entries(TIPOS_DEUDA).map(([valor, texto]) => el('option', { value: valor }, texto)));
function ajustarCampoLinea() {
  const esTarjeta = $('#sel-tipo-deuda').value === 'tarjeta';
  $('#campo-linea').hidden = !esTarjeta;
  $('#campo-linea input').disabled = !esTarjeta;
}
$('#sel-tipo-deuda').addEventListener('change', ajustarCampoLinea);

$('#form-deuda').addEventListener('submit', async (e) => {
  e.preventDefault();
  const form = e.target;
  try {
    await api('/deudas', { method: 'POST', body: formData(form) });
    form.reset();
    ajustarCampoLinea();
    toast('Deuda agregada');
    cargarCredito();
  } catch (err) { toast(err.message, true); }
});

for (const [sel, ruta, aviso] of [
  ['#form-perfil', '/credito/perfil', 'Historial guardado'],
  ['#form-score-real', '/credito/score-real', 'Score real actualizado'],
]) {
  const form = $(sel);
  form.addEventListener('input', () => { form.dataset.editado = '1'; });
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await api(ruta, { method: 'PUT', body: formData(form) });
      delete form.dataset.editado;
      toast(aviso);
      cargarCredito();
    } catch (err) { toast(err.message, true); }
  });
}

/* ---------- Inicio ---------- */
(async function init() {
  const actual = hoyISO().slice(0, 7);
  $('#periodo').value = actual;
  fijarPeriodo(actual);
  try {
    await cargarCategorias();
  } catch (e) {
    toast('No se pudo conectar con el servidor/base de datos.', true);
    return;
  }
  cargarTodo();
})();
