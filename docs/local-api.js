// =====================================================================
// API local: todo se guarda en este dispositivo (IndexedDB), sin servidor.
// Responde a las mismas rutas /api/... que usaría el servidor, así la
// interfaz (app.js) funciona igual.
// =====================================================================
(function () {
  const DB_NAME = 'inventario';
  const pad = (n) => String(n).padStart(2, '0');
  const dayStr = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const timeStr = (d) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  const emptyState = () => ({ products: [], movements: [], transfers: [], closings: [], counts: [], nextP: 1, nextM: 1, nextT: 1, nextC: 1 });

  // ---------- IndexedDB ----------
  let idb;
  function openDb() {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        req.result.createObjectStore('state');
        req.result.createObjectStore('photos');
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  function tx(store, mode, fn) {
    return new Promise((resolve, reject) => {
      const t = idb.transaction(store, mode);
      const r = fn(t.objectStore(store));
      t.oncomplete = () => resolve(r && r.result);
      t.onerror = () => reject(t.error);
      t.onabort = () => reject(t.error);
    });
  }
  const idbGet = (store, key) => tx(store, 'readonly', (s) => s.get(key));
  const idbPut = (store, key, val) => tx(store, 'readwrite', (s) => s.put(val, key));
  const idbDel = (store, key) => tx(store, 'readwrite', (s) => s.delete(key));
  const idbKeys = (store) => tx(store, 'readonly', (s) => s.getAllKeys());
  const idbClear = (store) => tx(store, 'readwrite', (s) => s.clear());


  // Catálogo de productos del punto. Se agrega una sola vez y solo lo que falte:
  // nunca borra ni cambia productos que ya existan (se comparan por nombre, sin tildes ni espacios).
  const CATALOG_VERSION = 1;
  const CATALOG = [
    ['Gaseosas', ['Coca-Cola', 'Coca-Cola Zero', 'Colombiana', 'Colombiana Zero', 'Sprite']],
    ['Aguas', ['Agua con gas', 'Agua sin gas']],
    ['Cervezas', ['Stella Artois', 'Corona', 'Cola y Pola']],
    ['Bebidas', ['Hatsu', 'H2Oh Limonata', 'H2Oh Lima Limón', 'Bretaña', 'Ginger', 'Gatorade', 'Gatorade Zero', 'Pony Malta']],
    ['Lácteos', ['Bonyurt', 'Avena', 'Yogurt griego']],
    ['Quesos', ['Queso sabana', 'Queso mozzarella', 'Queso holandés', 'Queso campesino'].flatMap((q) => [q + ' · porción', q + ' · media porción'])],
    ['Panadería', ['Pan de yuca', 'Pandebono', 'Almojábana', 'Torta de zanahoria', 'Buñuelo', 'Cinnamon roll', 'Pastel de pollo', 'Pastel de yuca',
      'Arepa de huevo', 'Empanada de carne', 'Palito de queso', 'Sándwich combinado']],
    ['Frutas', ['Papaya', 'Piña', 'Mango'].flatMap((f) => [f + ' · porción', f + ' · media porción'])],
  ];
  const normName = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const ALIASES = { pandeyuca: 'pandeyuca', pandeyucas: 'pandeyuca', pandebonos: 'pandebono', almojabanas: 'almojabana' };
  const key = (s) => { const k = normName(s); return ALIASES[k] || k; };
  function applyCatalog() {
    if ((db.catalogVersion || 0) >= CATALOG_VERSION) return false;
    const have = new Set(db.products.map((p) => key(p.name)));
    for (const [category, names] of CATALOG) {
      for (const name of names) {
        if (have.has(key(name))) continue;
        db.products.push({ id: uid(), sku: null, name, category, unit: 'und', cost_price: 0, sale_price: 0, min_stock: 0, active: true, created_at: new Date().toISOString() });
        have.add(key(name));
      }
    }
    // Si ya existían sin categoría (creados desde una hoja), les pone la del catálogo
    const catOf = new Map(CATALOG.flatMap(([c, names]) => names.map((n) => [key(n), c])));
    for (const p of db.products) if (!p.category && catOf.has(key(p.name))) p.category = catOf.get(key(p.name));
    db.catalogVersion = CATALOG_VERSION;
    return true;
  }

  let db = emptyState();
  const ready = (async () => {
    idb = await openDb();
    db = (await idbGet('state', 'db')) || emptyState();
    // En SEVEN solo te toca hacer las salidas de tu punto; las entradas las hace el otro punto
    for (const t of db.transfers || []) if (t.direction !== 'salida' && t.seven_pending) { t.seven_pending = false; t.seven_done_at = null; }
    // Una sola vez por dispositivo: precios sacados de las ventas de noviembre en SEVEN (solo a los que no tenían)
    // y mínimo de 10 a cada producto que no tenga mínimo
    if (!localStorage.getItem('mig-precios-nov-min10')) {
      const NOV = {"ALA001":3700,"ALA080":2500,"ZK002":5500,"CCF004":4400,"BCE030":9500,"ZP302":9700,"BCE007":5500,"BHI050":9000,"BCE009":4500,"BCE010":7500,"ZK008":5400,"CCF064":12000,"CCF065":12000,"CCF063":12000,"CCF066":12000,"CCF017":2300,"CCF018":6100,"BLG011":147000,"BHI023":3600,"CCF022":9200,"BHI014":3300,"ZJ004":6500,"CCF025":4200,"ZK056":8600,"CCF028":3900,"ZD063":6800,"CCF031":7900,"CCF035":6200,"CCF036":4500,"BHI031":11000,"ZD081":6800,"BHI018":4900,"ZD085":8700,"ZV280":26000,"CCF039":7000,"BHI021":6500,"ALA058":4100,"AVC003":5200};
      let ch = false;
      for (const pr of db.products || []) {
        if (!Number(pr.sale_price) && NOV[pr.sku]) { pr.sale_price = NOV[pr.sku]; ch = true; }
        if (!Number(pr.min_stock)) { pr.min_stock = 10; ch = true; }
      }
      if (ch) await idbPut('state', 'db', db);
      localStorage.setItem('mig-precios-nov-min10', '1');
    }
    if (applyCatalog()) await idbPut('state', 'db', db);
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  })();
  // Ids únicos entre equipos (para poder sincronizar sin choques)
  let lastUid = 0;
  const uid = () => { let v = Date.now() * 1000 + Math.floor(Math.random() * 1000); if (v <= lastUid) v = lastUid + 1; lastUid = v; return v; };
  let afterSave = null;
  const save = async () => { await idbPut('state', 'db', db); if (afterSave) afterSave(); };

  // Fotos: se guardan como Blob; para mostrarlas se crea una URL local
  const photoUrls = new Map();
  async function photoUrl(id) {
    if (photoUrls.has(id)) return photoUrls.get(id);
    const blob = await idbGet('photos', id);
    const url = blob ? URL.createObjectURL(blob) : null;
    photoUrls.set(id, url);
    return url;
  }
  const dataUrlToBlob = (dataUrl) => fetchOriginal(dataUrl).then((r) => r.blob());
  const blobToDataUrl = (blob) => new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onload = () => resolve(fr.result);
    fr.onerror = () => reject(fr.error);
    fr.readAsDataURL(blob);
  });

  // ---------- Lógica ----------
  const signed = (m) => (m.type === 'salida' ? -m.quantity : m.quantity);
  const stockOf = (pid) => db.movements.reduce((s, m) => (m.product_id === pid ? s + signed(m) : s), 0);
  const pById = (id) => db.products.find((p) => p.id === Number(id));
  // Conteos. Los hechos antes de guardar conteos (solo quedaron como ajustes "Conteo rápido") se arman desde esos ajustes,
  // agrupados por la hora en que se guardaron; de esos solo se conocen los productos que tenían diferencia.
  const isCountMov = (m) => m.type === 'ajuste' && /^Conteo rápido/.test(m.note || '');
  const countMovOf = (m, c) => (c.rebuilt ? isCountMov(m) && !m.count_id && m.occurred_at === c.at : m.count_id === c.id);
  function allCounts() {
    const list = (db.counts || []).map((c) => ({ ...c }));
    const old = new Map();
    for (const m of db.movements) if (isCountMov(m) && !m.count_id) old.set(m.occurred_at, (old.get(m.occurred_at) || []).concat(m));
    for (const [at, ms] of old) {
      const own = new Set(ms.map((m) => m.id)), byP = new Map();
      for (const m of ms) byP.set(m.product_id, (byP.get(m.product_id) || 0) + m.quantity);
      const counts = [...byP].map(([pid, diff]) => {
        const expected = db.movements.reduce((s, m) => (m.product_id === pid && !own.has(m.id) && m.occurred_at <= at ? s + signed(m) : s), 0);
        return { product_id: pid, expected: Math.round(expected * 1000) / 1000, counted: Math.round((expected + diff) * 1000) / 1000 };
      });
      list.push({ id: Date.parse(at), at, counts, rebuilt: true });
    }
    return list.map((c) => {
      const rows = c.counts.map((r) => {
        const p = pById(r.product_id) || { name: '?', unit: '', sale_price: 0 }, diff = Math.round((r.counted - r.expected) * 1000) / 1000;
        return { ...r, name: p.name, unit: p.unit, sku: p.sku || null, price: Number(p.sale_price) || 0, diff, value: diff * (Number(p.sale_price) || 0) };
      }).sort((a, b) => a.name.localeCompare(b.name, 'es'));
      const sum = (f) => rows.reduce((s, r) => s + f(r), 0);
      return { ...c, date: dayStr(new Date(c.at)), time: timeStr(new Date(c.at)), counts: rows, total: rows.length,
        missing: sum((r) => (r.diff < 0 ? -r.diff : 0)), extra: sum((r) => (r.diff > 0 ? r.diff : 0)),
        missing_value: sum((r) => (r.diff < 0 ? -r.value : 0)), extra_value: sum((r) => (r.diff > 0 ? r.value : 0)),
        with_diff: rows.filter((r) => r.diff).length };
    }).sort((a, b) => b.at.localeCompare(a.at));
  }
  const view = (m) => {
    const p = pById(m.product_id) || { name: '?', unit: '' }, d = new Date(m.occurred_at);
    return { ...m, product_name: p.name, unit: p.unit, local_time: `${dayStr(d)} ${timeStr(d)}`, day: dayStr(d), time: timeStr(d) };
  };
  const err = (msg, status = 400) => { const e = new Error(msg); e.status = status; throw e; };
  const n = (v, def = 0) => (v === undefined || v === null || v === '' ? def : Number(v));
  const txt = (v) => String(v ?? '').trim() || null;

// Clave tolerante para nombres: sin tildes ni mayúsculas, sin "de/la/el...", sin plurales y sin importar el orden
  const STOP_WORDS = new Set(['de', 'del', 'la', 'las', 'el', 'los', 'y', 'con', 'en', 'al', 'x']);
  const nameTokens = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/[^a-z0-9/]+/g, ' ').split(' ').filter((w) => w && !STOP_WORDS.has(w))
    .map((w) => { if (w.length > 3) w = w.replace(/s$/, ''); if (w.length > 3) w = w.replace(/e$/, ''); return w.replace(/(.)\1+/g, '$1'); });
  const nameKey = (s) => nameTokens(s).sort().join(' ');
  // Grupos de productos que parecen el mismo
  function dupGroups() {
    const act = db.products.filter((x) => x.active);
    const compact = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
    const parent = new Map(act.map((x) => [x.id, x.id]));
    const find = (i) => (parent.get(i) === i ? i : find(parent.get(i)));
    const exact = new Set();
    for (let i = 0; i < act.length; i++) for (let j = i + 1; j < act.length; j++) {
      const a = act[i], b = act[j];
      const ka = nameTokens(a.name), kb = nameTokens(b.name);
      const same = nameKey(a.name) === nameKey(b.name);
      const [s, l] = ka.length <= kb.length ? [ka, kb] : [kb, ka];
      const subset = s.length >= 1 && s.some((w) => w.length >= 4) && s.every((w) => l.includes(w));
      const ca = compact(a.name), cb = compact(b.name);
      const prefix = Math.min(ca.length, cb.length) >= 6 && (ca.startsWith(cb) || cb.startsWith(ca) || ca.replace(/de/g, '').startsWith(cb.replace(/de/g, '')) || cb.replace(/de/g, '').startsWith(ca.replace(/de/g, '')));
      // Dos productos con código distinto de SEVEN son productos distintos (Gatorade / Gatorade sin azúcar)
      const bothCoded = a.sku && b.sku && a.sku !== b.sku;
      if (same || (!bothCoded && (subset || prefix))) { parent.set(find(a.id), find(b.id)); if (same) { exact.add(a.id); exact.add(b.id); } }
    }
    const groups = new Map();
    for (const x of act) { const r = find(x.id); groups.set(r, (groups.get(r) || []).concat(x)); }
    return [...groups.values()].filter((ps) => ps.length > 1).map((ps) => ({ ps, exact: ps.every((x) => exact.has(x.id)) }));
  }
  function productFields(b, id) {
    const name = txt(b.name); if (!name) err('El nombre es obligatorio');
    const dup = db.products.find((p) => p.active && p.id !== id && nameKey(p.name) === nameKey(name));
    if (dup) err(`Ya existe "${dup.name}". Usa ese producto en vez de crear otro.`);
    const sku = txt(b.sku);
    if (sku && db.products.some((p) => p.active && p.sku && p.sku.toLowerCase() === sku.toLowerCase() && p.id !== id)) err('Ya existe un producto con ese código');
    return { sku, name, category: txt(b.category), unit: txt(b.unit) || 'und', cost_price: n(b.cost_price), sale_price: n(b.sale_price), min_stock: n(b.min_stock) };
  }

  function report(month) {
    const ms = db.movements.map(view).filter((m) => m.day.slice(0, 7) === month).sort((a, b) => a.occurred_at.localeCompare(b.occurred_at) || a.id - b.id);
    const days = new Map(), totals = { entradas: 0, salidas: 0, ajustes: 0, compras_valor: 0, ventas_valor: 0, movimientos: ms.length };
    for (const m of ms) {
      if (!days.has(m.day)) days.set(m.day, { day: m.day, movements: [], entradas: 0, salidas: 0, ajustes: 0, compras_valor: 0, ventas_valor: 0 });
      const d = days.get(m.day), v = m.quantity * (m.unit_price || 0);
      if (!m.private) d.movements.push(m); else totals.movimientos--;
      if (m.type === 'entrada') { d.entradas += m.quantity; d.compras_valor += v; totals.entradas += m.quantity; totals.compras_valor += v; }
      if (m.type === 'salida') { d.salidas += m.quantity; d.ventas_valor += v; totals.salidas += m.quantity; totals.ventas_valor += v; }
      if (m.type === 'ajuste') { d.ajustes += m.quantity; totals.ajustes += m.quantity; }
    }
    const rows = new Map();
    for (const m of db.movements) {
      const mm = dayStr(new Date(m.occurred_at)).slice(0, 7);
      if (mm > month) continue;
      const p = pById(m.product_id); if (!p) continue;
      if (!rows.has(p.id)) rows.set(p.id, { id: p.id, name: p.name, unit: p.unit, inicial: 0, entradas: 0, salidas: 0, ajustes: 0 });
      const r = rows.get(p.id);
      if (mm < month) r.inicial += signed(m);
      else r[m.type === 'entrada' ? 'entradas' : m.type === 'salida' ? 'salidas' : 'ajustes'] += m.quantity;
    }
    const products = [...rows.values()].map((r) => ({ ...r, final: r.inicial + r.entradas - r.salidas + r.ajustes }))
      .filter((p) => p.inicial || p.entradas || p.salidas || p.ajustes).sort((a, b) => a.name.localeCompare(b.name));
    return { month, totals, days: [...days.values()], products };
  }

  function reportCsv(month) {
    const rep = report(month);
    const esc = (v) => { const s = v == null ? '' : String(v); return /[";\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
    const lines = ['Fecha;Hora;Producto;Tipo;Cantidad;Unidad;Precio unitario;Valor;Nota'];
    for (const d of rep.days) for (const m of d.movements) {
      lines.push([m.day, m.time, m.product_name, m.type, m.quantity, m.unit, m.unit_price ?? '', m.unit_price ? m.quantity * m.unit_price : '', m.note].map(esc).join(';'));
    }
    lines.push('', 'Resumen por producto;Inicial;Entradas;Salidas;Ajustes;Final');
    for (const p of rep.products) lines.push([p.name, p.inicial, p.entradas, p.salidas, p.ajustes, p.final].map(esc).join(';'));
    return '﻿' + lines.join('\r\n');
  }

  async function handle(method, url, body) {
    await ready;
    const u = new URL(url, location.href), path = u.pathname.replace(/^.*?(\/api\/)/, '/api/'), q = Object.fromEntries(u.searchParams);
    let m;
    if (path === '/api/me') return { ok: true, local: true, photoReading: !!claudeKey() };

    // Productos
    if (path === '/api/products' && method === 'GET')
      return db.products.filter((p) => p.active).map((p) => ({ ...p, stock: stockOf(p.id) })).sort((a, b) => a.name.localeCompare(b.name));
    if (path === '/api/products' && method === 'POST') {
      const p = { id: uid(), ...productFields(body), active: true, created_at: new Date().toISOString() };
      db.products.push(p);
      if (n(body.initial_stock) > 0) db.movements.push({ id: uid(), product_id: p.id, type: 'entrada', quantity: n(body.initial_stock), unit_price: p.cost_price, note: 'Inventario inicial', occurred_at: new Date().toISOString() });
      await save(); return p;
    }
    if ((m = path.match(/^\/api\/products\/(\d+)$/))) {
      const p = pById(m[1]); if (!p) err('Producto no encontrado', 404);
      if (method === 'PUT') { Object.assign(p, productFields(body, p.id)); await save(); return p; }
      if (method === 'DELETE') { p.active = false; await save(); return { ok: true }; }
    }

    // Movimientos
    if (path === '/api/movements' && method === 'GET') {
      // Lo privado (fiado y consumo propio) no se lista aquí: solo se ve dentro de Privado. Igual descuenta del inventario.
      let rows = db.movements.filter((m) => !m.private).map(view);
      if (q.from) rows = rows.filter((r) => r.day >= q.from);
      if (q.to) rows = rows.filter((r) => r.day <= q.to);
      if (q.product_id) rows = rows.filter((r) => r.product_id === Number(q.product_id));
      return rows.sort((a, b) => b.occurred_at.localeCompare(a.occurred_at) || b.id - a.id).slice(0, Math.min(Number(q.limit) || 200, 2000));
    }
    if (path === '/api/movements' && method === 'POST') {
      const b = body, p = pById(b.product_id); if (!p) err('Producto no encontrado');
      if (!['entrada', 'salida', 'ajuste'].includes(b.type)) err('Tipo de movimiento inválido');
      const qty = n(b.quantity, NaN);
      if (!Number.isFinite(qty) || qty === 0) err('La cantidad debe ser distinta de cero');
      if (b.type !== 'ajuste' && qty < 0) err('La cantidad debe ser positiva');
      const st = stockOf(p.id);
      if (b.type === 'salida' && qty > st && !b.force) err(`Stock insuficiente: hay ${st} ${p.unit}`);
      const price = b.unit_price === '' || b.unit_price == null ? (b.type === 'salida' ? p.sale_price : b.type === 'entrada' ? p.cost_price : null) : n(b.unit_price);
      const occurred = b.occurred_at ? new Date(b.occurred_at) : new Date();
      if (isNaN(occurred)) err('Fecha inválida');
      const mv = { id: uid(), product_id: p.id, type: b.type, quantity: qty, unit_price: price, note: txt(b.note), occurred_at: occurred.toISOString() };
      db.movements.push(mv); await save(); return mv;
    }
    if ((m = path.match(/^\/api\/movements\/(\d+)$/)) && method === 'DELETE') {
      db.movements = db.movements.filter((x) => x.id !== Number(m[1])); await save(); return { ok: true };
    }

    // Reporte
    if (path === '/api/report') { if (!/^\d{4}-\d{2}$/.test(q.month || '')) err('Mes inválido'); return report(q.month); }

    // Traspasos
    if (path === '/api/transfers' && method === 'GET') {
      const list = db.transfers.filter((t) => q.incomplete === '1' ? t.incomplete : q.pending === '1' ? (t.direction === 'salida' && t.seven_pending && !t.seven_done_at)
        : (!q.month || t.transfer_date.slice(0, 7) === q.month) && (!q.direction || t.direction === q.direction))
        .sort((a, b) => b.transfer_date.localeCompare(a.transfer_date) || b.id - a.id);
      return Promise.all(list.map(async (t) => {
        const url2 = t.has_photo ? await photoUrl(t.id) : null;
        return { ...t, seven_pending: t.direction === 'salida' && !!t.seven_pending, has_photo: !!url2, photo_url: url2, items: t.items.map((i) => ({ ...i, name: (pById(i.product_id) || {}).name })) };
      }));
    }
    if (path === '/api/frequent') {
      const score = new Map();
      const add = (id, w) => { const p = pById(id); if (p && p.active) score.set(p.id, (score.get(p.id) || 0) + w); };
      for (const t of db.transfers) if (!q.direction || t.direction === q.direction) for (const i of t.items) add(i.product_id, 3);
      for (const m of db.movements) if (m.type === 'salida' && !m.transfer_id) add(m.product_id, 1);
      return [...score.entries()].sort((a, b) => b[1] - a[1]).slice(0, Number(q.limit) || 12).map(([id]) => id);
    }
    if (path === '/api/transfers/read-photo') return readPhoto(body.photo);
    const putM = path.match(/^\/api\/transfers\/(\d+)$/);
    if ((path === '/api/transfers' && method === 'POST') || (putM && method === 'PUT')) {
      const b = body;
      const prev = putM ? db.transfers.find((t) => t.id === Number(putM[1])) : null;
      if (putM && !prev) err('Hoja no encontrada');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(b.transfer_date || '')) err('La fecha de la hoja es obligatoria');
      const items = (b.items || []).filter((it) => it.product_id || txt(it.new_product_name));
      const draft = !items.length;
      if (draft && !b.photo && !(prev && prev.has_photo)) err('Agrega al menos un artículo, o toma la foto para completarla después');
      const dir = b.direction === 'salida' ? 'salida' : 'entrada';
      if (!prev) {
        const sig = J({ dir, d: b.transfer_date, n: txt(b.number), f: txt(b.from_location), t: txt(b.to_location), i: items.map((it) => [it.product_id || txt(it.new_product_name), n(it.requested), n(it.delivered), n(it.returned), n(it.consumed)]), ph: !!b.photo });
        const twin = db.transfers.find((t) => t.sig === sig && Date.now() - new Date(t.created_at) < 120000);
        if (twin) return { id: twin.id, duplicate: true };
        const same = txt(b.number) && db.transfers.find((t) => t.direction === dir && t.number === txt(b.number));
        if (same && !b.force) err(`Ya existe la hoja No. ${same.number}, con fecha ${new Date(same.transfer_date + 'T12:00:00').toLocaleDateString('es-CO', { day: 'numeric', month: 'long', year: 'numeric' })}. En Traspasos está en ese mes, o búscala por el número.`, 409);
        b._sig = sig;
      }
      const consumptionAsSale = false; // las ventas entran solo por los archivos de SEVEN
      const tid = prev ? prev.id : uid();
      const place = dir === 'entrada' ? (b.from_location ? ' de ' + b.from_location : '') : (b.to_location ? ' a ' + b.to_location : '');
      const label = `Traspaso${b.number ? ' No. ' + b.number : ''}${place}`;
      const [y, mo, d] = b.transfer_date.split('-').map(Number);
      const ts = b.transfer_date === dayStr(new Date()) ? new Date() : new Date(y, mo - 1, d, 12, 0);
      // Validar todo antes de cambiar nada
      for (const it of items) {
        if (['requested', 'delivered', 'returned', 'consumed'].some((k) => !Number.isFinite(n(it[k])) || n(it[k]) < 0)) err('Las cantidades deben ser números positivos');
      }
      const newProducts = [], newMovs = [], tItems = [];
      for (const it of items) {
        const code = txt(it.code);
        let p = it.product_id ? pById(it.product_id)
          : (code && db.products.concat(newProducts).find((x) => x.sku && x.sku.toLowerCase() === code.toLowerCase()))
            || db.products.concat(newProducts).find((x) => x.active && nameKey(x.name) === nameKey(it.new_product_name));
        if (!p && it.product_id) err('Producto no encontrado');
        if (!p) {
          p = { id: uid(), sku: code, name: txt(it.new_product_name), category: dir === 'entrada' ? txt(b.from_location) : null,
            unit: txt(it.unit) || 'und', cost_price: 0, sale_price: 0, min_stock: 0, active: true, created_at: new Date().toISOString() };
          newProducts.push(p);
        }
        const v = (k) => n(it[k]);
        tItems.push({ product_id: p.id, code: code || p.sku, unit: txt(it.unit) || p.unit, requested: v('requested'), delivered: v('delivered'), returned: v('returned'), consumed: v('consumed') });
        const mv = (type, qty, price, note) => newMovs.push({ product_id: p.id, type, quantity: qty, unit_price: price, note, occurred_at: ts.toISOString(), transfer_id: tid });
        if (dir === 'entrada') {
          if (v('delivered') > 0) mv('entrada', v('delivered'), p.cost_price, label);
          if (v('returned') > 0) mv('salida', v('returned'), null, 'Devolución · ' + label);
          if (consumptionAsSale && v('consumed') > 0) mv('salida', v('consumed'), p.sale_price, 'Consumo · ' + label);
        } else {
          if (v('delivered') > 0) mv('salida', v('delivered'), null, label);
          if (v('returned') > 0) mv('entrada', v('returned'), null, 'Devolución · ' + label);
        }
      }
      if (b.photo) {
        if (!/^data:image\/(jpeg|png|webp);base64,/.test(b.photo)) err('Formato de foto no válido');
        await idbPut('photos', tid, await dataUrlToBlob(b.photo));
        const oldUrl = photoUrls.get(tid); if (oldUrl) URL.revokeObjectURL(oldUrl); photoUrls.delete(tid);
      }
      if (prev) {
        db.movements = db.movements.filter((x) => x.transfer_id !== tid);
        db.transfers = db.transfers.filter((t) => t.id !== tid);
      }
      db.products.push(...newProducts);
      for (const mv of newMovs) db.movements.push({ id: uid(), ...mv });
      db.transfers.push({ id: tid, direction: dir, number: txt(b.number), from_location: txt(b.from_location), to_location: txt(b.to_location),
        transfer_date: b.transfer_date, note: txt(b.note), consumption_as_sale: consumptionAsSale, has_photo: !!b.photo || !!(prev && prev.has_photo), items: tItems,
        created_at: prev ? prev.created_at : new Date().toISOString(), incomplete: draft, ...(b._sig ? { sig: b._sig } : {}),
        seven_pending: dir === 'salida' && !!b.seven_pending, seven_done_at: dir === 'salida' && b.seven_pending && prev ? prev.seven_done_at || null : null });
      await save();
      return { id: tid };
    }
    // Marcar como hecho (o pendiente) en SEVEN
    if ((m = path.match(/^\/api\/transfers\/(\d+)\/seven$/)) && method === 'POST') {
      const t = db.transfers.find((x) => x.id === Number(m[1]));
      if (!t) err('Hoja no encontrada');
      if (t.direction !== 'salida') err('Las entradas las registra en SEVEN el otro punto');
      t.seven_pending = true;
      t.seven_done_at = body.done ? new Date().toISOString() : null;
      await save();
      return { ok: true };
    }
    if ((m = path.match(/^\/api\/transfers\/(\d+)$/)) && method === 'DELETE') {
      const tid = Number(m[1]);
      db.transfers = db.transfers.filter((t) => t.id !== tid);
      db.movements = db.movements.filter((x) => x.transfer_id !== tid);
      await save();
      await idbDel('photos', tid);
      const old = photoUrls.get(tid); if (old) URL.revokeObjectURL(old); photoUrls.delete(tid);
      return { ok: true };
    }

    // Cierre del día
    if (path === '/api/closing-data') {
      const date = q.date;
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date || '')) err('Fecha inválida');
      const dayOf = (m) => dayStr(new Date(m.occurred_at));
      const closing = (db.closings || []).find((c) => c.date === date) || null;
      // Lo que debería haber al final del día, sin contar el ajuste de un cierre ya guardado ese día
      const stockAt = (pid) => db.movements.reduce((s, m) => (m.product_id === pid && dayOf(m) <= date && !(closing && m.closing_id === closing.id) ? s + signed(m) : s), 0);
      const todays = db.movements.filter((m) => dayOf(m) === date);
      const sales = new Map();
      for (const m of todays) {
        // Ventas: salidas registradas a mano y el "Consumo" de las hojas de traspaso
        if (m.type !== 'salida' || m.closing_id || m.private === 'propio') continue;
        if (m.transfer_id && !/^Consumo/.test(m.note || '')) continue;
        const p = pById(m.product_id); if (!p) continue;
        const price = m.unit_price || p.sale_price || 0; // si se vendió sin precio, usa el precio actual del producto
        const k = p.id + ':' + price;
        if (!sales.has(k)) sales.set(k, { product_id: p.id, name: p.name, unit: p.unit, quantity: 0, unit_price: price, total: 0 });
        const r = sales.get(k); r.quantity += m.quantity; r.total += m.quantity * price;
      }
      const moved = new Set(todays.map((m) => m.product_id));
      const counts = db.products.filter((p) => p.active)
        .map((p) => ({ product_id: p.id, name: p.name, sku: p.sku, unit: p.unit, sale_price: p.sale_price, expected: stockAt(p.id), moved_today: moved.has(p.id) }))
        .sort((a, b) => (b.moved_today - a.moved_today) || a.name.localeCompare(b.name));
      return { date, sales: [...sales.values()].sort((a, b) => a.name.localeCompare(b.name)), counts, closing };
    }
    if (path === '/api/closings' && method === 'GET') {
      return (db.closings || []).filter((c) => !q.month || c.date.slice(0, 7) === q.month).sort((a, b) => b.date.localeCompare(a.date));
    }
    // Conteos: cada conteo queda guardado con lo que había en el sistema, lo contado y la diferencia
    if (path === '/api/counts' && method === 'GET') {
      return allCounts().filter((c) => !q.month || c.date.slice(0, 7) === q.month);
    }
    if ((m = path.match(/^\/api\/counts\/(\d+)$/)) && method === 'DELETE') {
      const id = Number(m[1]);
      const c = allCounts().find((x) => x.id === id); if (!c) err('Conteo no encontrado', 404);
      db.counts = (db.counts || []).filter((x) => x.id !== id);
      db.movements = db.movements.filter((x) => !countMovOf(x, c));
      await save(); return { ok: true };
    }
    // Conteo rápido: deja el inventario igual a lo contado con ajustes
    if (path === '/api/count' && method === 'POST') {
      const when = new Date().toISOString(), id = uid();
      let n2 = 0;
      const rows = [];
      for (const c of body.counts || []) {
        const pr = pById(c.product_id), counted = Number(c.counted);
        if (!pr || !Number.isFinite(counted) || counted < 0) continue;
        const expected = Math.round(stockOf(pr.id) * 1000) / 1000;
        const diff = Math.round((counted - expected) * 1000) / 1000;
        rows.push({ product_id: pr.id, expected, counted });
        if (diff) { db.movements.push({ id: uid(), product_id: pr.id, type: 'ajuste', quantity: diff, unit_price: null, note: `Conteo rápido: ${diff < 0 ? 'faltante' : 'sobrante'}`, occurred_at: when, count_id: id }); n2++; }
      }
      if (!rows.length) err('No hay nada contado');
      db.counts = (db.counts || []).concat({ id, at: when, counts: rows, note: txt(body.note) });
      await save();
      return { id, adjusted: n2 };
    }
    if (path === '/api/closings' && method === 'POST') {
      const b = body;
      if (!/^\d{4}-\d{2}-\d{2}$/.test(b.date || '')) err('Fecha inválida');
      db.closings = db.closings || [];
      const old = db.closings.find((c) => c.date === b.date);
      const id = old ? old.id : uid();
      const counts = (b.counts || []).filter((c) => c.counted !== '' && c.counted != null)
        .map((c) => ({ product_id: Number(c.product_id), name: (pById(c.product_id) || {}).name, expected: n(c.expected), counted: n(c.counted) }));
      if (counts.some((c) => !Number.isFinite(c.counted) || c.counted < 0)) err('Las cantidades contadas deben ser números positivos');
      // Reemplaza los ajustes de un cierre anterior del mismo día
      db.movements = db.movements.filter((m) => m.closing_id !== id);
      const [y, mo, d] = b.date.split('-').map(Number);
      const ts = b.date === dayStr(new Date()) ? new Date() : new Date(y, mo - 1, d, 23, 59);
      if (b.adjust) {
        for (const c of counts) {
          const diff = c.counted - c.expected;
          if (diff !== 0) db.movements.push({ id: uid(), product_id: c.product_id, type: 'ajuste', quantity: diff, unit_price: null,
            note: `Cierre del día ${b.date}: ${diff < 0 ? 'faltante' : 'sobrante'}`, occurred_at: ts.toISOString(), closing_id: id });
        }
      }
      const rec = { id, date: b.date, units_sold: n(b.units_sold), missing_units: n(b.missing_units), extra_units: n(b.extra_units), adjusted: !!b.adjust,
        counts, note: txt(b.note), saved_at: new Date().toISOString() };
      db.closings = db.closings.filter((c) => c.date !== b.date).concat(rec);
      await save();
      return rec;
    }
    if ((m = path.match(/^\/api\/closings\/(\d+)$/)) && method === 'DELETE') {
      const id = Number(m[1]);
      db.closings = (db.closings || []).filter((c) => c.id !== id);
      db.movements = db.movements.filter((x) => x.closing_id !== id);
      await save(); return { ok: true };
    }
    err('No encontrado', 404);
  }

  const fetchOriginal = window.fetch.bind(window);
  window.fetch = async (url, opts = {}) => {
    const s = String(url);
    if (!/\/api\//.test(s) || s.startsWith('data:')) return fetchOriginal(url, opts);
    const method = (opts.method || 'GET').toUpperCase();
    try {
      const data = await handle(method, s, opts.body ? JSON.parse(opts.body) : {});
      return new Response(JSON.stringify(data), { status: 200, headers: { 'Content-Type': 'application/json' } });
    } catch (e) {
      console.error(e);
      return new Response(JSON.stringify({ error: e.status ? e.message : 'Error guardando los datos: ' + e.message }), { status: e.status || 500, headers: { 'Content-Type': 'application/json' } });
    }
  };

  // ---------- Archivos: CSV, respaldo y restauración ----------
  function download(name, blob) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.parentNode.removeChild(a); }, 1000);
  }

  window.localStore = {
    async downloadCsv(month) {
      await ready;
      download(`inventario-${month}.csv`, new Blob([reportCsv(month)], { type: 'text/csv;charset=utf-8' }));
    },
    async backup() {
      await ready;
      const photos = {};
      for (const k of await idbKeys('photos')) photos[k] = await blobToDataUrl(await idbGet('photos', k));
      const data = { app: 'inventario', version: 1, exported_at: new Date().toISOString(), state: db, photos };
      const stamp = dayStr(new Date()) + '-' + timeStr(new Date()).replace(':', '');
      download(`respaldo-inventario-${stamp}.json`, new Blob([JSON.stringify(data)], { type: 'application/json' }));
      localStorage.setItem('inventario-last-backup', new Date().toISOString());
    },
    async restore(file) {
      await ready;
      const data = JSON.parse(await file.text());
      if (data.app !== 'inventario' || !data.state || !Array.isArray(data.state.products)) throw new Error('Ese archivo no es un respaldo de esta app');
      await idbClear('photos');
      for (const [k, v] of Object.entries(data.photos || {})) await idbPut('photos', /^\d+$/.test(k) ? Number(k) : k, await dataUrlToBlob(v));
      db = { ...emptyState(), ...data.state };
      await save();
      photoUrls.clear();
      return { products: db.products.length, movements: db.movements.length, transfers: db.transfers.length, closings: (db.closings || []).length };
    },
    lastBackup() {
      try { return localStorage.getItem('inventario-last-backup'); } catch { return null; }
    },
    parseNdr,
    // mode: 'zero' (todo en 0), 'count' (solo la toma física del 01/12) o 'keep' (las cantidades de ahora)
    async resetData(mode) {
      await ready;
      const keepStock = mode === 'keep';
      const stock = new Map(db.products.map((p) => [p.id, stockOf(p.id)]));
      const counted = mode === 'count' ? db.movements.filter((m) => /^Inventario inicial \(toma física/.test(m.note || '')) : [];
      db.movements = counted; db.transfers = []; db.closings = []; db.counts = []; db.salesImports = [];
      if (db.priv) db.priv.debts = [];
      const now = new Date().toISOString();
      if (keepStock) for (const p of db.products) {
        const q = Math.round((stock.get(p.id) || 0) * 1000) / 1000;
        if (q > 0) db.movements.push({ id: uid(), product_id: p.id, type: 'entrada', quantity: q, unit_price: null, note: 'Inventario inicial', occurred_at: now });
      }
      await idbClear('photos');
      for (const u of photoUrls.values()) URL.revokeObjectURL(u);
      photoUrls.clear();
      await save();
      return { products: db.products.length, movements: db.movements.length };
    },
    sync: {
      config: () => syncCfg(),
      status: () => syncState,
      // Conecta este equipo. Si la nube ya tiene datos y este equipo también, pide elegir.
      async connect(repo, token) {
        await ready;
        repo = String(repo || '').trim().replace(/^https?:\/\/github\.com\//, '').replace(/\.git$/, '').replace(/\/$/, '');
        if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) err('Escribe el repositorio así: usuario/nombre');
        token = String(token || '').trim();
        if (!token) err('Pega el token');
        const r = await gh('GET', `/repos/${repo}`, null, token);
        if (!r.private) err('Ese repositorio es público. Debe ser privado para guardar tus datos.');
        localStorage.setItem('inventario-sync', JSON.stringify({ repo, token, branch: r.default_branch || 'main' }));
        const tree = await remoteTree();
        const hasRemote = tree.some((t) => t.path === 'datos.json');
        const hasLocal = db.movements.length > 0 || db.transfers.length > 0;
        if (hasRemote && hasLocal) return { needsChoice: true };
        await syncNow(hasRemote ? 'cloud' : 'local');
        return { ok: true };
      },
      async choose(mode) { await ready; await syncNow(mode); },
      async disconnect() { localStorage.removeItem('inventario-sync'); await idbDel('state', 'base'); setSync({ state: 'off' }); },
      now: () => syncNow(),
    },
    // Juntar productos repetidos: todo lo del resto pasa al que se queda; los otros quedan inactivos
    async mergeProducts(keepId, otherIds) {
      await ready;
      const keep = pById(Number(keepId)); if (!keep) err('Producto no encontrado');
      const others = (otherIds || []).map(Number).filter((id) => id !== keep.id).map(pById).filter(Boolean);
      if (!others.length) err('Elige al menos otro producto para juntar');
      const ids = new Set(others.map((x) => x.id));
      for (const m of db.movements) if (ids.has(m.product_id)) m.product_id = keep.id;
      for (const t of db.transfers) for (const i of t.items) if (ids.has(i.product_id)) i.product_id = keep.id;
      for (const d of (db.priv && db.priv.debts) || []) if (ids.has(d.product_id)) d.product_id = keep.id;
      for (const c of [...(db.closings || []), ...(db.counts || [])]) for (const x of c.counts || []) if (ids.has(x.product_id)) x.product_id = keep.id;
      for (const v of Object.values(db.salesMap || {})) if (v && ids.has(v.product_id)) v.product_id = keep.id;
      for (const o of others) {
        if (!Number(keep.sale_price) && Number(o.sale_price)) keep.sale_price = o.sale_price;
        if (!Number(keep.cost_price) && Number(o.cost_price)) keep.cost_price = o.cost_price;
        if (!keep.sku && o.sku) keep.sku = o.sku;
        if (!keep.category && o.category) keep.category = o.category;
        keep.min_stock = Math.max(Number(keep.min_stock) || 0, Number(o.min_stock) || 0);
        o.active = false; o.merged_into = keep.id;
      }
      await save();
      return { keep: keep.id, merged: others.length, stock: stockOf(keep.id) };
    },
    // Revisión de datos: repetidos, fechas raras, negativos y cosas que no cuadran. No cambia nada.
    async audit() {
      await ready;
      const out = [];
      const add = (level, title, detail, ref) => out.push({ level, title, detail, ref: ref || null });
      const today = dayStr(new Date());
      const fmt = (d) => new Date(d + 'T12:00:00').toLocaleDateString('es-CO', { day: 'numeric', month: 'short', year: 'numeric' });
      const pname = (id) => (pById(id) || {}).name || 'producto borrado';
      const trLabel = (t) => `${t.direction === 'salida' ? 'Salida' : 'Entrada'} ${t.number ? 'No. ' + t.number : 'sin número'} (${fmt(t.transfer_date)})`;
      const countDay = db.movements.filter((m) => /^Inventario inicial \(toma física/.test(m.note || '')).map((m) => dayStr(new Date(m.occurred_at))).sort()[0] || null;
      // 1. Hojas con el mismo número
      const byNum = new Map();
      for (const t of db.transfers) if (t.number) { const k = t.direction + '|' + t.number; byNum.set(k, (byNum.get(k) || []).concat(t)); }
      for (const ts of byNum.values()) if (ts.length > 1)
        add('error', `Hoja No. ${ts[0].number} repetida ${ts.length} veces`, ts.map((t) => `${fmt(t.transfer_date)}: ${t.items.map((i) => `${i.delivered} ${pname(i.product_id)}`).join(', ') || 'sin productos'}`).join(' · '), { transfer: ts[0].id });
      // 2. Hojas iguales (mismo día, misma ruta y mismos productos) aunque no tengan número
      const bySig = new Map();
      for (const t of db.transfers) {
        if (!t.items.length) continue;
        const k = J([t.direction, t.transfer_date, t.from_location, t.to_location, t.items.map((i) => [i.product_id, i.delivered, i.returned]).sort()]);
        bySig.set(k, (bySig.get(k) || []).concat(t));
      }
      for (const ts of bySig.values()) if (ts.length > 1 && !(ts.every((t) => t.number) && new Set(ts.map((t) => t.number)).size === ts.length))
        add('error', `${ts.length} hojas idénticas el ${fmt(ts[0].transfer_date)}`, ts.map(trLabel).join(' · '), { transfer: ts[0].id });
      for (const t of db.transfers) {
        // 3. Fechas raras
        if (t.transfer_date > today) add('error', `Hoja con fecha futura`, trLabel(t), { transfer: t.id });
        else if (countDay && t.transfer_date < countDay) add('warn', `Hoja con fecha antes del conteo (${fmt(countDay)})`, trLabel(t) + '. Cambia lo que había, pero es de antes del conteo: revisa la fecha.', { transfer: t.id });
        const made = t.created_at ? dayStr(new Date(t.created_at)) : null;
        if (made && Math.abs(new Date(made) - new Date(t.transfer_date)) > 20 * 864e5) add('warn', 'Fecha de la hoja muy lejos del día en que se guardó', `${trLabel(t)}, guardada el ${fmt(made)}`, { transfer: t.id });
        // 4. Por completar
        if (t.incomplete) add('warn', 'Hoja por completar (solo foto)', trLabel(t) + ': no ha cambiado el inventario.', { transfer: t.id });
        // 5. Misma ruta de origen y destino
        if (t.from_location && t.from_location === t.to_location) add('warn', 'Hoja con el mismo punto de origen y destino', trLabel(t), { transfer: t.id });
        // 6. Movimientos de la hoja que no cuadran
        const exp = new Map(), got = new Map();
        const sg = (type) => (type === 'salida' ? -1 : 1);
        for (const i of t.items) {
          const d = Number(i.delivered) || 0, r = Number(i.returned) || 0;
          const net = t.direction === 'entrada' ? d - r : r - d;
          exp.set(i.product_id, (exp.get(i.product_id) || 0) + net);
        }
        for (const m of db.movements) if (m.transfer_id === t.id) got.set(m.product_id, (got.get(m.product_id) || 0) + sg(m.type) * m.quantity);
        for (const id of new Set([...exp.keys(), ...got.keys()])) {
          if (Math.abs((exp.get(id) || 0) - (got.get(id) || 0)) > 1e-9) { add('error', 'Una hoja no cuadra con el inventario', `${trLabel(t)}: ${pname(id)} dice ${exp.get(id) || 0} y movió ${got.get(id) || 0}`, { transfer: t.id }); break; }
        }
      }
      // 7. Movimientos de hojas que ya no existen
      const tids = new Set(db.transfers.map((t) => t.id));
      const orphan = db.movements.filter((m) => m.transfer_id && !tids.has(m.transfer_id));
      if (orphan.length) add('error', `${orphan.length} movimientos de hojas que ya no existen`, [...new Set(orphan.map((m) => pname(m.product_id)))].slice(0, 6).join(', '));
      // 8. Movimientos repetidos (mismo producto, tipo, cantidad y nota en menos de 1 minuto)
      const seen = new Map(); let dupMov = [];
      for (const m of [...db.movements].sort((a, b) => a.occurred_at.localeCompare(b.occurred_at))) {
        if (m.transfer_id || m.import_id || m.closing_id) continue;
        const k = [m.product_id, m.type, m.quantity, m.note || '', m.private || ''].join('|');
        const prev = seen.get(k);
        if (prev && new Date(m.occurred_at) - new Date(prev.occurred_at) < 60000) dupMov.push(m);
        seen.set(k, m);
      }
      if (dupMov.length) add('warn', `${dupMov.length} movimientos que parecen repetidos`, dupMov.slice(0, 6).map((m) => `${m.quantity} ${pname(m.product_id)} (${m.type})`).join(', '));
      // 9. Ventas de SEVEN subidas dos veces para los mismos días
      const imps = [...(db.salesImports || [])].sort((a, b) => a.from.localeCompare(b.from));
      for (let i = 0; i < imps.length; i++) for (let j = i + 1; j < imps.length; j++)
        if (imps[j].from <= imps[i].to && imps[i].from <= imps[j].to) add('error', 'Ventas de SEVEN subidas dos veces para los mismos días', `${fmt(imps[i].from)}–${fmt(imps[i].to)} y ${fmt(imps[j].from)}–${fmt(imps[j].to)}: esas ventas se restan doble.`);
      // 10. Movimientos de antes del conteo
      if (countDay) {
        const before = db.movements.filter((m) => dayStr(new Date(m.occurred_at)) < countDay && !m.transfer_id && !/^Inventario inicial/.test(m.note || ''));
        if (before.length) add('warn', `${before.length} movimientos de antes del conteo del ${fmt(countDay)}`, 'Cuentan en el inventario aunque son de antes del conteo.');
      }
      // 11. Productos en negativo, repetidos y sin precio
      for (const pr of db.products) {
        if (!pr.active) continue;
        const s = stockOf(pr.id);
        if (s < 0) add('error', `${pr.name} está en negativo (${Math.round(s * 1000) / 1000} ${pr.unit})`, 'Salió más de lo que entró: falta una entrada o un traspaso, o hay una venta de más.', { product: pr.id });
      }
      for (const g of dupGroups()) add(g.exact ? 'error' : 'warn', g.exact ? `Producto repetido: ${g.ps[0].name}` : `¿Producto repetido? ${g.ps.map((x) => x.name).join(' / ')}`,
        g.ps.map((x) => `${x.name}${x.sku ? ' (' + x.sku + ')' : ''}: ${stockOf(x.id)} ${x.unit}`).join(' · '), { merge: g.ps.map((x) => x.id) });
      const noPrice = db.products.filter((x) => x.active && !Number(x.sale_price) && db.movements.some((m) => m.product_id === x.id && m.type === 'salida' && !m.transfer_id));
      if (noPrice.length) add('info', `${noPrice.length} productos que se venden y no tienen precio`, noPrice.slice(0, 8).map((x) => x.name).join(', '));
      const order = { error: 0, warn: 1, info: 2 };
      return out.sort((a, b) => order[a.level] - order[b.level]);
    },
    priv: {
      async status() { await ready; return { configured: !!(db.priv && db.priv.auth) }; },
      async setup(user, pass) {
        await ready;
        if (db.priv && db.priv.auth) err('Ya hay un usuario creado');
        if (!txt(user) || String(pass || '').length < 4) err('Escribe un usuario y una contraseña de al menos 4 caracteres');
        const salt = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
        db.priv = { ...(db.priv || {}), auth: { user: txt(user).toLowerCase(), salt, hash: await pbkdf2(pass, salt) }, debts: (db.priv && db.priv.debts) || [] };
        await save();
      },
      async login(user, pass) {
        await ready;
        const a = db.priv && db.priv.auth;
        if (!a) return false;
        return a.user === String(user || '').trim().toLowerCase() && a.hash === await pbkdf2(pass, a.salt);
      },
      async changePassword(oldPass, newUser, newPass) {
        await ready;
        const a = db.priv.auth;
        if (a.hash !== await pbkdf2(oldPass, a.salt)) err('La contraseña actual no es correcta');
        if (String(newPass || '').length < 4) err('La contraseña nueva debe tener al menos 4 caracteres');
        a.user = (txt(newUser) || a.user).toLowerCase(); a.hash = await pbkdf2(newPass, a.salt);
        await save();
      },
      async data(month) {
        await ready;
        // Lo que se anotó en $0 toma solo el precio actual del producto, en cuanto el producto tenga precio
        let fixed = false;
        for (const d of (db.priv && db.priv.debts) || []) {
          const pr = pById(d.product_id);
          if (!Number(d.price) && pr && Number(pr.sale_price)) {
            d.price = Number(pr.sale_price); fixed = true;
            const mv = db.movements.find((m) => m.id === d.movement_id);
            if (mv && !Number(mv.unit_price)) mv.unit_price = d.price;
          }
        }
        for (const m of db.movements) if (m.private === 'propio' && m.own_price != null && !Number(m.own_price)) {
          const pr = pById(m.product_id);
          if (pr && Number(pr.sale_price)) { m.own_price = Number(pr.sale_price); fixed = true; }
        }
        if (fixed) await save();
        const debts = ((db.priv && db.priv.debts) || []).map((d) => ({ ...d, name: (pById(d.product_id) || {}).name || '—' }))
          .sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id);
        const own = db.movements.filter((m) => m.private === 'propio' && dayStr(new Date(m.occurred_at)).slice(0, 7) === month)
          .map((m) => { const p = pById(m.product_id) || {}; return { id: m.id, date: dayStr(new Date(m.occurred_at)), name: p.name || '—', quantity: m.quantity, unit: p.unit, ref: m.quantity * (Number(m.own_price) || Number(p.sale_price) || 0), paid_at: m.paid_at || null }; })
          .sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id);
        return { debts, own, people: [...new Set(debts.map((d) => d.person))].sort((a, b) => a.localeCompare(b, 'es')) };
      },
      async addDebt(b) {
        await ready;
        const p = pById(b.product_id); if (!p) err('Elige un producto de la lista');
        const qty = n(b.quantity); if (!(qty > 0)) err('La cantidad debe ser mayor que cero');
        if (!txt(b.person)) err('¿Quién te debe?');
        const price = b.price === '' || b.price == null ? (p.sale_price || 0) : n(b.price);
        const mv = { id: uid(), product_id: p.id, type: 'salida', quantity: qty, unit_price: price, note: 'Fiado', occurred_at: when(b.date), private: 'fiado' };
        db.movements.push(mv);
        db.priv.debts.push({ id: uid(), person: txt(b.person), product_id: p.id, quantity: qty, price, date: b.date || dayStr(new Date()), note: txt(b.note), movement_id: mv.id, paid_at: null });
        await save();
      },
      async payDebts(ids, paid) {
        await ready;
        for (const d of db.priv.debts) if (ids.includes(d.id)) d.paid_at = paid ? new Date().toISOString() : null;
        await save();
      },
      async delDebt(id) {
        await ready;
        const d = db.priv.debts.find((x) => x.id === id); if (!d) return;
        db.movements = db.movements.filter((m) => m.id !== d.movement_id);
        db.priv.debts = db.priv.debts.filter((x) => x.id !== id);
        await save();
      },
      async addOwn(b) {
        await ready;
        const p = pById(b.product_id); if (!p) err('Elige un producto de la lista');
        const qty = n(b.quantity); if (!(qty > 0)) err('La cantidad debe ser mayor que cero');
        db.movements.push({ id: uid(), product_id: p.id, type: 'salida', quantity: qty, unit_price: 0, note: 'Consumo propio', occurred_at: when(b.date), private: 'propio' });
        await save();
      },
      async payOwn(ids, paid) {
        await ready;
        for (const m of db.movements) if (m.private === 'propio' && ids.includes(m.id)) {
          const p = pById(m.product_id) || {};
          m.paid_at = paid ? new Date().toISOString() : null;
          // Guarda el precio con el que pagó, por si después cambia el precio del producto
          m.own_price = paid ? (Number(m.own_price) || Number(p.sale_price) || 0) : m.own_price;
        }
        await save();
      },
      async delOwn(id) {
        await ready;
        db.movements = db.movements.filter((m) => !(m.id === id && m.private === 'propio'));
        await save();
      },
    },
    // Archivos de ventas guardados, ordenados por día
    async salesFiles() {
      await ready;
      const keys = new Set((await idbKeys('photos')).map(String));
      return (db.salesImports || []).map((im) => {
        const movs = db.movements.filter((m) => m.import_id === im.id);
        return { ...im, has_file: keys.has('ndr:' + im.id), movements: movs.length,
          value: movs.reduce((s, m) => s + m.quantity * (m.unit_price || 0), 0) };
      }).sort((a, b) => a.from.localeCompare(b.from) || a.id - b.id);
    },
    async downloadSalesFile(id) {
      await ready;
      const im = (db.salesImports || []).find((x) => x.id === Number(id));
      const blob = im && await idbGet('photos', 'ndr:' + im.id);
      if (!blob) throw new Error('Ese archivo ya no está guardado');
      download(im.file || `ventas-${im.from}.ndr`, blob);
    },
    // Deshace una importación: quita sus ventas del inventario y el archivo
    async deleteSalesImport(id) {
      await ready;
      id = Number(id);
      db.movements = db.movements.filter((m) => m.import_id !== id);
      db.salesImports = (db.salesImports || []).filter((x) => x.id !== id);
      await save();
      await idbDel('photos', 'ndr:' + id);
    },
    // Vista previa de la importación: empareja cada línea con un producto y avisa de lo que se va a reemplazar
    async salesPreview(reports) {
      await ready;
      const from = reports.map((r) => r.from).sort()[0], to = reports.map((r) => r.to).sort().slice(-1)[0];
      const lines = reports.flatMap((r, ri) => r.lines.map((l, li) => ({ ...l, report: ri, idx: li, match: matchLine(l) })));
      const points = new Set(reports.map((r) => r.point));
      const replaced = (db.salesImports || []).filter((im) => points.has(im.point) && im.from <= to && im.to >= from);
      const manual = db.movements.filter((m) => isManualSale(m) && dayStr(new Date(m.occurred_at)) >= from && dayStr(new Date(m.occurred_at)) <= to);
      return {
        from, to, lines,
        products: db.products.filter((x) => x.active).map((x) => ({ id: x.id, name: x.name, sku: x.sku })).sort((a, b) => a.name.localeCompare(b.name, 'es')),
        replaced: replaced.map((im) => ({ from: im.from, to: im.to, point: im.point, total: im.total })),
        manual: { count: manual.length, value: manual.reduce((s, m) => s + m.quantity * (m.unit_price || 0), 0),
          notes: [...new Set(manual.map((m) => m.note || 'Venta'))].slice(0, 4) },
      };
    },
    // choices: { 'reporte:línea': { product_id, factor } | { create: true } | { ignore: true } }
    async salesImport(reports, choices, removeManual) {
      await ready;
      const from = reports.map((r) => r.from).sort()[0], to = reports.map((r) => r.to).sort().slice(-1)[0];
      const points = new Set(reports.map((r) => r.point));
      db.salesImports = db.salesImports || [];
      db.salesMap = db.salesMap || {};
      const old = db.salesImports.filter((im) => points.has(im.point) && im.from <= to && im.to >= from).map((im) => im.id);
      db.movements = db.movements.filter((m) => !(m.import_id && old.includes(m.import_id)));
      db.salesImports = db.salesImports.filter((im) => !old.includes(im.id));
      for (const oid of old) await idbDel('photos', 'ndr:' + oid);
      let removed = 0;
      if (removeManual) {
        const before = db.movements.length;
        db.movements = db.movements.filter((m) => !(isManualSale(m) && dayStr(new Date(m.occurred_at)) >= from && dayStr(new Date(m.occurred_at)) <= to));
        removed = before - db.movements.length;
      }
      let count = 0, ignored = 0, created = 0, value = 0;
      const files = [];
      reports.forEach((r, ri) => {
        const id = uid();
        const [y, mo, d] = r.to.split('-').map(Number);
        const ts = r.to === dayStr(new Date()) ? new Date() : new Date(y, mo - 1, d, 21, 0);
        const label = r.from === r.to ? r.from.split('-').reverse().slice(0, 2).join('/') : `${r.from.split('-').reverse().slice(0, 2).join('/')}–${r.to.split('-').reverse().slice(0, 2).join('/')}`;
        r.lines.forEach((l, li) => {
          const c = choices[`${ri}:${li}`] || { ignore: true };
          if (c.ignore) { db.salesMap[l.code] = { ignore: true }; ignored++; return; }
          let prod, factor = Number(c.factor) || 1;
          if (c.create) {
            prod = db.products.find((x) => x.sku === l.code);
            if (!prod) {
              prod = { id: uid(), sku: l.code, name: titleCase(cleanName(l.name)), category: null, unit: 'und', cost_price: 0,
                sale_price: l.qty ? Math.round(l.value / l.qty) : 0, min_stock: 0, active: true, created_at: new Date().toISOString() };
              db.products.push(prod); created++;
            }
            factor = 1;
          } else prod = pById(c.product_id);
          if (!prod) { ignored++; return; }
          db.salesMap[l.code] = { product_id: prod.id, factor };
          const qty = l.qty * factor;
          if (!qty) return;
          db.movements.push({ id: uid(), product_id: prod.id, type: qty > 0 ? 'salida' : 'entrada', quantity: Math.abs(qty),
            unit_price: l.value / qty, note: `Venta SEVEN ${label}${factor === 0.5 ? ' · media porción' : ''}`, occurred_at: ts.toISOString(), import_id: id });
          if (!prod.sale_price && factor === 1 && l.qty > 0) prod.sale_price = Math.round(l.value / l.qty);
          count++; value += l.value;
        });
        db.salesImports.push({ id, from: r.from, to: r.to, point: r.point, total: r.total, sum: r.sum, file: r.file, lines: r.lines, created_at: new Date().toISOString() });
        if (r.bytes) files.push(['ndr:' + id, new Blob([r.bytes], { type: 'application/octet-stream' })]);
      });
      await save();
      for (const [k, blob] of files) await idbPut('photos', k, blob);
      return { count, ignored, created, value, replaced: old.length, removed };
    },
  };

  // ---------- Archivos .ndr de SEVEN (ReportPrinter, reporte "Ventas por cantidad") ----------
  function parseNdr(buf, fileName) {
    const d = new Uint8Array(buf), dv = new DataView(buf);
    const latin = (a) => Array.from(a, (b) => String.fromCharCode(b)).join('');
    if (!latin(d.slice(0, 40)).includes('ReportPrinter')) throw new Error(`${fileName}: no es un reporte de SEVEN (.ndr)`);
    const txts = [];
    for (let p = 0; p < d.length - 10;) {
      const c = d[p], L = d[p + 5];
      if ([0x17, 0x18, 0x19, 0x1a, 0x20, 0x21, 0x22].includes(c) && L > 0 && p + 10 + L <= d.length) {
        const t = d.slice(p + 6, p + 6 + L);
        if (t.every((b) => (b >= 32 && b < 127) || b >= 160)) {
          const y = dv.getFloat32(p + 1, true), x = dv.getFloat32(p + 6 + L, true);
          if (y > 0 && y < 30 && x > -1 && x < 30) { txts.push({ y, x, t: latin(t).replace(/ /g, ' ').trim() }); p += 10 + L; continue; }
        }
      }
      p++;
    }
    const num = (s) => Number(String(s).replace(/\./g, '').replace(',', '.'));
    const date = (s) => { const m = /(\d{2})\/(\d{2})\/(\d{4})/.exec(s); return m ? `${m[3]}-${m[2]}-${m[1]}` : null; };
    const all = txts.map((o) => o.t).join('\n');
    const fi = /Fecha inic:\s*(\d{2}\/\d{2}\/\d{4})/.exec(all), ff = /Fecha final:\s*(\d{2}\/\d{2}\/\d{4})/.exec(all);
    const pv = /P\.VENTA:\s*(.+)/.exec(all);
    if (!/VENTAS POR CANTIDAD/i.test(all) || !fi) throw new Error(`${fileName}: no encontré el reporte "Ventas por cantidad" con sus fechas`);
    const lines = [];
    let cur = null, total = null;
    for (let i = 0; i < txts.length; i++) {
      const o = txts[i];
      if (o.x < 0.3 && /^[A-Z]{2,4}\d{2,4}$/.test(o.t)) { cur = { code: o.t, name: '', qty: null, value: null, y: o.y }; lines.push(cur); continue; }
      if (o.t === 'Total') { const nx = txts[i + 1]; if (nx && /^-?[\d.,]+$/.test(nx.t)) total = num(nx.t); cur = null; continue; }
      if (!cur) continue;
      if (/^-?[\d.,]+$/.test(o.t) && o.x > 1.5 && Math.abs(o.y - cur.y) < 0.02) {
        if (o.x < 2.4 && cur.qty === null) cur.qty = num(o.t); else if (o.x >= 2.4) cur.value = num(o.t);
      } else if (o.x > 0.4 && o.x < 1.5 && o.y >= cur.y - 0.02 && o.y < cur.y + 0.2) cur.name = (cur.name + ' ' + o.t).trim();
    }
    const bad = lines.filter((l) => l.qty === null || l.value === null);
    if (bad.length) throw new Error(`${fileName}: no pude leer la cantidad o el valor de ${bad.map((l) => l.code).join(', ')}`);
    const sum = lines.reduce((s, l) => s + l.value, 0);
    return { file: fileName, point: pv ? pv[1].trim() : 'Caja', from: date(fi[1]), to: date(ff ? ff[1] : fi[1]),
      lines: lines.map(({ y, ...l }) => l), total, sum, ok: total === null || Math.abs(total - sum) < 1 };
  }
  const cleanName = (s) => String(s).replace(/\b20\d\d\b/g, '').replace(/\*/g, '').replace(/\s+/g, ' ').trim();
  const titleCase = (s) => s.toLowerCase().replace(/(^|\s)\S/g, (c) => c.toUpperCase());
  // Clave aproximada: sin tildes, sin años, sin "PCN", sin letras repetidas (mozarella = mozzarella)
  const fuzzy = (s) => key(cleanName(s).replace(/1\/2/g, '').replace(/\bpcn\.?/gi, '').replace(/\bporci[oó]n\b/gi, '')).replace(/(.)\1+/g, '$1');
  function matchLine(l) {
    const saved = (db.salesMap || {})[l.code];
    if (saved && (saved.ignore || pById(saved.product_id))) return { ...saved, how: 'guardado' };
    const half = /1\/2/.test(l.name);
    const bySku = db.products.find((x) => x.active && x.sku === l.code);
    if (bySku && !half) return { product_id: bySku.id, factor: 1, how: 'código' };
    const f = fuzzy(l.name);
    const cands = db.products.filter((x) => x.active && f && (fuzzy(x.name) === f || fuzzy(x.name).startsWith(f) || f.startsWith(fuzzy(x.name))));
    cands.sort((a, b) => Math.abs(fuzzy(a.name).length - f.length) - Math.abs(fuzzy(b.name).length - f.length));
    if (cands.length) return { product_id: cands[0].id, factor: half ? 0.5 : 1, how: 'nombre' };
    if (bySku) return { product_id: bySku.id, factor: half ? 0.5 : 1, how: 'código' };
    return null;
  }
  const when = (date) => {
    if (!date || date === dayStr(new Date())) return new Date().toISOString();
    const [y, mo, d] = date.split('-').map(Number); return new Date(y, mo - 1, d, 12, 0).toISOString();
  };
  async function pbkdf2(pass, salt) {
    const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(String(pass)), 'PBKDF2', false, ['deriveBits']);
    const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: new TextEncoder().encode(salt), iterations: 150000, hash: 'SHA-256' }, k, 256);
    return Array.from(new Uint8Array(bits), (b) => b.toString(16).padStart(2, '0')).join('');
  }
