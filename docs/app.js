const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtNum = (n) => Number(n || 0).toLocaleString('es-CO', { maximumFractionDigits: 3 });
const fmtMoney = (n) => Number(n || 0).toLocaleString('es-CO', { style: 'currency', currency: 'COP', maximumFractionDigits: 0 });
const TYPE_LABEL = { entrada: 'Entrada', salida: 'Salida', ajuste: 'Ajuste' };

let products = [];
let movType = 'salida';
let photoReading = false;

async function api(path, opts = {}) {
  const res = await fetch(path, { headers: { 'Content-Type': 'application/json' }, ...opts, body: opts.body ? JSON.stringify(opts.body) : undefined });
  if (res.status === 401 && path !== '/api/login') { showLogin(); throw new Error('No autenticado'); }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Error');
  return data;
}

function localDate(d = new Date()) {
  const off = d.getTimezoneOffset() * 60000;
  return new Date(d - off).toISOString();
}
const today = () => localDate().slice(0, 10);

// ---------- Login ----------
function showLogin() { $('#login').classList.remove('hidden'); $('#app').classList.add('hidden'); }
function showApp() { $('#login').classList.add('hidden'); $('#app').classList.remove('hidden'); }

$('#loginForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  $('#loginError').textContent = '';
  try {
    await api('/api/login', { method: 'POST', body: { password: e.target.password.value } });
    e.target.reset();
    start();
  } catch (err) { $('#loginError').textContent = err.message; }
});

// ---------- Pestañas ----------
function openTab(name) {
  $$('header nav button').forEach((b) => b.classList.toggle('active', b.dataset.tab === name));
  $$('main > section').forEach((s) => s.classList.toggle('hidden', s.id !== 'tab-' + name));
  if (name === 'inicio') loadHome();
  if (name === 'movimiento') loadRecent();
  if (name === 'productos') renderProducts();
  if (name === 'reporte') loadReport();
  if (name === 'traspasos') loadTransfers();
  if (name === 'conteo') loadCounts();
}
$$('header nav button').forEach((b) => b.addEventListener('click', () => { openTab(b.dataset.tab); navPush({ tab: b.dataset.tab }); }));

// ---------- Botón / gesto de atrás del celular ----------
function navPush(state) {
  const cur = history.state || {};
  if (cur.tab === state.tab && !!cur.form === !!state.form && cur.dialog === state.dialog && !state.dialog) return;
  history.pushState({ ...state, tab: state.tab || cur.tab || 'inicio' }, '');
}
history.replaceState({ tab: 'inicio', root: true }, '', location.pathname + location.search);
// Cada diálogo que se abre deja un paso en el historial; al cerrarlo a mano se quita ese paso
const _showModal = HTMLDialogElement.prototype.showModal;
HTMLDialogElement.prototype.showModal = function () {
  const r = _showModal.apply(this, arguments);
  if (this.id) {
    navPush({ dialog: this.id });
    if (!this.dataset.navHooked) {
      this.dataset.navHooked = '1';
      this.addEventListener('close', () => { if (history.state && history.state.dialog === this.id) history.replaceState({ tab: history.state.tab || 'inicio' }, ''); });
    }
  }
  return r;
};
window.addEventListener('popstate', (e) => {
  const open = [...document.querySelectorAll('dialog')].filter((d) => d.open);
  if (open.length) { open.forEach((d) => d.close()); return; }
  const st = e.state || { tab: 'inicio' };
  if (st.tab === 'privado') return;
  if (!$('#trForm').classList.contains('hidden')) { closeTransferForm(); openTab(st.tab || 'inicio'); return; }
  const priv = $('#tab-privado') && !$('#tab-privado').classList.contains('hidden');
  if (priv || st.tab) openTab(st.tab || 'inicio');
});
// Si el celular devuelve la app desde la memoria (atrás), recarga para que no quede en blanco
window.addEventListener('pageshow', (e) => { if (e.persisted) location.reload(); });

// ---------- Datos ----------
async function loadProducts() {
  products = await api('/api/products');
  $('#productList').innerHTML = products.map((p) => `<option value="${esc(productLabel(p))}">`).join('');
  const cats = [...new Set(products.map((p) => p.category).filter(Boolean))];
  $('#categoryList').innerHTML = cats.map((c) => `<option value="${esc(c)}">`).join('');
}
// Clave tolerante para nombres: sin tildes ni mayúsculas, sin "de/la/el...", sin plurales y sin importar el orden
const STOP_WORDS = new Set(['de', 'del', 'la', 'las', 'el', 'los', 'y', 'con', 'en', 'al', 'x']);
const nameTokens = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
  .replace(/[^a-z0-9/]+/g, ' ').split(' ').filter((w) => w && !STOP_WORDS.has(w))
  .map((w) => { if (w.length > 3) w = w.replace(/s$/, ''); if (w.length > 3) w = w.replace(/e$/, ''); return w.replace(/(.)\1+/g, '$1'); });
const nameKey = (s) => nameTokens(s).sort().join(' ');
const productLabel = (p) => p.name;
// Productos parecidos a lo escrito: primero los que tienen todas las palabras, luego los que tienen alguna
function searchProducts(label) {
  const q = nameTokens(label);
  if (!q.length) return [];
  const scored = products.map((p) => {
    const t = nameTokens(p.name + ' ' + (p.sku || ''));
    const hits = q.filter((w) => t.some((x) => x === w || x.startsWith(w) || (w.length > 3 && x.includes(w)))).length;
    return { p, hits, all: hits === q.length };
  }).filter((r) => r.hits > 0);
  scored.sort((a, b) => b.all - a.all || b.hits - a.hits || a.p.name.length - b.p.name.length);
  return scored.map((r) => r.p);
}
function findProduct(label) {
  label = String(label || '').trim();
  if (!label) return null;
  const exact = products.find((p) => productLabel(p) === label || (p.sku && p.sku.toLowerCase() === label.toLowerCase()));
  if (exact) return exact;
  const k = nameKey(label);
  const same = products.filter((p) => nameKey(p.name) === k);
  if (same.length === 1) return same[0];
  // Si solo un producto tiene todas las palabras escritas, es ese
  const q = nameTokens(label);
  const all = products.filter((p) => { const t = nameTokens(p.name); return q.every((w) => t.some((x) => x === w || x.startsWith(w))); });
  return all.length === 1 ? all[0] : null;
}

function movTable(rows, { withDelete = false, withDate = true } = {}) {
  if (!rows.length) return '<p class="empty">Sin movimientos.</p>';
  const when = (m) => {
    if (!withDate) return m.time;
    return m.day === today() ? 'Hoy ' + m.time : new Date(m.day + 'T12:00:00').toLocaleDateString('es-CO', { day: 'numeric', month: 'short' }) + ' · ' + m.time;
  };
  return `<ul class="list mov-list">${rows.map((m) => {
    const value = m.unit_price != null && m.type !== 'ajuste' && m.unit_price > 0 ? fmtMoney(m.quantity * m.unit_price) : '';
    return `<li>
      <span class="dot ${m.type}" title="${TYPE_LABEL[m.type]}"></span>
      <div class="grow"><span>${esc(m.product_name)}</span><small>${esc(when(m))}${m.note ? ' · ' + esc(m.note) : ''}</small></div>
      <div class="right"><strong class="${m.type}">${m.type === 'salida' || m.quantity < 0 ? '−' : '+'}${fmtNum(Math.abs(m.quantity))} ${esc(m.unit)}</strong>${value ? `<small>${value}</small>` : ''}</div>
      ${withDelete ? `<button class="small link" data-del-mov="${m.id}" aria-label="Borrar movimiento">✕</button>` : ''}
    </li>`;
  }).join('')}</ul>`;
}

document.addEventListener('click', async (e) => {
  const id = e.target.dataset && e.target.dataset.delMov;
  if (!id) return;
  if (!confirm('¿Borrar este movimiento? El stock se recalculará.')) return;
  await api('/api/movements/' + id, { method: 'DELETE' });
  await loadProducts();
  loadRecent(); loadHome();
});

// Si una lista se pide dos veces seguidas, solo se pinta la respuesta más nueva
const seqs = {};
const seq = (k) => (seqs[k] = (seqs[k] || 0) + 1);
const stale = (k, n) => seqs[k] !== n;

