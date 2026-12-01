const { Pool } = require('pg');

const connectionString = process.env.DATABASE_URL || 'postgres://postgres@localhost:5432/inventario';
const pool = new Pool({
  connectionString,
  ssl: process.env.PGSSL === 'true' ? { rejectUnauthorized: false } : false,
});

async function migrate() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS products (
      id SERIAL PRIMARY KEY,
      sku TEXT UNIQUE,
      name TEXT NOT NULL,
      category TEXT,
      unit TEXT NOT NULL DEFAULT 'und',
      cost_price NUMERIC(14,2) NOT NULL DEFAULT 0,
      sale_price NUMERIC(14,2) NOT NULL DEFAULT 0,
      min_stock NUMERIC(14,3) NOT NULL DEFAULT 0,
      active BOOLEAN NOT NULL DEFAULT TRUE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE TABLE IF NOT EXISTS movements (
      id SERIAL PRIMARY KEY,
      product_id INTEGER NOT NULL REFERENCES products(id),
      type TEXT NOT NULL CHECK (type IN ('entrada','salida','ajuste')),
      quantity NUMERIC(14,3) NOT NULL,
      unit_price NUMERIC(14,2),
      note TEXT,
      occurred_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS movements_occurred_idx ON movements (occurred_at);
    CREATE INDEX IF NOT EXISTS movements_product_idx ON movements (product_id);
  `);
}

module.exports = { pool, migrate };
