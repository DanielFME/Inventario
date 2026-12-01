const $ = (s) => document.querySelector(s);
const $$ = (s) => document.querySelectorAll(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtNum = (n) => Number(n || 0).toLocaleString('es-CO', { maximumFractionDigits: 3 });
const fmtMoney = (n) => Number(n || 0).toLocaleString('es-CO', { style: 'currency', currency: 'COP', maximumFractionDigits: 0 });
const TYPE_LABEL = { entrada: 'Entrada', salida: 'Salida', ajuste: 'Ajuste' };

let products = [];
let movType = 'salida';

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
$('#logout').addEventListener('click', async () => { await api('/api/logout', { method: 'POST' }); showLogin(); });

// ---------- Pestañas ----------
function openTab(name) {
  $$('header nav button').forEach((b) => b.classList.toggle('active', b.dataset.tab === name));
  $$('main > section').forEach((s) => s.classList.toggle('hidden', s.id !== 'tab-' + name));
  if (name === 'inicio') loadHome();
  if (name === 'movimiento') { loadRecent(); setTimeout(() => $('#movProductInput').focus(), 0); }
  if (name === 'productos') renderProducts();
  if (name === 'reporte') loadReport();
}
$$('header nav button').forEach((b) => b.addEventListener('click', () => openTab(b.dataset.tab)));

// ---------- Datos ----------
async function loadProducts() {
  products = await api('/api/products');
  $('#productList').innerHTML = products.map((p) => `<option value="${esc(productLabel(p))}">`).join('');
  const cats = [...new Set(products.map((p) => p.category).filter(Boolean))];
  $('#categoryList').innerHTML = cats.map((c) => `<option value="${esc(c)}">`).join('');
}
const productLabel = (p) => (p.sku ? `${p.sku} · ` : '') + p.name;
const findProduct = (label) => products.find((p) => productLabel(p) === label) ||
  products.find((p) => p.name.toLowerCase() === label.trim().toLowerCase() || (p.sku && p.sku.toLowerCase() === label.trim().toLowerCase()));

function movTable(rows, { withDelete = false, withDate = true } = {}) {
  if (!rows.length) return '<p class="empty">Sin movimientos.</p>';
  return `<div class="table-wrap"><table><thead><tr>
    <th>${withDate ? 'Fecha' : 'Hora'}</th><th>Producto</th><th>Tipo</th><th class="num">Cantidad</th><th class="num">Valor</th><th>Nota</th>${withDelete ? '<th></th>' : ''}
  </tr></thead><tbody>${rows.map((m) => `<tr>
    <td>${esc(withDate ? m.local_time : m.time)}</td>
    <td>${esc(m.product_name)}</td>
    <td><span class="tag ${m.type}">${TYPE_LABEL[m.type]}</span></td>
    <td class="num">${fmtNum(m.quantity)} ${esc(m.unit)}</td>
    <td class="num">${m.unit_price != null && m.type !== 'ajuste' ? fmtMoney(m.quantity * m.unit_price) : ''}</td>
    <td>${esc(m.note)}</td>
    ${withDelete ? `<td><button class="small danger" data-del-mov="${m.id}">Borrar</button></td>` : ''}
  </tr>`).join('')}</tbody></table></div>`;
}

document.addEventListener('click', async (e) => {
  const id = e.target.dataset && e.target.dataset.delMov;
  if (!id) return;
  if (!confirm('¿Borrar este movimiento? El stock se recalculará.')) return;
  await api('/api/movements/' + id, { method: 'DELETE' });
  await loadProducts();
  loadRecent(); loadHome();
});

// ---------- Inicio ----------
async function loadHome() {
  await loadProducts();
  const month = today().slice(0, 7);
  const [rep, todayMovs] = await Promise.all([
    api('/api/report?month=' + month),
    api(`/api/movements?from=${today()}&to=${today()}`),
  ]);
  const value = products.reduce((s, p) => s + p.stock * Number(p.cost_price), 0);
  const low = products.filter((p) => Number(p.min_stock) > 0 && p.stock <= Number(p.min_stock));
  $('#stats').innerHTML = [
    ['Productos', fmtNum(products.length)],
    ['Valor del inventario (costo)', fmtMoney(value)],
    ['Ventas del mes', fmtMoney(rep.totals.ventas_valor)],
    ['Compras del mes', fmtMoney(rep.totals.compras_valor)],
  ].map(([l, v]) => `<div class="stat"><div class="label">${l}</div><div class="value">${v}</div></div>`).join('');
  $('#lowStock').innerHTML = low.length
    ? `<table><thead><tr><th>Producto</th><th class="num">Stock</th><th class="num">Mínimo</th></tr></thead><tbody>${low.map((p) =>
      `<tr><td>${esc(p.name)}</td><td class="num low">${fmtNum(p.stock)} ${esc(p.unit)}</td><td class="num">${fmtNum(p.min_stock)}</td></tr>`).join('')}</tbody></table>`
    : '<p class="empty">Todo en orden.</p>';
  $('#todayMovs').innerHTML = movTable(todayMovs);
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

$('#movForm').addEventListener('submit', async (e) => {
  e.preventDefault();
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
  const rows = await api('/api/movements?limit=30');
  $('#recentMovs').innerHTML = movTable(rows, { withDelete: true });
}

// ---------- Productos ----------
function renderProducts() {
  const q = $('#productSearch').value.trim().toLowerCase();
  const list = products.filter((p) => !q || [p.name, p.sku, p.category].some((v) => v && v.toLowerCase().includes(q)));
  $('#productTable').innerHTML = list.length ? `<div class="table-wrap"><table><thead><tr>
    <th>Código</th><th>Nombre</th><th>Categoría</th><th class="num">Stock</th><th class="num">Costo</th><th class="num">Venta</th><th></th>
  </tr></thead><tbody>${list.map((p) => `<tr>
    <td>${esc(p.sku)}</td><td>${esc(p.name)}</td><td>${esc(p.category)}</td>
    <td class="num ${Number(p.min_stock) > 0 && p.stock <= Number(p.min_stock) ? 'low' : ''}">${fmtNum(p.stock)} ${esc(p.unit)}</td>
    <td class="num">${fmtMoney(p.cost_price)}</td><td class="num">${fmtMoney(p.sale_price)}</td>
    <td><button class="small secondary" data-edit="${p.id}">Editar</button></td>
  </tr>`).join('')}</tbody></table></div>` : '<p class="empty">No hay productos. Crea el primero con “+ Nuevo producto”.</p>';
}
$('#productSearch').addEventListener('input', renderProducts);
$('#productTable').addEventListener('click', (e) => {
  const id = e.target.dataset.edit;
  if (id) openProduct(products.find((p) => String(p.id) === id));
});
$('#newProduct').addEventListener('click', () => openProduct(null));
$('#cancelProduct').addEventListener('click', () => $('#productDialog').close());

function openProduct(p) {
  const f = $('#productForm');
  f.reset();
  $('#productError').textContent = '';
  $('#productDialogTitle').textContent = p ? 'Editar producto' : 'Nuevo producto';
  $('#initialStockLabel').classList.toggle('hidden', !!p);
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
async function loadReport() {
  const month = $('#reportMonth').value || today().slice(0, 7);
  $('#reportMonth').value = month;
  $('#csvLink').href = '/api/report.csv?month=' + month;
  const rep = await api('/api/report?month=' + month);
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

  $('#reportProducts').innerHTML = rep.products.length ? `<div class="table-wrap"><table><thead><tr>
    <th>Producto</th><th class="num">Inicial</th><th class="num">Entradas</th><th class="num">Salidas</th><th class="num">Ajustes</th><th class="num">Final</th>
  </tr></thead><tbody>${rep.products.map((p) => `<tr><td>${esc(p.name)}</td>
    <td class="num">${fmtNum(p.inicial)}</td><td class="num">${fmtNum(p.entradas)}</td><td class="num">${fmtNum(p.salidas)}</td>
    <td class="num">${fmtNum(p.ajustes)}</td><td class="num"><strong>${fmtNum(p.final)}</strong> ${esc(p.unit)}</td></tr>`).join('')}</tbody></table></div>`
    : '<p class="empty">Sin datos.</p>';
}

// ---------- Inicio de la app ----------
async function start() {
  try {
    await api('/api/me');
    showApp();
    openTab('inicio');
  } catch { showLogin(); }
}
start();