// ---------- Inicio ----------
async function loadHome() {
  const nH = seq('home');
  loadSeven();
  loadDrafts();
  await loadProducts();
  const month = today().slice(0, 7);
  const [rep, todayMovs] = await Promise.all([
    api('/api/report?month=' + month),
    api(`/api/movements?from=${today()}&to=${today()}`),
  ]);
  if (stale('home', nH)) return;
  const value = products.reduce((s, p) => s + Math.max(p.stock, 0) * Number(p.sale_price || 0), 0);
  const units = products.reduce((s, p) => s + Math.max(p.stock, 0), 0);
  $('#stats').innerHTML = [
    ['Productos', fmtNum(products.length)],
    ['Unidades en inventario', fmtNum(units)],
    ['Ventas del mes', fmtMoney(rep.totals.ventas_valor)],
    ['Inventario a precio de venta', fmtMoney(value)],
  ].map(([l, v]) => `<div class="stat"><div class="label">${l}</div><div class="value">${v}</div></div>`).join('');
  $('#todayMovs').innerHTML = movTable(todayMovs);
  const cnts = await api('/api/counts');
  if (stale('home', nH)) return;
  $('#lastCountCard').classList.toggle('hidden', !cnts.length);
  if (cnts.length) { countsCache = cnts; $('#lastCount').innerHTML = countItems(cnts.slice(0, 1)); }
}

// ---------- Registrar movimiento ----------
$$('#movType button').forEach((b) => b.addEventListener('click', () => {
  movType = b.dataset.type;
  $$('#movType button').forEach((x) => x.classList.toggle('active', x === b));
  $('#ajusteHint').classList.toggle('hidden', movType !== 'ajuste');
  updateStockHint();
}));
function updateStockHint() {
  const p = findProduct($('#movProductInput').value);
  const priceInput = $('#movForm').unit_price;
  if (!p) { $('#movStockHint').textContent = ''; priceInput.placeholder = 'Automático'; return; }
  $('#movStockHint').textContent = `Stock actual: ${fmtNum(p.stock)} ${p.unit}`;
  priceInput.placeholder = movType === 'salida' ? `Venta: ${fmtMoney(p.sale_price)}` : movType === 'entrada' ? `Costo: ${fmtMoney(p.cost_price)}` : '';
}
$('#movProductInput').addEventListener('input', updateStockHint);

let movSaving = false;
$('#movForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  if (movSaving) return;
  movSaving = true; setTimeout(() => { movSaving = false; }, 800);
  const f = e.target;
  $('#movError').textContent = ''; $('#movOk').textContent = '';
  const p = findProduct($('#movProductInput').value);
  if (!p) { $('#movError').textContent = 'Elige un producto de la lista'; return; }
  const body = {
    product_id: p.id, type: movType, quantity: f.quantity.value, unit_price: f.unit_price.value,
    note: f.note.value, occurred_at: f.occurred_at.value ? new Date(f.occurred_at.value).toISOString() : null,
  };
  try {
    await api('/api/movements', { method: 'POST', body });
  } catch (err) {
    if (err.message.startsWith('Stock insuficiente') && confirm(err.message + '. ¿Registrar de todas formas?')) {
      await api('/api/movements', { method: 'POST', body: { ...body, force: true } });
    } else { $('#movError').textContent = err.message; return; }
  }
  $('#movOk').textContent = `Guardado: ${TYPE_LABEL[movType]} de ${fmtNum(body.quantity)} ${p.unit} de ${p.name}`;
  f.quantity.value = ''; f.unit_price.value = ''; f.note.value = ''; $('#movProductInput').value = '';
  $('#movStockHint').textContent = '';
  await loadProducts();
  loadRecent();
  $('#movProductInput').focus();
});

async function loadRecent() {
  const nR = seq('recent');
  const rows = await api('/api/movements?limit=30');
  if (stale('recent', nR)) return;
  $('#recentMovs').innerHTML = movTable(rows, { withDelete: true });
}

// ---------- Productos ----------
function renderProducts() {
  const q = $('#productSearch').value.trim().toLowerCase();
  const list = products.filter((p) => !q || [p.name, p.sku, p.category].some((v) => v && v.toLowerCase().includes(q)));
  const noPrice = products.filter((p) => !Number(p.sale_price)).length;
  $('#noPriceWarn').classList.toggle('hidden', !noPrice);
  $('#noPriceWarn').textContent = `${noPrice} ${noPrice === 1 ? 'producto no tiene' : 'productos no tienen'} precio de venta. Toca cada uno para ponérselo.`;
  if (!list.length) {
    $('#productTable').innerHTML = `<div class="card"><p class="empty">${q ? 'No encontré productos con esa búsqueda.' : 'No hay productos. Crea el primero con “+ Nuevo producto”.'}</p></div>`;
    return;
  }
  const groups = new Map();
  for (const p of list) {
    const c = p.category || 'Sin categoría';
    if (!groups.has(c)) groups.set(c, []);
    groups.get(c).push(p);
  }
  const ORDER = ['Bebidas', 'Gaseosas', 'Aguas', 'Cervezas', 'Cervezas y licores', 'Lácteos', 'Quesos', 'Frutas', 'Panadería', 'Comidas', 'Mecato', 'Insumos'];
  const rank = (c) => (c === 'Sin categoría' ? 999 : ORDER.includes(c) ? ORDER.indexOf(c) : 100);
  const sortKey = (p) => p.name.toLowerCase().replace('media porción', '~');
  const sorted = [...groups.entries()].sort((a, b) => rank(a[0]) - rank(b[0]) || a[0].localeCompare(b[0]));
  for (const [, ps] of sorted) ps.sort((x, y) => sortKey(x).localeCompare(sortKey(y)));
  $('#productTable').innerHTML = sorted.map(([cat, ps]) => `<div class="card">
    <h2>${esc(cat)} <span class="count">${ps.length}</span></h2>
    <ul class="list prod-list">${ps.map((p) => {
      const low = Number(p.min_stock) > 0 && p.stock <= Number(p.min_stock);
      return `<li data-edit="${p.id}" tabindex="0" role="button">
        <div class="grow"><span>${esc(p.name)}</span><small>${Number(p.sale_price) ? fmtMoney(p.sale_price) : '<span class="pos">Sin precio</span>'}</small></div>
        <strong class="${low ? 'low' : ''}">${fmtNum(p.stock)} ${esc(p.unit)}</strong>
        <span class="chev">›</span></li>`;
    }).join('')}</ul></div>`).join('');
}
$('#productSearch').addEventListener('input', renderProducts);
$('#productTable').addEventListener('click', (e) => {
  const li = e.target.closest('[data-edit]');
  if (li) openProduct(products.find((p) => String(p.id) === li.dataset.edit));
});
$('#productTable').addEventListener('keydown', (e) => {
  const li = e.target.closest('[data-edit]');
  if (li && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); openProduct(products.find((p) => String(p.id) === li.dataset.edit)); }
});
$('#newProduct').addEventListener('click', () => openProduct(null));
$('#cancelProduct').addEventListener('click', () => $('#productDialog').close());

function openProduct(p) {
  const f = $('#productForm');
  f.reset();
  $('#productError').textContent = '';
  $('#productDialogTitle').textContent = p ? 'Editar producto' : 'Nuevo producto';
  $('#initialStockLabel').classList.toggle('hidden', !!p);
  $('#mergeFromProduct').classList.toggle('hidden', !p);
  f.id.value = p ? p.id : '';
  for (const k of ['name', 'sku', 'category', 'unit', 'min_stock', 'cost_price', 'sale_price']) if (p) f[k].value = p[k] ?? '';
  $('#productDialog').showModal();
  f.name.focus();
}
$('#productForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.target;
  const body = Object.fromEntries(new FormData(f));
  try {
    if (body.id) await api('/api/products/' + body.id, { method: 'PUT', body });
    else await api('/api/products', { method: 'POST', body });
    $('#productDialog').close();
    await loadProducts();
    renderProducts();
  } catch (err) { $('#productError').textContent = err.message; }
});

