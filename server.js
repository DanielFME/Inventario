const express = require('express');
const crypto = require('crypto');
const path = require('path');
const { pool, migrate } = require('./db');
const transfers = require('./transfers');
const closings = require('./closings');

const PORT = process.env.PORT || 3000;
const TZ = process.env.APP_TZ || 'America/Bogota';
const PASSWORD = process.env.APP_PASSWORD || 'cambiame';
const SECRET = process.env.SESSION_SECRET || crypto.createHash('sha256').update('inv:' + PASSWORD).digest('hex');

const app = express();
app.use(express.json({ limit: '15mb' }));

// ---------- Autenticación simple (una contraseña) ----------
function sign(value) {
  return crypto.createHmac('sha256', SECRET).update(value).digest('hex');
}
function makeToken() {
  const exp = String(Date.now() + 30 * 24 * 3600 * 1000);
  return exp + '.' + sign(exp);
}
function validToken(token) {
  if (!token) return false;
  const [exp, sig] = token.split('.');
  if (!exp || !sig || Number(exp) < Date.now()) return false;
  const expected = sign(exp);
  return sig.length === expected.length && crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected));
}
function getCookie(req, name) {
  const raw = req.headers.cookie || '';
  for (const part of raw.split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) return decodeURIComponent(v.join('='));
  }
  return null;
}

app.post('/api/login', (req, res) => {
  const pass = String((req.body && req.body.password) || '');
  const a = crypto.createHash('sha256').update(pass).digest();
  const b = crypto.createHash('sha256').update(PASSWORD).digest();
  if (!crypto.timingSafeEqual(a, b)) return res.status(401).json({ error: 'Contraseña incorrecta' });
  const secure = req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : '';
  res.setHeader('Set-Cookie', `inv_session=${makeToken()}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${30 * 24 * 3600}${secure}`);
  res.json({ ok: true });
});
app.post('/api/logout', (req, res) => {
  res.setHeader('Set-Cookie', 'inv_session=; HttpOnly; Path=/; Max-Age=0');
  res.json({ ok: true });
});
app.use('/api', (req, res, next) => {
  if (validToken(getCookie(req, 'inv_session'))) return next();
  res.status(401).json({ error: 'No autenticado' });
});
app.get('/api/me', (req, res) => res.json({ ok: true, tz: TZ, photoReading: !!process.env.ANTHROPIC_API_KEY }));

// ---------- Utilidades ----------
const STOCK_SQL = `COALESCE(SUM(CASE m.type WHEN 'entrada' THEN m.quantity WHEN 'salida' THEN -m.quantity ELSE m.quantity END), 0)`;
const num = (v, def = 0) => (v === undefined || v === null || v === '' ? def : Number(v));
const wrap = (fn) => (req, res) => fn(req, res).catch((e) => {
  console.error(e);
  if (e.code === '23505') return res.status(400).json({ error: 'Ya existe un producto con ese código' });
  res.status(e.status || 500).json({ error: e.status ? e.message : 'Error interno' });
});
function bad(msg) { const e = new Error(msg); e.status = 400; return e; }

async function productStock(client, id) {
  const r = await client.query(`SELECT ${STOCK_SQL} AS stock FROM movements m WHERE m.product_id = $1`, [id]);
  return Number(r.rows[0].stock);
}

// ---------- Productos ----------
app.get('/api/products', wrap(async (req, res) => {
  const all = req.query.all === '1';
  const r = await pool.query(`
    SELECT p.*, ${STOCK_SQL} AS stock
    FROM products p LEFT JOIN movements m ON m.product_id = p.id
    ${all ? '' : 'WHERE p.active'}
    GROUP BY p.id ORDER BY p.name`);
  res.json(r.rows.map((p) => ({ ...p, stock: Number(p.stock) })));
}));

function productFields(b) {
  const name = String(b.name || '').trim();
  if (!name) throw bad('El nombre es obligatorio');
  return [
    String(b.sku || '').trim() || null, name, String(b.category || '').trim() || null,
    String(b.unit || 'und').trim() || 'und', num(b.cost_price), num(b.sale_price), num(b.min_stock),
  ];
}

app.post('/api/products', wrap(async (req, res) => {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const r = await client.query(
      `INSERT INTO products (sku, name, category, unit, cost_price, sale_price, min_stock)
       VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`, productFields(req.body));
    const initial = num(req.body.initial_stock);
    if (initial > 0) {
      await client.query(
        `INSERT INTO movements (product_id, type, quantity, unit_price, note) VALUES ($1,'entrada',$2,$3,'Inventario inicial')`,
        [r.rows[0].id, initial, r.rows[0].cost_price]);
    }
    await client.query('COMMIT');
    res.json(r.rows[0]);
  } catch (e) { await client.query('ROLLBACK'); throw e; } finally { client.release(); }
}));

