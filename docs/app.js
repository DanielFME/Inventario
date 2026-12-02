const $ = (s) => document.querySelector(s);
const $$ = (s) => document.querySelectorAll(s);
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
  if (name === 'movimiento') { loadRecent(); setTimeout(() => $('#movProductInput').focus(), 0); }
  if (name === 'productos') renderProducts();
  if (name === 'reporte') loadReport();
  if (name === 'traspasos') loadTransfers();
  if (name === 'cierre') loadClosing();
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

  const cls = await api('/api/closings?month=' + month);
  $('#reportClosings').innerHTML = cls.length ? `<div class="table-wrap"><table><thead><tr>
    <th>Día</th><th class="num">Ventas</th><th class="num">Esperado</th><th class="num">Contado</th><th class="num">Diferencia</th><th>Nota</th>
  </tr></thead><tbody>${cls.map((c) => `<tr><td>${esc(c.date)}</td><td class="num">${fmtMoney(c.sales_total)}</td>
    <td class="num">${fmtMoney(c.expected_money)}</td><td class="num">${fmtMoney(c.cash + c.other)}</td>
    <td class="num ${c.difference < 0 ? 'diff-neg' : c.difference > 0 ? 'diff-pos' : ''}">${c.difference < 0 ? 'Faltó ' : c.difference > 0 ? 'Sobró ' : ''}${fmtMoney(Math.abs(c.difference))}</td>
    <td>${esc(c.note)}</td></tr>`).join('')}</tbody></table></div>` : '<p class="empty">No hay cierres guardados este mes.</p>';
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
function setTrDir(d) {
  trDir = d;
  $$('#trDir button').forEach((b) => b.classList.toggle('active', b.dataset.dir === d));
  $('#trDirHint').textContent = DIR_HINT[d];
  $('#consumoCheck').classList.toggle('hidden', d !== 'entrada');
  $('#trForm').classList.toggle('dir-salida', d === 'salida');
}
$$('#trDir button').forEach((b) => b.addEventListener('click', () => setTrDir(b.dataset.dir)));
$$('#trFilter button').forEach((b) => b.addEventListener('click', () => {
  trFilter = b.dataset.f;
  $$('#trFilter button').forEach((x) => x.classList.toggle('active', x === b));
  loadTransfers();
}));

function transferCards(list, withDelete = true) {
  if (!list.length) return '<p class="empty">No hay hojas registradas en este mes.</p>';
  return list.map((t) => {
    const date = new Date(t.transfer_date + 'T12:00:00').toLocaleDateString('es-CO', { weekday: 'short', day: 'numeric', month: 'short' });
    const img = t.has_photo ? `<img src="${esc(t.photo_url || '/api/transfers/' + t.id + '/photo')}" data-photo="${t.id}" alt="Foto hoja ${esc(t.number)}" loading="lazy">` : '<div class="nophoto">Sin foto</div>';
    const items = t.items.map((i) => `${esc(i.name)}: ${fmtNum(i.delivered)}${i.returned ? ` (dev. ${fmtNum(i.returned)})` : ''}`).join(' · ');
    return `<div class="tr-card">${img}<div>
      <div class="head"><span class="tag dir-${t.direction === 'salida' ? 'salida' : 'entrada'}">${t.direction === 'salida' ? 'Salida' : 'Entrada'}</span><strong>${t.number ? 'No. ' + esc(t.number) : 'Sin número'} · ${esc(date)}</strong>
        <span class="chip">${esc(t.from_location || '')}${t.to_location ? ' → ' + esc(t.to_location) : ''}</span>
        ${withDelete ? `<button class="small danger" data-del-tr="${t.id}">Borrar</button>` : ''}</div>
      <div class="items">${items}</div>${t.note ? `<div class="items">${esc(t.note)}</div>` : ''}</div></div>`;
  }).join('');
}

document.addEventListener('click', async (e) => {
  const ph = e.target.dataset && e.target.dataset.photo;
  if (ph) { $('#photoBig').src = e.target.src; $('#photoDialog').showModal(); return; }
  const del = e.target.dataset && e.target.dataset.delTr;
  if (!del) return;
  if (!confirm('¿Borrar esta hoja? También se borran sus movimientos del inventario.')) return;
  await api('/api/transfers/' + del, { method: 'DELETE' });
  await loadProducts();
  loadTransfers();
});

