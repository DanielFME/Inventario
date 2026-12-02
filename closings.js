// Cierre del día (versión con servidor): ventas del día, conteo rápido y cuadre de caja
const { pool } = require('./db');

async function migrateClosings() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS closings (
      id SERIAL PRIMARY KEY,
      closing_date DATE NOT NULL UNIQUE,
      data JSONB NOT NULL,
      saved_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    ALTER TABLE movements ADD COLUMN IF NOT EXISTS closing_id INTEGER REFERENCES closings(id) ON DELETE CASCADE;
  `);
}

const toRec = (r) => ({ ...r.data, id: r.id, date: r.date, saved_at: r.saved_at });

function register(app, { wrap, bad, num, TZ }) {
  const LOCAL = `(m.occurred_at AT TIME ZONE $1)::date`;

  app.get('/api/closing-data', wrap(async (req, res) => {
    const date = req.query.date;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date || '')) throw bad('Fecha inválida');
    const c = await pool.query(`SELECT id, to_char(closing_date,'YYYY-MM-DD') AS date, data, saved_at FROM closings WHERE closing_date = $1`, [date]);
    const closing = c.rows[0] ? toRec(c.rows[0]) : null;
    const sales = await pool.query(`
      SELECT p.id AS product_id, p.name, p.unit, COALESCE(NULLIF(m.unit_price, 0), p.sale_price)::float AS unit_price,
             SUM(m.quantity)::float AS quantity
      FROM movements m JOIN products p ON p.id = m.product_id
      WHERE m.type = 'salida' AND m.closing_id IS NULL AND ${LOCAL} = $2::date
        AND (m.transfer_id IS NULL OR m.note LIKE 'Consumo%')
      GROUP BY p.id, 4 ORDER BY p.name`, [TZ, date]);
    const counts = await pool.query(`
      SELECT p.id AS product_id, p.name, p.sku, p.unit, p.sale_price::float AS sale_price,
        COALESCE(SUM(CASE WHEN ${LOCAL} <= $2::date AND (m.closing_id IS NULL OR m.closing_id IS DISTINCT FROM $3)
          THEN CASE m.type WHEN 'entrada' THEN m.quantity WHEN 'salida' THEN -m.quantity ELSE m.quantity END END), 0)::float AS expected,
        BOOL_OR(${LOCAL} = $2::date) AS moved_today
      FROM products p LEFT JOIN movements m ON m.product_id = p.id
      WHERE p.active GROUP BY p.id`, [TZ, date, closing ? closing.id : null]);
    res.json({
      date,
      sales: sales.rows.map((r) => ({ ...r, total: r.quantity * (r.unit_price || 0) })),
      counts: counts.rows.filter((r) => r.expected !== 0 || r.moved_today)
        .sort((a, b) => (b.moved_today - a.moved_today) || a.name.localeCompare(b.name)),
      closing,
    });
  }));

  app.get('/api/closings', wrap(async (req, res) => {
    const params = [];
    let where = '';
    if (/^\d{4}-\d{2}$/.test(req.query.month || '')) {
      params.push(req.query.month + '-01');
      where = `WHERE closing_date >= $1::date AND closing_date < ($1::date + INTERVAL '1 month')`;
    }
    const r = await pool.query(`SELECT id, to_char(closing_date,'YYYY-MM-DD') AS date, data, saved_at FROM closings ${where} ORDER BY closing_date DESC`, params);
    res.json(r.rows.map(toRec));
  }));

  app.post('/api/closings', wrap(async (req, res) => {
    const b = req.body || {};
    if (!/^\d{4}-\d{2}-\d{2}$/.test(b.date || '')) throw bad('Fecha inválida');
    const counts = (b.counts || []).filter((c) => c.counted !== '' && c.counted != null)
      .map((c) => ({ product_id: Number(c.product_id), expected: num(c.expected), counted: num(c.counted), price: num(c.price) }));
    if (counts.some((c) => !Number.isFinite(c.counted) || c.counted < 0)) throw bad('Las cantidades contadas deben ser números positivos');
    const data = { base: num(b.base), cash: num(b.cash), other: num(b.other), sales_total: num(b.sales_total), missing_value: num(b.missing_value),
      expected_money: num(b.expected_money), difference: num(b.difference), adjusted: !!b.adjust, counts, note: String(b.note || '').trim() || null };
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const r = await client.query(
        `INSERT INTO closings (closing_date, data) VALUES ($1, $2)
         ON CONFLICT (closing_date) DO UPDATE SET data = EXCLUDED.data, saved_at = now()
         RETURNING id, to_char(closing_date,'YYYY-MM-DD') AS date, data, saved_at`, [b.date, data]);
      const id = r.rows[0].id;
      await client.query('DELETE FROM movements WHERE closing_id = $1', [id]);
      if (data.adjusted) {
        const ts = (await client.query(
          `SELECT CASE WHEN $1::date = (now() AT TIME ZONE $2)::date THEN now() ELSE ($1::date + TIME '23:59') AT TIME ZONE $2 END AS ts`, [b.date, TZ])).rows[0].ts;
        for (const c of counts) {
          const diff = c.counted - c.expected;
          if (diff !== 0) await client.query(
            `INSERT INTO movements (product_id, type, quantity, note, occurred_at, closing_id) VALUES ($1, 'ajuste', $2, $3, $4, $5)`,
            [c.product_id, diff, `Cierre del día ${b.date}: ${diff < 0 ? 'faltante' : 'sobrante'}`, ts, id]);
        }
      }
      await client.query('COMMIT');
      res.json(toRec(r.rows[0]));
    } catch (e) { await client.query('ROLLBACK'); throw e; } finally { client.release(); }
  }));

  app.delete('/api/closings/:id', wrap(async (req, res) => {
    await pool.query('DELETE FROM closings WHERE id = $1', [req.params.id]);
    res.json({ ok: true });
  }));
}

module.exports = { migrateClosings, register };
