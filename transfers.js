// Hojas de "Traspaso de productos": foto + artículos + movimientos de inventario
const { pool } = require('./db');

async function migrateTransfers() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS transfers (
      id SERIAL PRIMARY KEY,
      number TEXT,
      from_location TEXT,
      to_location TEXT,
      transfer_date DATE NOT NULL,
      photo BYTEA,
      photo_type TEXT,
      note TEXT,
      consumption_as_sale BOOLEAN NOT NULL DEFAULT TRUE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE TABLE IF NOT EXISTS transfer_items (
      id SERIAL PRIMARY KEY,
      transfer_id INTEGER NOT NULL REFERENCES transfers(id) ON DELETE CASCADE,
      product_id INTEGER NOT NULL REFERENCES products(id),
      unit TEXT,
      requested NUMERIC(14,3) NOT NULL DEFAULT 0,
      delivered NUMERIC(14,3) NOT NULL DEFAULT 0,
      returned NUMERIC(14,3) NOT NULL DEFAULT 0,
      consumed NUMERIC(14,3) NOT NULL DEFAULT 0
    );
    ALTER TABLE movements ADD COLUMN IF NOT EXISTS transfer_id INTEGER REFERENCES transfers(id) ON DELETE CASCADE;
    CREATE INDEX IF NOT EXISTS transfers_date_idx ON transfers (transfer_date);
  `);
}

function decodePhoto(dataUrl) {
  if (!dataUrl) return [null, null];
  const m = /^data:(image\/(?:jpeg|png|webp));base64,(.+)$/.exec(dataUrl);
  if (!m) { const e = new Error('Formato de foto no válido'); e.status = 400; throw e; }
  return [Buffer.from(m[2], 'base64'), m[1]];
}

function register(app, { wrap, bad, num, TZ }) {
  // Crear hoja de traspaso: guarda la foto y registra los movimientos del día
  app.post('/api/transfers', wrap(async (req, res) => {
    const b = req.body || {};
    if (!/^\d{4}-\d{2}-\d{2}$/.test(b.transfer_date || '')) throw bad('La fecha de la hoja es obligatoria');
    const items = (b.items || []).filter((it) => it.product_id || String(it.new_product_name || '').trim());
    if (!items.length) throw bad('Agrega al menos un artículo');
    const [photo, photoType] = decodePhoto(b.photo);
    const consumptionAsSale = b.consumption_as_sale !== false;
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const t = await client.query(
        `INSERT INTO transfers (number, from_location, to_location, transfer_date, photo, photo_type, note, consumption_as_sale)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id, number, from_location, to_location, transfer_date`,
        [String(b.number || '').trim() || null, String(b.from_location || '').trim() || null, String(b.to_location || '').trim() || null,
          b.transfer_date, photo, photoType, String(b.note || '').trim() || null, consumptionAsSale]);
      const tr = t.rows[0];
      // Hora del movimiento: mediodía local del día de la hoja (o ahora si la hoja es de hoy)
      const when = await client.query(
        `SELECT CASE WHEN $1::date = (now() AT TIME ZONE $2)::date THEN now()
                     ELSE ($1::date + TIME '12:00') AT TIME ZONE $2 END AS ts`, [b.transfer_date, TZ]);
      const ts = when.rows[0].ts;
      const label = `Traspaso${tr.number ? ' No. ' + tr.number : ''}${tr.from_location ? ' de ' + tr.from_location : ''}`;
      for (const it of items) {
        let pid = it.product_id ? Number(it.product_id) : null;
        let product;
        if (pid) {
          product = (await client.query('SELECT * FROM products WHERE id = $1', [pid])).rows[0];
          if (!product) throw bad('Producto no encontrado');
        } else {
          const name = String(it.new_product_name).trim();
          product = (await client.query('SELECT * FROM products WHERE lower(name) = lower($1) AND active', [name])).rows[0];
          if (!product) {
            product = (await client.query(
              `INSERT INTO products (name, unit, category) VALUES ($1, $2, $3) RETURNING *`,
              [name, String(it.unit || 'und').trim() || 'und', tr.from_location])).rows[0];
          }
          pid = product.id;
        }
        const delivered = num(it.delivered), returned = num(it.returned), consumed = num(it.consumed), requested = num(it.requested);
        if ([delivered, returned, consumed, requested].some((v) => !Number.isFinite(v) || v < 0)) throw bad('Las cantidades deben ser números positivos');
        await client.query(
          `INSERT INTO transfer_items (transfer_id, product_id, unit, requested, delivered, returned, consumed) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
          [tr.id, pid, it.unit || product.unit, requested, delivered, returned, consumed]);
        const mv = (type, qty, price, note) => client.query(
          `INSERT INTO movements (product_id, type, quantity, unit_price, note, occurred_at, transfer_id) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
          [pid, type, qty, price, note, ts, tr.id]);
        if (delivered > 0) await mv('entrada', delivered, product.cost_price, label);
        if (returned > 0) await mv('salida', returned, null, `Devolución · ${label}`);
        if (consumptionAsSale && consumed > 0) await mv('salida', consumed, product.sale_price, `Consumo · ${label}`);
      }
      await client.query('COMMIT');
      res.json(tr);
    } catch (e) { await client.query('ROLLBACK'); throw e; } finally { client.release(); }
  }));

  app.get('/api/transfers', wrap(async (req, res) => {
    const params = [];
    let where = '';
    if (/^\d{4}-\d{2}$/.test(req.query.month || '')) {
      params.push(req.query.month + '-01');
      where = `WHERE t.transfer_date >= $1::date AND t.transfer_date < ($1::date + INTERVAL '1 month')`;
    }
    const r = await pool.query(`
      SELECT t.id, t.number, t.from_location, t.to_location, to_char(t.transfer_date, 'YYYY-MM-DD') AS transfer_date,
             t.note, t.consumption_as_sale, (t.photo IS NOT NULL) AS has_photo,
             COALESCE(json_agg(json_build_object('product_id', i.product_id, 'name', p.name, 'unit', i.unit,
               'requested', i.requested::float, 'delivered', i.delivered::float, 'returned', i.returned::float, 'consumed', i.consumed::float)
               ORDER BY i.id) FILTER (WHERE i.id IS NOT NULL), '[]') AS items
      FROM transfers t LEFT JOIN transfer_items i ON i.transfer_id = t.id LEFT JOIN products p ON p.id = i.product_id
      ${where}
      GROUP BY t.id ORDER BY t.transfer_date DESC, t.id DESC LIMIT 500`, params);
    res.json(r.rows);
  }));

  app.get('/api/transfers/:id/photo', wrap(async (req, res) => {
    const r = await pool.query('SELECT photo, photo_type FROM transfers WHERE id = $1', [req.params.id]);
    if (!r.rows[0] || !r.rows[0].photo) { res.status(404).end(); return; }
    res.setHeader('Content-Type', r.rows[0].photo_type);
    res.setHeader('Cache-Control', 'private, max-age=86400');
    res.send(r.rows[0].photo);
  }));

  // Borrar la hoja también borra sus movimientos (ON DELETE CASCADE)
  app.delete('/api/transfers/:id', wrap(async (req, res) => {
    await pool.query('DELETE FROM transfers WHERE id = $1', [req.params.id]);
    res.json({ ok: true });
  }));

  // Lectura automática de la foto con Claude (solo si hay ANTHROPIC_API_KEY)
  app.post('/api/transfers/read-photo', wrap(async (req, res) => {
    if (!process.env.ANTHROPIC_API_KEY) throw bad('La lectura automática no está configurada');
    const [photo, photoType] = decodePhoto(req.body && req.body.photo);
    if (!photo) throw bad('Falta la foto');
    const products = (await pool.query('SELECT id, name, sku, unit FROM products WHERE active ORDER BY name')).rows;
    res.json(await require('./read-photo').readTransferSheet(photo, photoType, products));
  }));
}

module.exports = { migrateTransfers, register };