// ---------- Reporte mensual ----------
$('#reportMonth').addEventListener('change', loadReport);
// Secciones del reporte que se pliegan; se recuerda cuáles dejaste abiertas
for (const d of $$('details.fold')) {
  try { const v = localStorage.getItem('fold-' + d.dataset.fold); if (v !== null) d.open = v === '1'; } catch { /* sin almacenamiento */ }
  d.addEventListener('toggle', () => { try { localStorage.setItem('fold-' + d.dataset.fold, d.open ? '1' : '0'); } catch { /* sin almacenamiento */ } });
}
let lastReport = null;
// Guarda el resumen por producto como archivo para Excel (separado por punto y coma, con tildes)
$('#summaryCsv').addEventListener('click', () => {
  if (!lastReport) return;
  const { month, rep } = lastReport;
  const cell = (v) => { const s = v == null ? '' : String(v); return /[";\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const num = (v) => String(Math.round((Number(v) || 0) * 1000) / 1000).replace('.', ',');
  const lines = ['Producto;Unidad;Inicial;Entradas;Salidas;Ajustes;Final'];
  for (const p of rep.products) lines.push([cell(p.name), cell(p.unit), num(p.inicial), num(p.entradas), num(p.salidas), num(p.ajustes), num(p.final)].join(';'));
  const blob = new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = `resumen-productos-${month}.csv`;
  document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
});

async function loadReport() {
  const month = $('#reportMonth').value || today().slice(0, 7);
  $('#reportMonth').value = month;
  $('#csvLink').href = '/api/report.csv?month=' + month;
  const rep = await api('/api/report?month=' + month);
  lastReport = { month, rep };
  $('#reportProductsMeta').textContent = rep.products.length ? `${rep.products.length} productos` : '';
  const t = rep.totals;
  $('#reportStats').innerHTML = [
    ['Movimientos', fmtNum(t.movimientos)],
    ['Unidades entradas', fmtNum(t.entradas)],
    ['Unidades salidas', fmtNum(t.salidas)],
    ['Compras', fmtMoney(t.compras_valor)],
    ['Ventas', fmtMoney(t.ventas_valor)],
  ].map(([l, v]) => `<div class="stat"><div class="label">${l}</div><div class="value">${v}</div></div>`).join('');

  $('#reportDays').innerHTML = rep.days.length ? rep.days.map((d) => {
    const date = new Date(d.day + 'T12:00:00').toLocaleDateString('es-CO', { weekday: 'long', day: 'numeric', month: 'long' });
    return `<details class="day"><summary><strong>${esc(date)}</strong>
      <span class="chip">${d.movements.length} mov.</span>
      <span class="chip">Entradas ${fmtNum(d.entradas)}</span>
      <span class="chip">Salidas ${fmtNum(d.salidas)}</span>
      <span class="chip">Ventas ${fmtMoney(d.ventas_valor)}</span></summary>
      ${movTable(d.movements, { withDate: false })}</details>`;
  }).join('') : '<p class="empty">No hubo movimientos este mes.</p>';

  const cnts = await api('/api/counts?month=' + month);
  countsCache = countsCache.filter((c) => !cnts.some((x) => x.id === c.id)).concat(cnts);
  $('#reportClosings').innerHTML = cnts.length ? countItems(cnts) : '<p class="empty">No hubo conteos este mes.</p>';
  const trs = await api('/api/transfers?month=' + month);
  $('#reportTransfers').innerHTML = transferCards(trs, false);

  $('#reportProducts').innerHTML = rep.products.length ? `<div class="table-wrap"><table><thead><tr>
    <th>Producto</th><th class="num">Inicial</th><th class="num">Entradas</th><th class="num">Salidas</th><th class="num">Ajustes</th><th class="num">Final</th>
  </tr></thead><tbody>${rep.products.map((p) => `<tr><td>${esc(p.name)}</td>
    <td class="num">${fmtNum(p.inicial)}</td><td class="num">${fmtNum(p.entradas)}</td><td class="num">${fmtNum(p.salidas)}</td>
    <td class="num">${fmtNum(p.ajustes)}</td><td class="num"><strong>${fmtNum(p.final)}</strong> ${esc(p.unit)}</td></tr>`).join('')}</tbody></table></div>`
    : '<p class="empty">Sin datos.</p>';
}

// ---------- Traspasos ----------
let trPhotoData = null;
let trDir = 'entrada';
let trFilter = '';
const DIR_HINT = {
  entrada: 'Llega a tu punto: lo entregado suma al inventario y las devoluciones restan.',
  salida: 'Sale de tu punto: lo entregado resta del inventario y lo que te devuelvan vuelve a sumar.',
};
// Tu punto de venta (se recuerda el último que usaste de tu lado)
const myPoint = () => { try { return localStorage.getItem('mi-punto') || 'Tennis'; } catch { return 'Tennis'; } };
let trEditing = null;
// Puntos del club: se tocan en vez de escribirlos
const CLUB_POINTS = ['Terraza del Parque', 'Terraza del Lago', 'Hoyo 9', 'Fútbol', 'Punto Verde', 'Billares', 'Piscina', 'Turcos caballeros', 'Turcos damas', 'Refugio de golf', 'Eventos'];
function renderPoints() {
  const f = $('#trForm');
  const field = trDir === 'salida' ? f.to_location : f.from_location;
  $('#trPoints').innerHTML = `<span class="hint">${trDir === 'salida' ? 'Para' : 'De'}:</span>` + CLUB_POINTS.map((p) =>
    `<button type="button" class="pt${field.value === p ? ' on' : ''}" data-point="${esc(p)}">${esc(p)}</button>`).join('');
}
$('#trPoints').addEventListener('click', (e) => {
  const b = e.target.closest('[data-point]'); if (!b) return;
  const f = $('#trForm');
  (trDir === 'salida' ? f.to_location : f.from_location).value = b.dataset.point;
  (trDir === 'salida' ? f.from_location : f.to_location).value ||= myPoint();
  renderPoints();
});
['from_location', 'to_location'].forEach((n) => $('#trForm')[n].addEventListener('input', renderPoints));

function setTrDir(d) {
  const f = $('#trForm');
  const own = myPoint();
  if (d !== trDir) {
    // Al cambiar de entrada a salida, tu punto pasa al otro lado
    if (d === 'salida' && f.to_location.value === own && !f.from_location.value) { f.to_location.value = ''; f.from_location.value = own; }
    if (d === 'entrada' && f.from_location.value === own && !f.to_location.value) { f.from_location.value = ''; f.to_location.value = own; }
  }
  trDir = d;
  loadQuick();
  $$('#trDir button').forEach((b) => b.classList.toggle('active', b.dataset.dir === d));
  $('#trDirHint').textContent = DIR_HINT[d];
  $('#trForm').classList.toggle('dir-salida', d === 'salida');
  // Solo las salidas quedan pendientes en SEVEN: las entradas las hace el otro punto
  f.seven_pending.closest('label').classList.toggle('hidden', d !== 'salida');
  if (d !== 'salida') f.seven_pending.checked = false;
  renderPoints();
}
$$('#trDir button').forEach((b) => b.addEventListener('click', () => setTrDir(b.dataset.dir)));
$$('#trFilter button').forEach((b) => b.addEventListener('click', () => {
  trFilter = b.dataset.f;
  $$('#trFilter button').forEach((x) => x.classList.toggle('active', x === b));
  loadTransfers();
}));

const trById = new Map();
const trDate = (t, opts = { weekday: 'short', day: 'numeric', month: 'short' }) => new Date(t.transfer_date + 'T12:00:00').toLocaleDateString('es-CO', opts);
// El punto de venta de una hoja es "el otro lado": a dónde salió o de dónde llegó
const trPlace = (t) => (t.direction === 'salida' ? t.to_location : t.from_location) || 'Sin punto';
const net = (i) => (Number(i.delivered) || 0) - (Number(i.returned) || 0);
function sevenTag(t) {
  if (!t.seven_pending) return '';
  return t.seven_done_at ? '<span class="tag seven-ok">SEVEN ✓</span>' : '<span class="tag seven-pend">Pendiente SEVEN</span>';
}

// Hojas agrupadas por punto de venta, con lo que se ha traspasado en total
function transferCards(list, withDelete = true) {
  if (!list.length) return '<p class="empty">No hay hojas registradas en este mes.</p>';
  list.forEach((t) => trById.set(String(t.id), { ...t, withDelete }));
  const groups = new Map();
  for (const t of list) { const k = trPlace(t); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(t); }
  const sorted = [...groups.entries()].sort((x, y) => y[1].length - x[1].length || x[0].localeCompare(y[0], 'es'));
  return sorted.map(([place, ts]) => {
    const tot = { salida: new Map(), entrada: new Map() };
    for (const t of ts) for (const i of t.items) {
      const m = tot[t.direction === 'salida' ? 'salida' : 'entrada'];
      m.set(i.name || '—', (m.get(i.name || '—') || 0) + net(i));
    }
    const line = (m) => [...m.entries()].filter(([, q]) => q).sort((x, y) => y[1] - x[1]).map(([n, q]) => `<span class="chip"><b>${fmtNum(q)}</b> ${esc(n)}</span>`).join('');
    const pend = ts.filter((t) => t.seven_pending && !t.seven_done_at).length;
    const sal = line(tot.salida), ent = line(tot.entrada);
    return `<details class="tr-group" open><summary>
        <span class="g-name">${esc(place)}</span>
        <span class="g-meta">${ts.length} ${ts.length === 1 ? 'hoja' : 'hojas'}${pend ? ` · <span class="pend">${pend} pendiente${pend === 1 ? '' : 's'} SEVEN</span>` : ''}</span>
      </summary>
      <div class="g-totals">
        ${sal ? `<div><span class="tag dir-salida">Enviado</span><div class="chips">${sal}</div></div>` : ''}
        ${ent ? `<div><span class="tag dir-entrada">Recibido</span><div class="chips">${ent}</div></div>` : ''}
      </div>
      <div class="g-rows">${ts.map((t) => {
        const items = t.items.map((i) => `${fmtNum(net(i))} ${esc(i.name)}`).join(', ');
        return `<button type="button" class="tr-row" data-tr-open="${t.id}">
          <span class="r-num">${t.number ? 'No. ' + esc(t.number) : 'Sin número'}</span>
          <span class="r-date">${esc(trDate(t))}</span>
          <span class="r-items">${items}</span>
          <span class="r-tags">${t.incomplete ? '<span class="tag draft">Por completar</span>' : ''}<span class="tag dir-${t.direction === 'salida' ? 'salida' : 'entrada'}">${t.direction === 'salida' ? 'Salida' : 'Entrada'}</span>${sevenTag(t)}</span>
        </button>`;
      }).join('')}</div></details>`;
  }).join('');
}

// Hoja preliminar: el detalle de lo que se hizo
function openTransferSheet(id) {
  const t = trById.get(String(id));
  if (!t) return;
  const sal = t.direction === 'salida';
  const cols = sal ? ['requested', 'delivered', 'returned'] : ['requested', 'delivered', 'returned', 'consumed'];
  const heads = { requested: 'Solicitada', delivered: 'Entregada', returned: 'Devolución', consumed: 'Consumo' };
  const sum = (k) => t.items.reduce((s, i) => s + (Number(i[k]) || 0), 0);
  const route = [t.from_location, t.to_location].filter(Boolean).map(esc).join(' → ');
  const seven = !t.seven_pending ? ''
    : t.seven_done_at ? `<div class="sh-seven">${sevenTag(t)}<span>Hecho el ${esc(new Date(t.seven_done_at).toLocaleDateString('es-CO', { day: 'numeric', month: 'short' }))}</span><button type="button" class="small link" data-seven="${t.id}" data-done="0">Deshacer</button></div>`
    : `<div class="sh-seven">${sevenTag(t)}<button type="button" class="small" data-seven="${t.id}" data-done="1">Marcar hecho en SEVEN</button></div>`;
  $('#trSheetBody').innerHTML = `
    <div class="sh-head">
      <div><div class="sh-kicker">Traspaso de ${sal ? 'salida' : 'entrada'}</div>
        <h2>${t.number ? 'No. ' + esc(t.number) : 'Sin número'}</h2></div>
      <span class="tag dir-${sal ? 'salida' : 'entrada'}">${sal ? 'Salida' : 'Entrada'}</span>
    </div>
    <dl class="sh-info">
      <div><dt>Fecha</dt><dd>${esc(trDate(t, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }))}</dd></div>
      <div><dt>Ruta</dt><dd>${route || '—'}</dd></div>
    </dl>
    ${seven}
    <div class="table-wrap"><table class="sh-table"><thead><tr><th>Artículo</th><th>Unidad</th>${cols.map((k) => `<th class="num">${heads[k]}</th>`).join('')}</tr></thead>
      <tbody>${t.items.map((i) => `<tr><td>${esc(i.name)}</td><td>${esc(i.unit || '')}</td>${cols.map((k) => `<td class="num">${i[k] ? fmtNum(i[k]) : '—'}</td>`).join('')}</tr>`).join('')}</tbody>
      <tfoot><tr><td>Total</td><td></td>${cols.map((k) => `<td class="num">${fmtNum(sum(k))}</td>`).join('')}</tr></tfoot></table></div>
    ${t.note ? `<p class="sh-note">${esc(t.note)}</p>` : ''}
    ${t.has_photo ? `<img class="sh-photo" src="${esc(t.photo_url || '/api/transfers/' + t.id + '/photo')}" data-photo="${t.id}" alt="Foto de la hoja">` : '<p class="empty">Sin foto.</p>'}
    <div class="actions">${t.withDelete ? `<button type="button" class="secondary danger" data-del-tr="${t.id}">Borrar hoja</button>` : ''}${t.withDelete ? `<button type="button" class="${t.incomplete ? '' : 'secondary'}" data-tr-edit="${t.id}">${t.incomplete ? 'Completar' : 'Editar'}</button>` : ''}<button type="button" class="secondary" id="trSheetClose">Cerrar</button></div>`;
  $('#trSheetClose').onclick = () => $('#trSheet').close();
  if (!$('#trSheet').open) $('#trSheet').showModal();
}

document.addEventListener('click', async (e) => {
  const ed = e.target.closest && e.target.closest('[data-tr-edit]');
  if (ed) {
    const t = trById.get(String(ed.dataset.trEdit));
    if ($('#trSheet').open) $('#trSheet').close();
    openTab('traspasos');
    openTransferForm(t.direction, t);
    return;
  }
  const open = e.target.closest && e.target.closest('[data-tr-open]');
  if (open) { openTransferSheet(open.dataset.trOpen); return; }
  const sv = e.target.dataset && e.target.dataset.seven;
  if (sv) {
    await api('/api/transfers/' + sv + '/seven', { method: 'POST', body: { done: e.target.dataset.done === '1' } });
    loadSeven();
    const t = trById.get(String(sv));
    if (t) { t.seven_pending = true; t.seven_done_at = e.target.dataset.done === '1' ? new Date().toISOString() : null; }
    if ($('#trSheet').open) openTransferSheet(sv);
    if (!$('#tab-traspasos').classList.contains('hidden')) loadTransfers();
    if (!$('#tab-reporte').classList.contains('hidden')) loadReport();
    return;
  }
  const ph = e.target.dataset && e.target.dataset.photo;
  if (ph) { $('#photoBig').src = e.target.src; $('#photoDialog').showModal(); return; }
  const del = e.target.dataset && e.target.dataset.delTr;
  if (!del) return;
  if (!confirm('¿Borrar esta hoja? También se borran sus movimientos del inventario.')) return;
  await api('/api/transfers/' + del, { method: 'DELETE' });
  if ($('#trSheet').open) $('#trSheet').close();
  await loadProducts();
  loadTransfers();
  loadSeven();
});

// Hojas guardadas solo con la foto, para completar después
async function loadDrafts() {
  let list = [];
  const nD = seq('drafts');
  try { list = await api('/api/transfers?incomplete=1'); } catch { list = []; }
  if (stale('drafts', nD)) return;
  $('#draftCard').classList.toggle('hidden', !list.length);
  list.forEach((t) => trById.set(String(t.id), { ...t, withDelete: true }));
  $('#draftList').innerHTML = list.map((t) => {
    const img = t.has_photo ? `<img src="${esc(t.photo_url || '/api/transfers/' + t.id + '/photo')}" alt="">` : '';
    return `<button type="button" class="draft-row" data-tr-edit="${t.id}">${img}<span><strong>${t.direction === 'salida' ? 'Entrega' : 'Recibo'}${t.number ? ' No. ' + esc(t.number) : ''}</strong>
      <small>${esc(trDate(t))}${trPlace(t) !== 'Sin punto' ? ' · ' + esc(trPlace(t)) : ''}</small></span><span class="tag draft">Completar</span></button>`;
  }).join('');
}

// Traspasos que faltan por hacer en SEVEN (todos los meses), en Inicio
async function loadSeven() {
  const nS = seq('seven');
  const list = await api('/api/transfers?pending=1');
  if (stale('seven', nS)) return;
  $('#sevenCard').classList.toggle('hidden', !list.length);
  list.forEach((t) => trById.set(String(t.id), { ...t, withDelete: true }));
  $('#sevenList').innerHTML = list.length ? `<div class="list">${list.slice().reverse().map((t) => {
    const date = new Date(t.transfer_date + 'T12:00:00').toLocaleDateString('es-CO', { weekday: 'short', day: 'numeric', month: 'short' });
    const items = t.items.map((i) => `${fmtNum(i.delivered)} ${esc(i.name)}`).join(', ');
    return `<div class="seven-row"><div class="seven-open" data-tr-open="${t.id}"><strong>${t.number ? 'No. ' + esc(t.number) : 'Sin número'}</strong>
      <span class="muted"> · ${esc(date)}${t.to_location ? ' · ' + esc(t.to_location) : ''}</span><div class="muted">${items}</div></div>
      <button class="small secondary" data-seven="${t.id}" data-done="1">Hecho</button></div>`;
  }).join('')}</div>` : '';
}

async function loadTransfers() {
  const month = $('#trMonth').value || today().slice(0, 7);
  $('#trMonth').value = month;
  const nT = seq('transfers');
  const q = $('#trSearch').value.trim();
  // Con búsqueda se buscan todos los meses; sin búsqueda, solo el mes elegido
  let list = await api('/api/transfers?' + (q ? '' : 'month=' + month) + (trFilter ? '&direction=' + trFilter : ''));
  if (stale('transfers', nT)) return;
  if (q) {
    const words = nameTokens(q);
    list = list.filter((t) => {
      if (t.number && t.number.includes(q.replace(/\D/g, '') || '§')) return true;
      const hay = nameTokens([t.number, t.from_location, t.to_location, t.note, ...t.items.map((i) => i.name)].join(' '));
      return words.length && words.every((w) => hay.some((x) => x.startsWith(w)));
    });
  }
  $('#trList').innerHTML = q && !list.length ? '<p class="empty">No encontré hojas con eso.</p>' : transferCards(list);
  const locs = [...new Set(list.flatMap((t) => [t.from_location, t.to_location]).filter(Boolean))];
  $('#locList').innerHTML = [...new Set([...CLUB_POINTS, ...locs])].map((l) => `<option value="${esc(l)}">`).join('');
}
$('#trMonth').addEventListener('change', () => { $('#trSearch').value = ''; loadTransfers(); });
let trSearchT = null;
$('#trSearch').addEventListener('input', () => { clearTimeout(trSearchT); trSearchT = setTimeout(loadTransfers, 200); });

function trRow(it = {}) {
  const tr = document.createElement('tr');
  const p = it.product_id ? products.find((x) => x.id === it.product_id) : null;
  const name = p ? productLabel(p) : (it.description || '');
  tr.innerHTML = `<td><input class="tr-prod" list="productList" placeholder="Busca o escribe uno nuevo" value="${esc(name)}"></td>
    <td><input class="tr-unit" value="${esc(it.unit || (p && p.unit) || 'und')}"></td>
    ${['requested', 'delivered', 'returned', 'consumed'].map((k) => `<td class="num"><input type="number" step="any" min="0" inputmode="decimal" class="tr-${k}" value="${esc(it[k] ?? '')}"></td>`).join('')}
    <td><button type="button" class="small link" title="Quitar">✕</button></td>`;
  tr.querySelector('button').addEventListener('click', () => tr.parentNode.removeChild(tr));
  // Al escribir la cantidad solicitada se copia a entregada y consumo, para ir rápido
  tr.querySelector('.tr-requested').addEventListener('input', (e) => {
    for (const k of ['delivered', 'consumed']) { const i = tr.querySelector('.tr-' + k); if (!i.dataset.touched) i.value = e.target.value; }
  });
  for (const k of ['delivered', 'consumed']) tr.querySelector('.tr-' + k).addEventListener('input', (e) => { e.target.dataset.touched = '1'; });
  $('#trItems').appendChild(tr);
}

function openTransferForm(dir = 'entrada', existing = null) {
  navPush({ tab: 'traspasos', form: true });
  const f = $('#trForm');
  f.reset();
  trPhotoData = null;
  trEditing = existing ? existing.id : null;
  $('#trFormTitle').textContent = existing ? (existing.incomplete ? 'Completar hoja' : 'Editar hoja') : 'Nueva hoja de traspaso';
  const url = existing && existing.has_photo ? (existing.photo_url || '/api/transfers/' + existing.id + '/photo') : null;
  $('#trPreview').classList.toggle('hidden', !url); $('#photoHint').classList.toggle('hidden', !!url);
  if (url) $('#trPreview').src = url;
  $('#trRead').classList.add('hidden'); $('#trReadHint').textContent = '';
  $('#trError').textContent = '';
  $('#trItems').innerHTML = '';
  trDir = null;
  if (existing) {
    for (const k of ['number', 'from_location', 'to_location', 'note']) f[k].value = existing[k] || '';
    f.transfer_date.value = existing.transfer_date;
    f.seven_pending.checked = !!existing.seven_pending;
    existing.items.forEach((it) => trRow(it));
    setTrDir(existing.direction === 'salida' ? 'salida' : 'entrada');
  } else {
    f.transfer_date.value = today();
    if (dir === 'salida') f.from_location.value = myPoint(); else f.to_location.value = myPoint();
    setTrDir(dir);
  }
  if (!$('#trItems').children.length) for (let i = 0; i < 2; i++) trRow();
  f.classList.remove('hidden');
  $('#trListCard').classList.add('hidden');
  f.scrollIntoView({ block: 'start' });
}

// Productos frecuentes: un toque suma 1, el botón − resta
async function loadQuick() {
  let ids = [];
  try { ids = await api('/api/frequent?direction=' + trDir); } catch { ids = []; }
  const list = ids.map((id) => products.find((p) => p.id === id)).filter(Boolean);
  for (const p of products) { if (list.length >= 12) break; if (!list.includes(p)) list.push(p); }
  $('#trQuick').innerHTML = list.slice(0, 12).map((p) => `<div class="qchip" data-pid="${p.id}">
    <button type="button" class="q-plus"><span class="q-name">${esc(p.name)}</span><b class="q-count"></b></button>
    <button type="button" class="q-minus" aria-label="Restar ${esc(p.name)}">−</button></div>`).join('');
  syncQuick();
}
function rowOf(p) { return $$('#trItems tr').find((tr) => tr.querySelector('.tr-prod').value.trim() === productLabel(p)); }
function syncQuick() {
  let total = 0;
  for (const c of $$('#trQuick .qchip')) {
    const p = products.find((x) => x.id === Number(c.dataset.pid));
    const tr = p && rowOf(p);
    const q = tr ? Number(tr.querySelector('.tr-requested').value || tr.querySelector('.tr-delivered').value || 0) : 0;
    c.classList.toggle('on', q > 0);
    c.querySelector('.q-count').textContent = q > 0 ? fmtNum(q) : '';
  }
  for (const tr of $$('#trItems tr')) if (tr.querySelector('.tr-prod').value.trim()) total += Number(tr.querySelector('.tr-delivered').value || 0);
  $('#trQuickTotal').textContent = total ? `${fmtNum(total)} unidades en la hoja` : '';
}
function bump(pid, delta) {
  const p = products.find((x) => x.id === Number(pid));
  if (!p) return;
  let tr = rowOf(p);
  if (!tr) {
    if (delta < 0) return;
    tr = $$('#trItems tr').find((r) => !r.querySelector('.tr-prod').value.trim());
    if (!tr) { trRow(); tr = $('#trItems').lastElementChild; }
    tr.querySelector('.tr-prod').value = productLabel(p);
    tr.querySelector('.tr-unit').value = p.unit || 'und';
  }
  const req = tr.querySelector('.tr-requested');
  const q = Math.max(0, Number(req.value || 0) + delta);
  if (!q) { tr.parentNode.removeChild(tr); if (!$('#trItems').children.length) trRow(); syncQuick(); return; }
  req.value = q;
  for (const k of ['delivered', 'consumed']) { const i = tr.querySelector('.tr-' + k); if (!i.dataset.touched) i.value = q; }
  syncQuick();
}
$('#trQuick').addEventListener('click', (e) => {
  const c = e.target.closest('.qchip');
  if (!c) return;
  bump(c.dataset.pid, e.target.closest('.q-minus') ? -1 : 1);
});
$('#trItems').addEventListener('input', syncQuick);
function closeTransferForm() {
  $('#trForm').classList.add('hidden'); $('#trListCard').classList.remove('hidden');
  if (history.state && history.state.form) history.replaceState({ tab: history.state.tab || 'traspasos' }, '');
}
$('#trNew').addEventListener('click', () => openTransferForm('entrada'));
$('#qkIn').addEventListener('click', () => { openTab('traspasos'); openTransferForm('entrada'); });
$('#qkOut').addEventListener('click', () => { openTab('traspasos'); openTransferForm('salida'); });
$('#trCancel').addEventListener('click', closeTransferForm);
$('#trAddRow').addEventListener('click', () => trRow());

// Reduce la foto antes de subirla (máx. 1600 px, JPEG)
function compressImage(file) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, 1600 / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * scale); c.height = Math.round(img.height * scale);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(img.src);
      resolve(c.toDataURL('image/jpeg', 0.82));
    };
    img.onerror = reject;
    img.src = URL.createObjectURL(file);
  });
}
$('#trPhoto').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  if (!file) return;
  trPhotoData = await compressImage(file);
  $('#trPreview').src = trPhotoData;
  $('#trPreview').classList.remove('hidden'); $('#photoHint').classList.add('hidden');
  $('#trRead').classList.toggle('hidden', !photoReading);
  // Si la hoja está vacía, la lee sola
  const empty = !$$('#trItems .tr-prod').some((i) => i.value.trim());
  if (photoReading && empty) $('#trRead').click();
});