// ---------- Sincronización con un repositorio privado de GitHub ----------
  // datos.json = todo el estado; fotos/<llave> = cada foto o archivo .ndr. Funciona sin internet y sincroniza al volver.
  let syncState = { state: 'off' };
  const setSync = (st) => { syncState = { ...syncState, ...st }; window.dispatchEvent(new CustomEvent('inventario-sync', { detail: syncState })); };
  function syncCfg() { try { return JSON.parse(localStorage.getItem('inventario-sync') || 'null'); } catch { return null; } }
  async function gh(method, path, body, token, accept) {
    const cfg = syncCfg();
    const r = await fetchOriginal('https://api.github.com' + path, { method, cache: 'no-store',
      headers: { Authorization: 'Bearer ' + (token || cfg.token), Accept: accept || 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined });
    if (r.status === 401) err('El token no es válido o se venció. Crea uno nuevo y vuelve a conectar.', 401);
    if (r.status === 403 || r.status === 404) {
      if (method === 'GET' && /\/repos\/[^/]+\/[^/]+$/.test(path)) err('No encontré ese repositorio con ese token. Revisa el nombre y que el token tenga acceso a él.', r.status);
      if (r.status === 403) err('El token no tiene permiso de escritura (Contents: Read and write).', 403);
    }
    if (!r.ok) { const e = new Error('GitHub respondió ' + r.status); e.status = r.status; throw e; }
    return accept && accept.includes('raw') ? r.blob() : r.status === 204 ? null : r.json();
  }
  async function remoteTree() {
    const cfg = syncCfg();
    try { return (await gh('GET', `/repos/${cfg.repo}/git/trees/${encodeURIComponent(cfg.branch)}?recursive=1`)).tree || []; }
    catch (e) { if (e.status === 409 || e.status === 404) return []; throw e; }
  }
  const bytesToB64 = (bytes) => { let bin = ''; for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000)); return btoa(bin); };
  async function putFile(path, bytes, sha, message) {
    const cfg = syncCfg();
    return gh('PUT', `/repos/${cfg.repo}/contents/${path}`, { message, content: bytesToB64(bytes), branch: cfg.branch, ...(sha ? { sha } : {}) });
  }
  const photoPath = (k) => 'fotos/' + String(k).replace(/[^\w-]/g, '-') + '.bin';
  const photoKeyOf = (path) => { const k = path.slice(6, -4); return /^\d+$/.test(k) ? Number(k) : k.replace(/^ndr-/, 'ndr:'); };

  // Mezcla de tres vías por registro: base = lo último sincronizado
  const COLS = ['products', 'movements', 'transfers', 'closings', 'counts', 'salesImports'];
  const J = (x) => JSON.stringify(x);
  function mergeList(base, local, remote) {
    const B = new Map((base || []).map((x) => [x.id, x])), L = new Map((local || []).map((x) => [x.id, x])), R = new Map((remote || []).map((x) => [x.id, x]));
    const out = [];
    for (const id of new Set([...L.keys(), ...R.keys()])) {
      const b = B.get(id), l = L.get(id), r = R.get(id);
      if (l && r) out.push(J(l) === J(r) || J(r) === J(b) ? l : J(l) === J(b) ? r : l);
      else if (l) { if (!b || J(l) !== J(b)) out.push(l); }      // en la nube se borró: se borra, salvo que aquí haya cambiado
      else if (r) { if (!b || J(r) !== J(b)) out.push(r); }      // aquí se borró: igual
    }
    return out.sort((a, c) => a.id - c.id);
  }
  const mergeVal = (b, l, r) => (J(l) !== J(b) ? l : r);
  function mergeState(base, local, remote) {
    base = base || {};
    const m = { ...remote, ...local };
    for (const c of COLS) m[c] = mergeList(base[c], local[c], remote[c]);
    for (const k of ['salesMap', 'catalogVersion']) m[k] = mergeVal(base[k], local[k], remote[k]);
    const bp = base.priv || {}, lp = local.priv || {}, rp = remote.priv || {};
    if (local.priv || remote.priv) m.priv = { auth: mergeVal(bp.auth, lp.auth, rp.auth), debts: mergeList(bp.debts, lp.debts, rp.debts) };
    if (m.priv && !m.priv.auth) delete m.priv.auth;
    return m;
  }

  let syncing = null, again = false, syncTimer = null;
  const DIRTY = 'inventario-sync-dirty';
  const dirtyAt = () => Number(localStorage.getItem(DIRTY) || 0);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  async function syncNow(mode, attempt = 0) {
    const cfg = syncCfg();
    if (!cfg) return;
    if (syncing) { again = true; return syncing; }
    if (!navigator.onLine) { setSync({ state: 'offline' }); return; }
    const startedAt = Date.now();
    syncing = (async () => {
      setSync({ state: 'syncing' });
      const tree = await remoteTree();
      const remoteSha = (tree.find((t) => t.path === 'datos.json') || {}).sha || null;
      const base = mode ? null : await idbGet('state', 'base');
      let remote = null;
      if (remoteSha) remote = base && base.sha === remoteSha ? base.state
        : JSON.parse(await (await gh('GET', `/repos/${cfg.repo}/git/blobs/${remoteSha}`, null, null, 'application/vnd.github.raw+json')).text()).state;
      let merged;
      if (mode === 'cloud') merged = remote || db;
      else if (mode === 'local' || !remote) merged = db;
      else if (!base) merged = (db.movements.length || db.transfers.length) ? mergeState(null, db, remote) : remote;
      else merged = mergeState(base.state, db, remote);
      const changed = J(merged) !== J(db);
      if (changed) { db = { ...emptyState(), ...merged }; await idbPut('state', 'db', db); }
      let sha = remoteSha;
      if (!remote || J(merged) !== J(remote)) {
        const doc = { app: 'inventario', version: 1, updated_at: new Date().toISOString(), state: merged };
        try {
          const res = await putFile('datos.json', new TextEncoder().encode(J(doc)), remoteSha, 'Actualizar datos');
          sha = res.content.sha;
        } catch (e) {
          // Otro equipo subió algo justo ahora (o GitHub aún no ve el último cambio): espera un poco y vuelve a mezclar
          if ((e.status === 409 || e.status === 422) && attempt < 4) { await sleep(1200 * (attempt + 1)); syncing = null; return syncNow(mode, attempt + 1); }
          throw e;
        }
      }
      await idbPut('state', 'base', { sha, state: merged });
      // Lo que se guardó antes de empezar ya está en la nube
      if (dirtyAt() && dirtyAt() <= startedAt) localStorage.removeItem(DIRTY);
      // Fotos y archivos: sube los que faltan en la nube y baja los que faltan aquí
      const remoteFiles = new Set(tree.filter((t) => t.path.startsWith('fotos/')).map((t) => t.path));
      const shaOf = new Map(tree.filter((t) => t.path.startsWith('fotos/')).map((t) => [t.path, t.sha]));
      const localKeys = await idbKeys('photos');
      const localSet = new Set(localKeys.map(photoPath));
      let up = 0, down = 0;
      const used = new Set([...merged.transfers.filter((t) => t.has_photo).map((t) => photoPath(t.id)), ...(merged.salesImports || []).map((im) => photoPath('ndr:' + im.id))]);
      for (const path of remoteFiles) {
        if (used.has(path)) continue;
        await gh('DELETE', `/repos/${cfg.repo}/contents/${path}`, { message: 'Quitar archivo', sha: shaOf.get(path), branch: cfg.branch });
        remoteFiles.delete(path);
      }
      for (const k of localKeys) {
        if (!used.has(photoPath(k))) continue;
        if (remoteFiles.has(photoPath(k))) continue;
        const blob = await idbGet('photos', k);
        try { await putFile(photoPath(k), new Uint8Array(await blob.arrayBuffer()), null, 'Foto'); up++; }
        catch (e) { if (e.status !== 422) throw e; } // ya estaba en la nube
      }
      for (const path of remoteFiles) {
        if (localSet.has(path) || !used.has(path)) continue;
        const blob = await gh('GET', `/repos/${cfg.repo}/git/blobs/${shaOf.get(path)}`, null, null, 'application/vnd.github.raw+json');
        const k = photoKeyOf(path);
        await idbPut('photos', k, new Blob([blob], { type: String(k).startsWith('ndr:') ? 'application/octet-stream' : 'image/jpeg' }));
        down++;
      }
      setSync({ state: dirtyAt() ? 'pending' : 'ok', at: new Date().toISOString(), error: null });
      return { changed: changed || down > 0, up, down };
    })();
    try {
      const r = await syncing;
      if (r && r.changed) window.dispatchEvent(new CustomEvent('inventario-data-changed'));
      return r;
    } catch (e) {
      setSync({ state: navigator.onLine ? 'error' : 'offline', error: e.message });
      throw e;
    } finally {
      syncing = null;
      if (again || (attempt === 0 && dirtyAt() > startedAt)) { again = false; setTimeout(() => syncNow().catch(() => {}), 500); }
    }
  }
  // Después de cada cambio, sincroniza a los 3 segundos; y cada 2 minutos mientras la app está abierta
  // Después de cada cambio: queda marcado "sin subir" y se sube al segundo (en el celular, si sales rápido de la app, se sube al salir)
  afterSave = () => {
    if (!syncCfg()) return;
    localStorage.setItem(DIRTY, String(Date.now()));
    if (!syncing) setSync({ state: 'pending' });
    clearTimeout(syncTimer); syncTimer = setTimeout(() => syncNow().catch(() => {}), 1000);
  };
  ready.then(() => {
    syncNow().catch(() => {});
    setInterval(() => { if (!document.hidden) syncNow().catch(() => {}); }, 120000);
  });
  window.addEventListener('online', () => syncNow().catch(() => {}));
  document.addEventListener('visibilitychange', () => { if (!document.hidden || dirtyAt()) syncNow().catch(() => {}); });
  window.addEventListener('pagehide', () => { if (dirtyAt()) syncNow().catch(() => {}); });