async function loadTransfers() {
  const month = $('#trMonth').value || today().slice(0, 7);
  $('#trMonth').value = month;
  const list = await api('/api/transfers?month=' + month + (trFilter ? '&direction=' + trFilter : ''));
  $('#trList').innerHTML = transferCards(list);
  const locs = [...new Set(list.flatMap((t) => [t.from_location, t.to_location]).filter(Boolean))];
  $('#locList').innerHTML = locs.map((l) => `<option value="${esc(l)}">`).join('');
}
$('#trMonth').addEventListener('change', loadTransfers);

function trRow(it = {}) {
  const tr = document.createElement('tr');
  const p = it.product_id ? products.find((x) => x.id === it.product_id) : null;
  const name = p ? productLabel(p) : (it.description || '');
  tr.innerHTML = `<td><input class="tr-code" placeholder="Opcional" value="${esc((p && p.sku) || it.code || '')}"></td>
    <td><input class="tr-prod" list="productList" placeholder="Busca o escribe uno nuevo" value="${esc(name)}"></td>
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

function openTransferForm() {
  const f = $('#trForm');
  f.reset();
  trPhotoData = null;
  $('#trPreview').classList.add('hidden'); $('#photoHint').classList.remove('hidden');
  $('#trRead').classList.add('hidden'); $('#trReadHint').textContent = '';
  $('#trError').textContent = '';
  $('#trItems').innerHTML = '';
  for (let i = 0; i < 3; i++) trRow();
  f.transfer_date.value = today();
  setTrDir('entrada');
  f.classList.remove('hidden');
  $('#trListCard').classList.add('hidden');
}
function closeTransferForm() { $('#trForm').classList.add('hidden'); $('#trListCard').classList.remove('hidden'); }
$('#trNew').addEventListener('click', openTransferForm);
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
});

$('#trRead').addEventListener('click', async () => {
  const btn = $('#trRead');
  btn.disabled = true; $('#trReadHint').textContent = 'Leyendo la hoja… puede tardar unos segundos.';
  try {
    const r = await api('/api/transfers/read-photo', { method: 'POST', body: { photo: trPhotoData } });
    const f = $('#trForm');
    if (r.number) f.number.value = r.number;
    if (/^\d{4}-\d{2}-\d{2}$/.test(r.date)) f.transfer_date.value = r.date;
    if (r.from_location) f.from_location.value = r.from_location;
    if (r.to_location) f.to_location.value = r.to_location;
    $('#trItems').innerHTML = '';
    r.items.forEach((it) => trRow(it));
    if (!r.items.length) trRow();
    $('#trReadHint').textContent = `Leí ${r.items.length} artículos. Revisa que todo esté bien antes de guardar.`;
  } catch (err) { $('#trReadHint').textContent = err.message; }
  btn.disabled = false;
});

$('#trForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.target;
  $('#trError').textContent = '';
  const items = [];
  for (const tr of $$('#trItems tr')) {
    const label = tr.querySelector('.tr-prod').value.trim();
    if (!label) continue;
    const code = tr.querySelector('.tr-code').value.trim();
    const p = findProduct(label) || (code && products.find((x) => x.sku && x.sku.toLowerCase() === code.toLowerCase()));
    const v = (k) => tr.querySelector('.tr-' + k).value;
    items.push({ product_id: p ? p.id : null, new_product_name: p ? null : label, code, unit: tr.querySelector('.tr-unit').value,
      requested: v('requested'), delivered: v('delivered'), returned: v('returned'), consumed: v('consumed') });
  }
  if (!items.length) { $('#trError').textContent = 'Agrega al menos un artículo'; return; }
  const nuevos = items.filter((i) => !i.product_id).map((i) => i.new_product_name);
  if (nuevos.length && !confirm(`Se crearán estos productos nuevos: ${nuevos.join(', ')}. ¿Continuar?`)) return;
  try {
    await api('/api/transfers', { method: 'POST', body: {
      number: f.number.value, transfer_date: f.transfer_date.value, from_location: f.from_location.value, to_location: f.to_location.value,
      note: f.note.value, consumption_as_sale: f.consumption_as_sale.checked, direction: trDir, photo: trPhotoData, items } });
    await loadProducts();
    closeTransferForm();
    $('#trMonth').value = f.transfer_date.value.slice(0, 7);
    loadTransfers();
  } catch (err) { $('#trError').textContent = err.message; }
});

// ---------- Cierre del día ----------
let clData = null;

async function loadClosing() {
  const date = $('#clDate').value || today();
  $('#clDate').value = date;
  $('#clOk').textContent = ''; $('#clError').textContent = '';
  clData = await api('/api/closing-data?date=' + date);
  const saved = clData.closing;
  const savedCount = new Map(saved ? saved.counts.map((c) => [c.product_id, c.counted]) : []);
  $('#clSavedInfo').textContent = saved
    ? `Ya guardaste el cierre de este día (${new Date(saved.saved_at).toLocaleTimeString('es-CO', { timeStyle: 'short' })}). Si lo guardas otra vez, se reemplaza.`
    : '';
  $('#clBase').value = saved ? saved.base || '' : (localStorage.getItem('inventario-base') || '');
  $('#clCash').value = saved ? saved.cash || '' : '';
  $('#clOther').value = saved ? saved.other || '' : '';
  $('#clNote').value = saved ? saved.note || '' : '';
  $('#clAdjust').checked = saved ? saved.adjusted : true;

  const s = clData.sales;
  const noPrice = s.filter((r) => !r.unit_price).map((r) => r.name);
  $('#clSales').innerHTML = s.length ? `<div class="table-wrap"><table><thead><tr>
      <th>Producto</th><th class="num">Cantidad</th><th class="num">Precio</th><th class="num">Total</th></tr></thead>
    <tbody>${s.map((r) => `<tr><td>${esc(r.name)}</td><td class="num">${fmtNum(r.quantity)} ${esc(r.unit)}</td>
      <td class="num">${r.unit_price ? fmtMoney(r.unit_price) : '—'}</td><td class="num">${fmtMoney(r.total)}</td></tr>`).join('')}
    <tr><td><strong>Total</strong></td><td class="num"><strong>${fmtNum(s.reduce((a, r) => a + r.quantity, 0))}</strong></td><td></td>
      <td class="num"><strong>${fmtMoney(s.reduce((a, r) => a + r.total, 0))}</strong></td></tr></tbody></table></div>
    ${noPrice.length ? `<p class="warn">Sin precio de venta: ${esc(noPrice.join(', '))}. Ponles precio en Productos para que el total en dinero salga completo.</p>` : ''}`
    : '<p class="empty">No hay ventas registradas este día.</p>';

  $('#clCounts').innerHTML = clData.counts.length ? `<div class="table-wrap"><table><thead><tr>
      <th>Producto</th><th class="num">Debería haber</th><th class="num">Conté</th><th class="num">Diferencia</th></tr></thead>
    <tbody>${clData.counts.map((c) => `<tr data-pid="${c.product_id}" data-name="${esc((c.name + ' ' + (c.sku || '')).toLowerCase())}">
      <td>${esc(c.name)}</td><td class="num">${fmtNum(c.expected)} ${esc(c.unit)}</td>
      <td class="num"><input type="number" step="any" min="0" inputmode="decimal" class="cl-count" value="${esc(savedCount.get(c.product_id) ?? '')}"></td>
      <td class="num cl-diff"></td></tr>`).join('')}</tbody></table></div>`
    : '<p class="empty">No hay productos con existencias.</p>';
  $$('#clCounts .cl-count').forEach((i) => i.addEventListener('input', updateClosing));
  updateClosing();
}

function closingNumbers() {
  const salesTotal = clData.sales.reduce((a, r) => a + r.total, 0);
  const counts = [];
  let missingValue = 0, missingUnits = 0, extraUnits = 0;
  for (const tr of $$('#clCounts tr[data-pid]')) {
    const c = clData.counts.find((x) => String(x.product_id) === tr.dataset.pid);
    const v = tr.querySelector('.cl-count').value;
    const cell = tr.querySelector('.cl-diff');
    cell.className = 'num cl-diff';
    if (v === '') { cell.textContent = ''; continue; }
    const diff = Number(v) - c.expected;
    counts.push({ product_id: c.product_id, expected: c.expected, counted: Number(v), price: c.sale_price });
    if (diff < 0) { missingUnits += -diff; missingValue += -diff * Number(c.sale_price || 0); cell.classList.add('diff-neg'); cell.textContent = `Faltan ${fmtNum(-diff)}`; }
    else if (diff > 0) { extraUnits += diff; cell.classList.add('diff-pos'); cell.textContent = `Sobran ${fmtNum(diff)}`; }
    else cell.textContent = 'OK';
  }
  const base = Number($('#clBase').value || 0), cash = Number($('#clCash').value || 0), other = Number($('#clOther').value || 0);
  const expected = base + salesTotal + missingValue;
  return { salesTotal, missingValue, missingUnits, extraUnits, base, cash, other, expected, counted: cash + other, difference: cash + other - expected, counts };
}

function updateClosing() {
  if (!clData) return;
  const k = closingNumbers();
  $('#clStats').innerHTML = [
    ['Ventas registradas', fmtMoney(k.salesTotal)],
    ['Unidades vendidas', fmtNum(clData.sales.reduce((a, r) => a + r.quantity, 0))],
    ['Faltantes en el conteo', fmtNum(k.missingUnits) + ' und'],
    ['Sobrantes en el conteo', fmtNum(k.extraUnits) + ' und'],
  ].map(([l, v]) => `<div class="stat"><div class="label">${l}</div><div class="value">${v}</div></div>`).join('');
  const hasMoney = $('#clCash').value !== '' || $('#clOther').value !== '';
  let result = '';
  if (hasMoney) {
    const d = Math.round(k.difference);
    result = d === 0 ? '<div class="money-result ok">Cuadró exacto</div>'
      : d < 0 ? `<div class="money-result bad">Faltó por cobrar ${fmtMoney(-d)}</div>`
      : `<div class="money-result plus">Sobró ${fmtMoney(d)}</div>`;
  }
  $('#clMoney').innerHTML = `<div class="money-sum">
      <div><span>Base de caja</span><span>${fmtMoney(k.base)}</span></div>
      <div><span>+ Ventas registradas</span><span>${fmtMoney(k.salesTotal)}</span></div>
      ${k.missingValue ? `<div><span>+ Faltantes del conteo (vendidos sin registrar, a precio de venta)</span><span>${fmtMoney(k.missingValue)}</span></div>` : ''}
      <div class="total"><span>Debería haber en caja</span><span>${fmtMoney(k.expected)}</span></div>
      <div><span>Contado (efectivo + transferencias)</span><span>${hasMoney ? fmtMoney(k.counted) : '—'}</span></div>
    </div>${result}`;
}
['#clBase', '#clCash', '#clOther'].forEach((s) => $(s).addEventListener('input', updateClosing));
$('#clDate').addEventListener('change', loadClosing);
$('#clSearch').addEventListener('input', (e) => {
  const q = e.target.value.trim().toLowerCase();
  $$('#clCounts tr[data-pid]').forEach((tr) => tr.classList.toggle('hidden', !!q && !tr.dataset.name.includes(q)));
});
$('#clSave').addEventListener('click', async () => {
  $('#clOk').textContent = ''; $('#clError').textContent = '';
  const k = closingNumbers();
  try { localStorage.setItem('inventario-base', $('#clBase').value); } catch {}
  try {
    await api('/api/closings', { method: 'POST', body: {
      date: $('#clDate').value, base: k.base, cash: k.cash, other: k.other, sales_total: k.salesTotal, missing_value: k.missingValue,
      expected_money: k.expected, difference: k.difference, adjust: $('#clAdjust').checked, counts: k.counts, note: $('#clNote').value } });
    await loadProducts();
    await loadClosing();
    $('#clOk').textContent = 'Cierre guardado.' + ($('#clAdjust').checked && k.counts.length ? ' El inventario quedó igual a lo que contaste.' : '');
  } catch (err) { $('#clError').textContent = err.message; }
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
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});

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