$('#trRead').addEventListener('click', async () => {
  const btn = $('#trRead');
  btn.disabled = true; $('#trReadHint').textContent = 'Leyendo la hoja… puede tardar unos segundos.';
  try {
    const r = await api('/api/transfers/read-photo', { method: 'POST', body: { photo: trPhotoData } });
    const f = $('#trForm');
    if (r.direction === 'entrada' || r.direction === 'salida') setTrDir(r.direction);
    if (r.number) f.number.value = r.number;
    if (/^\d{4}-\d{2}-\d{2}$/.test(r.date)) f.transfer_date.value = r.date;
    if (r.from_location) f.from_location.value = r.from_location;
    if (r.to_location) f.to_location.value = r.to_location;
    $('#trItems').innerHTML = '';
    r.items.forEach((it) => trRow(it));
    if (!r.items.length) trRow();
    const sinProducto = r.items.filter((i) => !i.product_id).length;
    $('#trReadHint').textContent = `Leí ${r.items.length} artículos. Revisa que todo esté bien antes de guardar.`
      + (sinProducto ? ` ${sinProducto} no coinciden con tus productos: si los dejas así, se crean nuevos.` : '')
      + (r.notes ? ' Nota: ' + r.notes : '');
    syncQuick();
  } catch (err) { $('#trReadHint').textContent = err.message; }
  btn.disabled = false;
});