// ---------- Lectura de la foto con Claude (con la llave de API del usuario) ----------
  const CLAUDE_KEY = 'inventario-claude-key';
  function claudeKey() { try { return localStorage.getItem(CLAUDE_KEY) || ''; } catch { return ''; } }
  let sdkLoading = null;
  function loadSdk() {
    if (window.Anthropic) return Promise.resolve(window.Anthropic);
    sdkLoading = sdkLoading || new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = 'vendor/anthropic-sdk.js';
      s.onload = () => resolve(window.Anthropic);
      s.onerror = () => { sdkLoading = null; reject(new Error('No se pudo cargar el lector. Revisa el internet.')); };
      document.head.appendChild(s);
    });
    return sdkLoading;
  }
  const READ_SCHEMA = {
    type: 'object', additionalProperties: false,
    required: ['kind', 'direction', 'number', 'date', 'from_location', 'to_location', 'items', 'notes'],
    properties: {
      kind: { type: 'string', enum: ['hoja_traspaso', 'comanda', 'otro'] },
      direction: { type: 'string', enum: ['entrada', 'salida', 'desconocida'] },
      number: { type: 'string' },
      date: { type: 'string' },
      from_location: { type: 'string' },
      to_location: { type: 'string' },
      items: { type: 'array', items: { type: 'object', additionalProperties: false,
        required: ['ref', 'written_name', 'unit', 'requested', 'delivered', 'returned', 'consumed'],
        properties: { ref: { type: 'string' }, written_name: { type: 'string' }, unit: { type: 'string' },
          requested: { type: 'number' }, delivered: { type: 'number' }, returned: { type: 'number' }, consumed: { type: 'number' } } } },
      notes: { type: 'string' },
    },
  };
  async function readPhoto(photo) {
    const key = claudeKey();
    if (!key) err('Primero guarda tu llave de Claude en Inicio → Lectura de fotos con IA.');
    const m = /^data:(image\/(?:jpeg|png|webp));base64,(.+)$/.exec(photo || '');
    if (!m) err('Toma primero la foto de la hoja');
    if (!navigator.onLine) err('Sin internet. Guarda la foto y la lees después.');
    const Anthropic = await loadSdk();
    const client = new Anthropic({ apiKey: key, dangerouslyAllowBrowser: true, maxRetries: 2 });
    const prods = db.products.filter((p) => p.active);
    const refOf = new Map(prods.map((p, i) => [`P${i + 1}`, p]));
    const own = (() => { try { return localStorage.getItem('mi-punto') || 'Tennis'; } catch { return 'Tennis'; } })();
    const prompt = `Eres el asistente de inventario del punto de venta "${own}" (Café Tennis, Club Campestre El Rancho, Colombia). Hoy es ${dayStr(new Date())}.
Lee la foto y extrae el traspaso. Puede ser:
- Una hoja "Traspaso de productos" (verde, escrita a mano, o impresa) con columnas Artículo, Unidad, Solicitada, Entregada, Devolución, Consumo, número de hoja, fecha y los puntos de origen y destino.
- Una o varias comandas de El Rancho (número rojo de 6 dígitos, área, mesa, fecha DIA/MES/AÑO y la descripción con cantidad y producto), normalmente con un sello o nota "Traspaso hacia ...".

Reglas:
- direction: "entrada" si los productos llegan a ${own}; "salida" si salen de ${own} hacia otro punto (por ejemplo una comanda con "Traspaso hacia Terraza del Parque" es salida hacia Terraza del Parque). Si no se puede saber, "desconocida".
- number: el número de la hoja o de la comanda, solo dígitos. Si hay varias comandas en la foto, usa la primera y menciona las otras en notes.
- date: en formato AAAA-MM-DD; si falta el año usa el actual; si no hay fecha, cadena vacía.
- from_location / to_location: nombres de los puntos, en forma corta y legible (ej. "Panadería", "${own}", "Terraza del Parque").
- items: una fila por producto. Empareja cada uno con la lista de productos de abajo y pon su código en ref (ej. "P12"). Abreviaturas comunes: "pan yuca"/"panyuca"/"pandeyuca" = Pan de yuca; "PCN" = porción. Si no corresponde a ninguno, ref = "" y deja el nombre como está escrito en written_name.
- Cantidades: si en una comanda solo hay una cantidad, ponla en requested y delivered. Si una casilla está vacía, 0. "1/2" = 0.5.
- notes: en español y corto, lo que no se lea bien o te genere duda. Cadena vacía si todo está claro.

Productos (ref | nombre | unidad):
${prods.map((p, i) => `P${i + 1} | ${p.name} | ${p.unit}`).join('\n')}`;
    let res;
    try {
      res = await client.beta.messages.create({
        model: 'claude-opus-5-5',
        max_tokens: 16000,
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
        output_config: { effort: 'medium', format: { type: 'json_schema', schema: READ_SCHEMA } },
        messages: [{ role: 'user', content: [
          { type: 'image', source: { type: 'base64', media_type: m[1], data: m[2] } },
          { type: 'text', text: prompt },
        ] }],
      });
    } catch (e) {
      if (e instanceof Anthropic.AuthenticationError) err('La llave de Claude no es válida. Revisa que la copiaste completa.');
      if (e instanceof Anthropic.PermissionDeniedError) err('Esa llave no tiene permiso para usar Claude.');
      if (e instanceof Anthropic.RateLimitError) err('Claude está ocupado en este momento. Intenta de nuevo en un minuto.');
      if (e instanceof Anthropic.BadRequestError && /credit|balance|billing/i.test(e.message)) err('Tu cuenta de Claude no tiene saldo. Recarga en console.anthropic.com → Billing.');
      if (e instanceof Anthropic.APIConnectionError) err('No hay conexión con Claude. Revisa el internet.');
      if (e instanceof Anthropic.APIError) err('Claude respondió con un error (' + (e.status || '') + '): ' + e.message);
      throw e;
    }
    if (res.stop_reason === 'refusal') err('Claude no pudo leer esta foto. Llénala a mano.');
    if (res.stop_reason === 'max_tokens') err('La hoja es muy larga para leerla de una vez. Llénala a mano.');
    const textBlock = res.content.find((b) => b.type === 'text');
    let out;
    try { out = JSON.parse(textBlock.text); } catch { err('No entendí la respuesta de Claude. Intenta de nuevo.'); }
    return {
      kind: out.kind,
      direction: out.direction === 'desconocida' ? null : out.direction,
      number: (out.number || '').replace(/\D/g, ''),
      date: /^\d{4}-\d{2}-\d{2}$/.test(out.date) ? out.date : '',
      from_location: out.from_location, to_location: out.to_location, notes: out.notes,
      items: (out.items || []).map((it) => {
        const p = refOf.get(it.ref);
        return { product_id: p ? p.id : null, description: p ? p.name : it.written_name, unit: it.unit || (p && p.unit) || 'und',
          requested: it.requested || '', delivered: it.delivered || '', returned: it.returned || '', consumed: it.consumed || '' };
      }),
    };
  }
  window.localStore.ai = {
    hasKey: () => !!claudeKey(),
    setKey(k) { k = String(k || '').trim(); if (!/^sk-ant-/.test(k)) err('La llave debe empezar por sk-ant-'); localStorage.setItem(CLAUDE_KEY, k); },
    clearKey() { localStorage.removeItem(CLAUDE_KEY); },
  };

  const isManualSale = (m) => m.type === 'salida' && !m.transfer_id && !m.import_id && !m.closing_id && !m.private;
})();