app.put('/api/products/:id', wrap(async (req, res) => {
  const r = await pool.query(
    `UPDATE products SET sku=$1, name=$2, category=$3, unit=$4, cost_price=$5, sale_price=$6, min_stock=$7
     WHERE id=$8 RETURNING *`, [...productFields(req.body), req.params.id]);
  if (!r.rows[0]) throw bad('Producto no encontrado');
  res.json(r.rows[0]);
}));

app.delete('/api/products/:id', wrap(async (req, res) => {
  await pool.query('UPDATE products SET active = FALSE WHERE id = $1', [req.params.id]);
  res.json({ ok: true });
}));

// ---------- Movimientos ----------
app.post('/api/movements', wrap(async (req, res) => {
  const b = req.body || {};
  const type = b.type;
  if (!['entrada', 'salida', 'ajuste'].includes(type)) throw bad('Tipo de movimiento inválido');
  const qty = num(b.quantity, NaN);
  if (!Number.isFinite(qty) || qty === 0) throw bad('La cantidad debe ser distinta de cero');
  if (type !== 'ajuste' && qty < 0) throw bad('La cantidad debe ser positiva');
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const p = await client.query('SELECT * FROM products WHERE id = $1 FOR UPDATE', [b.product_id]);
    if (!p.rows[0]) throw bad('Producto no encontrado');
    const stock = await productStock(client, b.product_id);
    if (type === 'salida' && qty > stock && !b.force) throw bad(`Stock insuficiente: hay ${stock} ${p.rows[0].unit}`);
    const price = b.unit_price === '' || b.unit_price == null
      ? (type === 'salida' ? p.rows[0].sale_price : type === 'entrada' ? p.rows[0].cost_price : null)
      : num(b.unit_price);
    const occurred = b.occurred_at ? new Date(b.occurred_at) : new Date();
    if (isNaN(occurred)) throw bad('Fecha inválida');
    const r = await client.query(
      `INSERT INTO movements (product_id, type, quantity, unit_price, note, occurred_at)
       VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
      [b.product_id, type, qty, price, String(b.note || '').trim() || null, occurred]);
    await client.query('COMMIT');
    res.json(r.rows[0]);
  } catch (e) { await client.query('ROLLBACK'); throw e; } finally { client.release(); }
}));

app.get('/api/movements', wrap(async (req, res) => {
  const params = [TZ];
  const where = [];
  if (req.query.from) { params.push(req.query.from); where.push(`(m.occurred_at AT TIME ZONE $1)::date >= $${params.length}`); }
  if (req.query.to) { params.push(req.query.to); where.push(`(m.occurred_at AT TIME ZONE $1)::date <= $${params.length}`); }
  if (req.query.product_id) { params.push(req.query.product_id); where.push(`m.product_id = $${params.length}`); }
  const limit = Math.min(Number(req.query.limit) || 200, 2000);
  const r = await pool.query(`
    SELECT m.*, p.name AS product_name, p.unit, to_char(m.occurred_at AT TIME ZONE $1, 'YYYY-MM-DD HH24:MI') AS local_time
    FROM movements m JOIN products p ON p.id = m.product_id
    ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
    ORDER BY m.occurred_at DESC, m.id DESC LIMIT ${limit}`, params);
  res.json(r.rows);
}));

app.delete('/api/movements/:id', wrap(async (req, res) => {
  await pool.query('DELETE FROM movements WHERE id = $1', [req.params.id]);
  res.json({ ok: true });
}));

// ---------- Reporte mensual ----------
async function buildReport(month) {
  if (!/^\d{4}-\d{2}$/.test(month || '')) throw bad('Mes inválido (formato AAAA-MM)');
  const start = `${month}-01`;
  const movs = await pool.query(`
    SELECT m.id, m.transfer_id, m.type, m.quantity::float AS quantity, m.unit_price::float AS unit_price, m.note,
           p.id AS product_id, p.name AS product_name, p.unit,
           to_char(m.occurred_at AT TIME ZONE $1, 'YYYY-MM-DD') AS day,
           to_char(m.occurred_at AT TIME ZONE $1, 'HH24:MI') AS time
    FROM movements m JOIN products p ON p.id = m.product_id
    WHERE (m.occurred_at AT TIME ZONE $1)::date >= $2::date
      AND (m.occurred_at AT TIME ZONE $1)::date < ($2::date + INTERVAL '1 month')
    ORDER BY m.occurred_at, m.id`, [TZ, start]);

  const days = new Map();
  const totals = { entradas: 0, salidas: 0, ajustes: 0, compras_valor: 0, ventas_valor: 0, movimientos: 0 };
  for (const m of movs.rows) {
    if (!days.has(m.day)) days.set(m.day, { day: m.day, movements: [], entradas: 0, salidas: 0, ajustes: 0, compras_valor: 0, ventas_valor: 0 });
    const d = days.get(m.day);
    d.movements.push(m);
    const value = m.quantity * (m.unit_price || 0);
    if (m.type === 'entrada') { d.entradas += m.quantity; d.compras_valor += value; }
    if (m.type === 'salida') { d.salidas += m.quantity; d.ventas_valor += value; }
    if (m.type === 'ajuste') d.ajustes += m.quantity;
  }
  for (const d of days.values()) {
    totals.entradas += d.entradas; totals.salidas += d.salidas; totals.ajustes += d.ajustes;
    totals.compras_valor += d.compras_valor; totals.ventas_valor += d.ventas_valor; totals.movimientos += d.movements.length;
  }

  const products = await pool.query(`
    SELECT p.id, p.name, p.unit,
      COALESCE(SUM(CASE WHEN (m.occurred_at AT TIME ZONE $1)::date < $2::date THEN
        CASE m.type WHEN 'entrada' THEN m.quantity WHEN 'salida' THEN -m.quantity ELSE m.quantity END END),0)::float AS inicial,
      COALESCE(SUM(CASE WHEN m.type='entrada' AND (m.occurred_at AT TIME ZONE $1)::date >= $2::date AND (m.occurred_at AT TIME ZONE $1)::date < ($2::date + INTERVAL '1 month') THEN m.quantity END),0)::float AS entradas,
      COALESCE(SUM(CASE WHEN m.type='salida' AND (m.occurred_at AT TIME ZONE $1)::date >= $2::date AND (m.occurred_at AT TIME ZONE $1)::date < ($2::date + INTERVAL '1 month') THEN m.quantity END),0)::float AS salidas,
      COALESCE(SUM(CASE WHEN m.type='ajuste' AND (m.occurred_at AT TIME ZONE $1)::date >= $2::date AND (m.occurred_at AT TIME ZONE $1)::date < ($2::date + INTERVAL '1 month') THEN m.quantity END),0)::float AS ajustes
    FROM products p LEFT JOIN movements m ON m.product_id = p.id
    GROUP BY p.id ORDER BY p.name`, [TZ, start]);
  const byProduct = products.rows
    .map((p) => ({ ...p, final: p.inicial + p.entradas - p.salidas + p.ajustes }))
    .filter((p) => p.inicial || p.entradas || p.salidas || p.ajustes);

  return { month, tz: TZ, totals, days: [...days.values()], products: byProduct };
}

app.get('/api/report', wrap(async (req, res) => res.json(await buildReport(req.query.month))));

app.get('/api/report.csv', wrap(async (req, res) => {
  const rep = await buildReport(req.query.month);
  const esc = (v) => { const s = v == null ? '' : String(v); return /[";\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const lines = [['Fecha', 'Hora', 'Producto', 'Tipo', 'Cantidad', 'Unidad', 'Precio unitario', 'Valor', 'Nota'].join(';')];
  for (const d of rep.days) for (const m of d.movements) {
    lines.push([m.day, m.time, m.product_name, m.type, m.quantity, m.unit, m.unit_price ?? '', m.unit_price ? m.quantity * m.unit_price : '', m.note].map(esc).join(';'));
  }
  lines.push('');
  lines.push(['Resumen por producto', 'Inicial', 'Entradas', 'Salidas', 'Ajustes', 'Final'].join(';'));
  for (const p of rep.products) lines.push([p.name, p.inicial, p.entradas, p.salidas, p.ajustes, p.final].map(esc).join(';'));
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="inventario-${rep.month}.csv"`);
  res.send('﻿' + lines.join('\r\n'));
}));

transfers.register(app, { wrap, bad, num, TZ });
closings.register(app, { wrap, bad, num, TZ });

app.use(express.static(path.join(__dirname, 'public')));

migrate().then(transfers.migrateTransfers).then(closings.migrateClosings).then(() => {
  app.listen(PORT, () => console.log(`Inventario escuchando en puerto ${PORT} (zona horaria ${TZ})`));
}).catch((e) => { console.error('Error al iniciar la base de datos', e); process.exit(1); });