let trSaving = false;
$('#trForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  if (trSaving) return;
  const f = e.target;
  $('#trError').textContent = '';
  const items = [];
  for (const tr of $$('#trItems tr')) {
    const label = tr.querySelector('.tr-prod').value.trim();
    if (!label) continue;
    const code = '';
    const p = findProduct(label);
    const v = (k) => tr.querySelector('.tr-' + k).value;
    items.push({ product_id: p ? p.id : null, new_product_name: p ? null : label, code, unit: tr.querySelector('.tr-unit').value,
      requested: v('requested'), delivered: v('delivered'), returned: v('returned'), consumed: v('consumed') });
  }
  const hasPhoto = !!trPhotoData || !$('#trPreview').classList.contains('hidden');
  if (!items.length && !hasPhoto) { $('#trError').textContent = 'Agrega al menos un artículo, o toma la foto para completarla después'; return; }
  const nuevos = items.filter((i) => !i.product_id).map((i) => i.new_product_name);
  if (nuevos.length && !confirm(`Se crearán estos productos nuevos: ${nuevos.join(', ')}. ¿Continuar?`)) return;
  const btn = f.querySelector('button[type=submit]');
  trSaving = true; if (btn) { btn.disabled = true; btn.dataset.label = btn.textContent; btn.textContent = 'Guardando…'; }
  try {
    const own = trDir === 'salida' ? f.from_location.value.trim() : f.to_location.value.trim();
    if (own) try { localStorage.setItem('mi-punto', own); } catch { /* sin almacenamiento */ }
    const body = {
      number: f.number.value, transfer_date: f.transfer_date.value, from_location: f.from_location.value, to_location: f.to_location.value,
      note: f.note.value, seven_pending: f.seven_pending.checked, direction: trDir, photo: trPhotoData, items };
    const url = '/api/transfers' + (trEditing ? '/' + trEditing : ''), method = trEditing ? 'PUT' : 'POST';
    try { await api(url, { method, body }); }
    catch (err) {
      if (!/^Ya existe la hoja/.test(err.message)) throw err;
      if (!confirm(err.message + '\n\nAceptar: guardar otra con el mismo número.\nCancelar: ver la que ya existe.')) {
        const all = await api('/api/transfers?direction=' + trDir);
        const ex = all.find((t) => t.number === body.number.trim());
        if (ex) { trById.set(String(ex.id), { ...ex, withDelete: true }); openTransferSheet(ex.id); }
        return;
      }
      await api(url, { method, body: { ...body, force: true } });
    }
    loadSeven();
    loadDrafts();
    await loadProducts();
    closeTransferForm();
    $('#trMonth').value = f.transfer_date.value.slice(0, 7);
    loadTransfers();
  } catch (err) { $('#trError').textContent = err.message; }
  finally { trSaving = false; if (btn) { btn.disabled = false; btn.textContent = btn.dataset.label || btn.textContent; } }
});

// ---------- Conteo: lo que debe haber, contar y ver los conteos guardados ----------
let sevenByP = new Map();
let countsCache = [];
const fmtWhen = (c) => new Date(c.at).toLocaleString('es-CO', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
function countLine(c) {
  const parts = [`${fmtNum(c.total)} productos`];
  if (c.missing) parts.push(`<span class="neg">faltan ${fmtNum(c.missing)}${c.missing_value ? ' (' + fmtMoney(c.missing_value) + ')' : ''}</span>`);
  if (c.extra) parts.push(`<span class="pos">sobran ${fmtNum(c.extra)}${c.extra_value ? ' (' + fmtMoney(c.extra_value) + ')' : ''}</span>`);
  if (!c.missing && !c.extra) parts.push('<span class="pos">todo bien</span>');
  return parts.join(' · ');
}
function countItems(list) {
  return list.length ? `<ul class="list">${list.map((c) => `<li class="clickable" data-count="${c.id}"><div class="grow"><span>${esc(fmtWhen(c))}</span><small>${countLine(c)}</small></div><span class="chev">›</span></li>`).join('')}</ul>`
    : '<p class="empty">Todavía no hay conteos guardados.</p>';
}
async function loadSevenByP() {
  const pend = await api('/api/transfers?pending=1');
  // Por producto: cuánto falta pasar a SEVEN (salidas restan, entradas suman) y en qué comandas
  sevenByP = new Map();
  for (const t of pend) for (const i of t.items) {
    const q = Number(i.delivered) || 0;
    if (!q) continue;
    const r = sevenByP.get(i.product_id) || { qty: 0, refs: [] };
    r.qty += t.direction === 'salida' ? -q : q;
    r.refs.push(t.number ? 'No. ' + t.number : 'sin número');
    sevenByP.set(i.product_id, r);
  }
}
async function loadCounts() {
  await Promise.all([loadProducts(), loadSevenByP()]);
  countsCache = await api('/api/counts');
  $('#countsList').innerHTML = countItems(countsCache);
  if (!$('#countCard').classList.contains('hidden')) renderCount();
}
function openCountDetail(c, onlyDiff = true) {
  const rows = c.counts.filter((r) => !onlyDiff || r.diff);
  $('#countDialogBody').innerHTML = `<div class="toolbar"><h2>Conteo del ${esc(fmtWhen(c))}</h2><button type="button" class="small secondary" data-cd="close">Cerrar</button></div>
    <p>${countLine(c)}</p>
    ${c.rebuilt ? '<p class="hint">Este conteo es de antes de que la app guardara los conteos completos: solo aparecen los productos que tenían diferencia.</p>' : ''}
    ${c.rebuilt ? '' : `<label class="check"><input type="checkbox" data-cd="only" ${onlyDiff ? 'checked' : ''}> Solo los que tienen diferencia</label>`}
    ${rows.length ? `<div class="table-wrap"><table><thead><tr><th>Producto</th><th class="num">Sistema</th><th class="num">Contado</th><th class="num">Diferencia</th></tr></thead><tbody>${rows.map((r) => `<tr>
      <td>${esc(r.name)}</td><td class="num">${fmtNum(r.expected)}</td><td class="num"><strong>${fmtNum(r.counted)}</strong></td>
      <td class="num ${r.diff < 0 ? 'neg' : r.diff > 0 ? 'pos' : ''}">${r.diff > 0 ? '+' : ''}${fmtNum(r.diff)}${r.value ? `<small class="cd-val">${fmtMoney(r.value)}</small>` : ''}</td></tr>`).join('')}</tbody></table></div>` : '<p class="empty">Todo lo contado cuadró.</p>'}
    <div class="actions"><button type="button" class="link danger" data-cd="del">Borrar este conteo…</button><button type="button" class="secondary" data-cd="csv">Descargar (Excel)</button></div>`;
  const dlg = $('#countDialog');
  dlg.onclick = async (e) => {
    const k = e.target.dataset && e.target.dataset.cd;
    if (k === 'close' || e.target === dlg) dlg.close();
    if (k === 'csv') {
      const cell = (v) => { const x = v == null ? '' : String(v); return /[";\n]/.test(x) ? `"${x.replace(/"/g, '""')}"` : x; };
      const num = (v) => String(Math.round((Number(v) || 0) * 1000) / 1000).replace('.', ',');
      const lines = ['Producto;Código;Unidad;Sistema;Contado;Diferencia;Valor'];
      for (const r of c.counts) lines.push([cell(r.name), cell(r.sku), cell(r.unit), num(r.expected), num(r.counted), num(r.diff), num(r.value)].join(';'));
      downloadText(`conteo-${c.date}.csv`, lines);
    }
    if (k === 'del') {
      if (!confirm('Se borra el conteo y sus ajustes: el inventario vuelve a como estaba antes de contar. ¿Borrar?')) return;
      try { await api('/api/counts/' + c.id, { method: 'DELETE' }); dlg.close(); loadCounts(); } catch (err) { alert(err.message); }
    }
  };
  dlg.onchange = (e) => { if (e.target.dataset.cd === 'only') openCountDetail(c, e.target.checked); };
  if (!dlg.open) dlg.showModal();
}
document.addEventListener('click', (e) => {
  const li = e.target.closest('[data-count]'); if (!li) return;
  const c = countsCache.find((x) => String(x.id) === li.dataset.count);
  if (c) openCountDetail(c);
});
function downloadText(name, lines) {
  const blob = new Blob(['\ufeff' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}
$('#clCsv').addEventListener('click', async () => {
  await Promise.all([loadProducts(), loadSevenByP()]);
  const cell = (v) => { const x = v == null ? '' : String(v); return /[";\n]/.test(x) ? `"${x.replace(/"/g, '""')}"` : x; };
  const num = (v) => String(Math.round((Number(v) || 0) * 1000) / 1000).replace('.', ',');
  const lines = ['Producto;Código;Unidad;Debe haber;Pendiente SEVEN;Comandas pendientes;Contado'];
  for (const p of products.slice().sort((x, y) => x.name.localeCompare(y.name, 'es'))) {
    const r = sevenByP.get(p.id);
    lines.push([cell(p.name), cell(p.sku), cell(p.unit), num(p.stock), r ? num(r.qty) : '', cell(r ? [...new Set(r.refs)].join(', ') : ''), ''].join(';'));
  }
  downloadText(`lista-conteo-${today()}.csv`, lines);
});
$('#settingsBtn').addEventListener('click', () => { openTab('ajustes'); navPush({ tab: 'ajustes' }); });
$('#lastCountAll').addEventListener('click', () => { openTab('conteo'); navPush({ tab: 'conteo' }); });

// ---------- Buscar hoja por número (lupa de arriba) ----------
$('#findBtn').addEventListener('click', () => {
  openTab('traspasos'); navPush({ tab: 'traspasos' });
  const s = $('#trSearch'); s.scrollIntoView({ block: 'center' }); s.focus(); s.select();
});

// ---------- Revisión de datos ----------
let auditRows = [];
async function openAudit() {
  $('#auditList').innerHTML = '<p class="empty">Revisando…</p>';
  if (!$('#auditDialog').open) $('#auditDialog').showModal();
  auditRows = await window.localStore.audit();
  const icon = { error: '⛔', warn: '⚠️', info: 'ℹ️' };
  const counts = ['error', 'warn'].map((l) => auditRows.filter((r) => r.level === l).length);
  $('#auditList').innerHTML = !auditRows.length ? '<p class="ok">Todo en orden: no encontré nada raro. ✅</p>'
    : `<p class="audit-sum"><b>${counts[0]}</b> para corregir · <b>${counts[1]}</b> para revisar</p><ul class="list audit-list">${auditRows.map((r, i) => `<li class="audit-${r.level}">
      <span class="audit-ico">${icon[r.level]}</span><div class="grow"><span>${esc(r.title)}</span><small>${esc(r.detail || '')}</small></div>
      ${r.ref ? `<button type="button" class="small ${r.ref.merge ? '' : 'secondary'}" data-audit="${i}">${r.ref.merge ? 'Juntar' : 'Ver'}</button>` : ''}</li>`).join('')}</ul>`;
}
$('#auditOpen').addEventListener('click', openAudit);
$('#auditClose').addEventListener('click', () => $('#auditDialog').close());
$('#auditList').addEventListener('click', async (e) => {
  const b = e.target.closest('[data-audit]'); if (!b) return;
  const r = auditRows[Number(b.dataset.audit)];
  $('#auditDialog').close();
  if (r.ref.merge) { await loadProducts(); openMerge(r.ref.merge, true); return; }
  if (r.ref.transfer) {
    const all = await api('/api/transfers');
    all.forEach((t) => trById.set(String(t.id), { ...t, withDelete: true }));
    openTransferSheet(r.ref.transfer);
  } else if (r.ref.product) {
    await loadProducts();
    const p = products.find((x) => x.id === r.ref.product);
    if (p) openProduct(p);
  }
});

// ---------- Juntar productos repetidos ----------
let mergeIds = [], mergeKeep = null, mergeBackToAudit = false;
function openMerge(ids, fromAudit = false) {
  mergeIds = ids.slice(); mergeBackToAudit = fromAudit;
  // Por defecto se queda el que tiene código de SEVEN, y si no, el que más se ha movido
  const ps = mergeIds.map((id) => products.find((x) => x.id === id)).filter(Boolean);
  mergeKeep = (ps.find((x) => x.sku && /^[A-Z]{2,4}\d{2,4}$/.test(x.sku)) || ps.slice().sort((x, y) => Math.abs(y.stock) - Math.abs(x.stock))[0] || {}).id;
  $('#mergeError').textContent = ''; $('#mergeAdd').value = '';
  renderMerge();
  if (!$('#mergeDialog').open) $('#mergeDialog').showModal();
}
function renderMerge() {
  const ps = mergeIds.map((id) => products.find((x) => x.id === id)).filter(Boolean);
  $('#mergeRows').innerHTML = `<ul class="list merge-list">${ps.map((x) => `<li>
    <input type="checkbox" class="m-on" data-id="${x.id}" checked aria-label="Juntar ${esc(x.name)}">
    <div class="grow"><span>${esc(x.name)}</span><small>${x.sku ? esc(x.sku) + ' · ' : ''}${fmtNum(x.stock)} ${esc(x.unit)} · ${x.sale_price ? fmtMoney(x.sale_price) : 'sin precio'}</small></div>
    <label class="m-keep"><input type="radio" name="mkeep" value="${x.id}" ${x.id === mergeKeep ? 'checked' : ''}> Queda</label></li>`).join('')}</ul>`;
  mergeSummary();
}
function mergeSummary() {
  const on = $$('#mergeRows .m-on').filter((c) => c.checked).map((c) => Number(c.dataset.id));
  const keep = products.find((x) => x.id === mergeKeep);
  const total = on.reduce((s, id) => s + (products.find((x) => x.id === id) || {}).stock || 0, 0);
  $('#mergeSummary').textContent = keep && on.length > 1 && on.includes(mergeKeep)
    ? `Quedará un solo producto: "${keep.name}" con ${fmtNum(total)} ${keep.unit}. Se juntan ${on.length} productos.`
    : 'Marca al menos dos productos y elige cuál queda.';
  $('#mergeOk').disabled = !(keep && on.length > 1 && on.includes(mergeKeep));
}
$('#mergeRows').addEventListener('change', (e) => {
  if (e.target.name === 'mkeep') mergeKeep = Number(e.target.value);
  mergeSummary();
});
$('#mergeAdd').addEventListener('change', () => {
  const p = findProduct($('#mergeAdd').value);
  if (p && !mergeIds.includes(p.id)) { mergeIds.push(p.id); renderMerge(); }
  $('#mergeAdd').value = '';
});
$('#mergeCancel').addEventListener('click', () => $('#mergeDialog').close());
$('#mergeOk').addEventListener('click', async () => {
  const on = $$('#mergeRows .m-on').filter((c) => c.checked).map((c) => Number(c.dataset.id));
  $('#mergeError').textContent = '';
  try {
    const r = await window.localStore.mergeProducts(mergeKeep, on.filter((id) => id !== mergeKeep));
    $('#mergeDialog').close();
    await loadProducts();
    if (!$('#tab-productos').classList.contains('hidden')) renderProducts();
    if (mergeBackToAudit) openAudit();
    toastMsg(`Listo: se juntaron ${r.merged + 1} productos. Quedan ${fmtNum(r.stock)}.`);
  } catch (err) { $('#mergeError').textContent = err.message; }
});
$('#mergeFromProduct').addEventListener('click', () => {
  const id = Number($('#productForm').elements.id.value);
  if (!id) return;
  $('#productDialog').close();
  openMerge([id]);
  $('#mergeAdd').focus();
});
function toastMsg(t) {
  let el = $('#toast');
  if (!el) { el = document.createElement('div'); el.id = 'toast'; el.className = 'toast'; document.body.appendChild(el); }
  el.textContent = t; el.classList.add('show');
  clearTimeout(el._t); el._t = setTimeout(() => el.classList.remove('show'), 3500);
}

// ---------- Conteo nuevo ----------
const counted = new Map();
function renderCount() {
  const q = nameTokens($('#countSearch').value);
  const list = products.filter((p) => !q.length || q.every((w) => nameTokens(p.name + ' ' + (p.sku || '')).some((t) => t.startsWith(w))))
    .sort((x, y) => x.name.localeCompare(y.name, 'es'));
  $('#countList').innerHTML = list.length ? `<ul class="list count-list">${list.map((p) => {
    const v = counted.get(p.id);
    const sv = sevenByP.get(p.id);
    return `<li data-pid="${p.id}"><div class="grow"><span>${esc(p.name)}</span><small>Debería haber ${fmtNum(p.stock)} ${esc(p.unit)}${sv && sv.qty ? ` <span class="tag seven-pend">SEVEN ${sv.qty > 0 ? '+' : '−'}${fmtNum(Math.abs(sv.qty))}</span>` : ''}</small></div>
      <span class="cl-diff"></span>
      <input type="number" step="any" min="0" inputmode="decimal" class="cl-count" placeholder="—" aria-label="Hay de ${esc(p.name)}" value="${v ?? ''}"></li>`;
  }).join('')}</ul>` : '<p class="empty">No encontré ese producto.</p>';
  $$('#countList li').forEach(countDiff);
  countSummary();
}
function countDiff(li) {
  const p = products.find((x) => x.id === Number(li.dataset.pid));
  const v = counted.get(p.id), cell = li.querySelector('.cl-diff');
  cell.className = 'cl-diff';
  if (v == null) { cell.textContent = ''; return; }
  const diff = Math.round((v - p.stock) * 1000) / 1000;
  if (diff < 0) { cell.classList.add('neg'); cell.textContent = `Faltan ${fmtNum(-diff)}`; }
  else if (diff > 0) { cell.classList.add('pos'); cell.textContent = `Sobran ${fmtNum(diff)}`; }
  else { cell.classList.add('ok'); cell.textContent = 'Bien'; }
}
function countSummary() {
  let off = 0;
  for (const [id, v] of counted) { const p = products.find((x) => x.id === id); if (p && v !== p.stock) off++; }
  $('#countSummary').textContent = counted.size ? `${counted.size} contados · ${off} con diferencia` : 'Nada contado aún';
  $('#countSave').disabled = !counted.size;
}
$('#countList').addEventListener('input', (e) => {
  const li = e.target.closest('li[data-pid]'); if (!li) return;
  const v = e.target.value;
  if (v === '' || !(Number(v) >= 0)) counted.delete(Number(li.dataset.pid)); else counted.set(Number(li.dataset.pid), Number(v));
  countDiff(li); countSummary();
});
$('#countSearch').addEventListener('input', renderCount);
$('#countOpen').addEventListener('click', () => {
  $('#countCard').classList.remove('hidden'); $('#countOpen').classList.add('hidden');
  renderCount(); $('#countSearch').focus();
});
function closeCount() {
  $('#countCard').classList.add('hidden'); $('#countOpen').classList.remove('hidden');
}
$('#countClose').addEventListener('click', () => {
  if (counted.size && !confirm('Tienes productos contados sin guardar. ¿Cerrar igual?')) return;
  counted.clear(); closeCount();
});
$('#countSave').addEventListener('click', async () => {
  $('#countError').textContent = '';
  try {
    const r = await api('/api/count', { method: 'POST', body: { counts: [...counted].map(([product_id, c]) => ({ product_id, counted: c })) } });
    counted.clear(); $('#countSearch').value = '';
    closeCount(); await loadCounts();
    const c = countsCache.find((x) => x.id === r.id);
    if (c) openCountDetail(c);
  } catch (err) { $('#countError').textContent = err.message; }
});

// ---------- Respaldo (versión local) ----------
function showBackupInfo() {
  const last = localStore.lastBackup();
  $('#backupInfo').textContent = last
    ? 'Último respaldo: ' + new Date(last).toLocaleString('es-CO', { dateStyle: 'medium', timeStyle: 'short' })
    : 'Todavía no has descargado ningún respaldo.';
}
$('#backupBtn').addEventListener('click', async () => {
  try { await localStore.backup(); showBackupInfo(); } catch (e) { alert('No se pudo crear el respaldo: ' + e.message); }
});
$('#restoreInput').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  if (!confirm('Restaurar reemplaza TODOS los datos de este celular por los del respaldo. ¿Continuar?')) return;
  try {
    const r = await localStore.restore(file);
    alert(`Listo: ${r.products} productos, ${r.movements} movimientos y ${r.transfers} hojas restauradas.`);
    openTab('inicio');
  } catch (err) { alert('No se pudo restaurar: ' + err.message); }
});
$('#csvLink').addEventListener('click', (e) => {
  e.preventDefault();
  localStore.downloadCsv($('#reportMonth').value || today().slice(0, 7));
});
showBackupInfo();
if ('serviceWorker' in navigator && location.protocol === 'https:') {
  // Cuando hay una versión nueva de la app, se activa y la página se recarga sola una vez
  const hadController = !!navigator.serviceWorker.controller;
  let reloaded = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (hadController && !reloaded) { reloaded = true; location.reload(); } });
  navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then((r) => r.update()).catch(() => {});
}

// ---------- Inicio de la app ----------
async function start() {
  try {
    const me = await api('/api/me');
    photoReading = !!me.photoReading;
    showApp();
    openTab('inicio');
  } catch { showLogin(); }
}
start();
