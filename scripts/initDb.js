/**
 * scripts/initDb.js
 * DB 초기화 및 테이블 생성 스크립트
 * 실행: node scripts/initDb.js
 */

require('dotenv').config();
const { Pool } = require('pg');

const pool = new Pool({
  host: process.env.DB_HOST,
  port: process.env.DB_PORT,
  database: process.env.DB_NAME,
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
});

async function initDb() {
  const client = await pool.connect();

  try {
    console.log('DB 초기화 시작...');

    await client.query('BEGIN');

    await client.query(`
      CREATE TABLE IF NOT EXISTS camera_models (
        id SERIAL PRIMARY KEY,
        name VARCHAR(100) NOT NULL UNIQUE,
        description TEXT,
        included_lens_name VARCHAR(120),
        total_stock INTEGER NOT NULL DEFAULT 1,
        available_stock INTEGER NOT NULL DEFAULT 1,
        image_url VARCHAR(255),
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        CONSTRAINT stock_non_negative CHECK (available_stock >= 0),
        CONSTRAINT available_lte_total CHECK (available_stock <= total_stock)
      );
    `);

    await client.query(`
  CREATE TABLE IF NOT EXISTS lens_models (
    id SERIAL PRIMARY KEY,
    name VARCHAR(120) NOT NULL UNIQUE,
    description TEXT,
    mount VARCHAR(50),
    is_separately_rentable BOOLEAN NOT NULL DEFAULT TRUE,
    total_stock INTEGER NOT NULL DEFAULT 1,
    available_stock INTEGER NOT NULL DEFAULT 1,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT lens_stock_non_negative CHECK (available_stock >= 0),
    CONSTRAINT lens_available_lte_total CHECK (available_stock <= total_stock)
  );
`);

    // 기존 DB에도 세트 렌즈 및 별도 대여 여부 필드를 안전하게 추가한다.
    await client.query(`
      ALTER TABLE camera_models
      ADD COLUMN IF NOT EXISTS included_lens_name VARCHAR(120);
    `);

    await client.query(`
      ALTER TABLE lens_models
      ADD COLUMN IF NOT EXISTS is_separately_rentable BOOLEAN NOT NULL DEFAULT TRUE;
    `);

await client.query(`
  CREATE TABLE IF NOT EXISTS bag_inventory (
    id INTEGER PRIMARY KEY DEFAULT 1,
    total_stock INTEGER NOT NULL DEFAULT 12,
    available_stock INTEGER NOT NULL DEFAULT 12,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT one_bag_inventory_row CHECK (id = 1),
    CONSTRAINT bag_stock_non_negative CHECK (available_stock >= 0),
    CONSTRAINT bag_available_lte_total CHECK (available_stock <= total_stock)
  );
`);


    await client.query(`
      CREATE TABLE IF NOT EXISTS rental_applications (
        id SERIAL PRIMARY KEY,
        student_id VARCHAR(20) NOT NULL,
        student_name VARCHAR(50) NOT NULL,
        contact VARCHAR(30) NOT NULL,
        camera_model_id INTEGER NOT NULL REFERENCES camera_models(id),
        lens_model_id INTEGER REFERENCES lens_models(id),
        bag_count INTEGER NOT NULL DEFAULT 0,
        purpose TEXT,
        status VARCHAR(20) NOT NULL DEFAULT 'pending'
          CHECK (status IN ('pending', 'approved', 'rejected', 'returned', 'cancelled')),
        applied_at_ms BIGINT NOT NULL,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        approved_at TIMESTAMPTZ,
        returned_at TIMESTAMPTZ,
        admin_note TEXT
      );
    `);

await client.query(`
  ALTER TABLE rental_applications
  DROP CONSTRAINT IF EXISTS rental_applications_status_check;
`);

await client.query(`
  ALTER TABLE rental_applications
  ADD CONSTRAINT rental_applications_status_check
  CHECK (status IN ('pending', 'approved', 'rejected', 'returned', 'cancelled'));
`);

    await client.query(`
  ALTER TABLE rental_applications
  ADD COLUMN IF NOT EXISTS lens_model_id INTEGER REFERENCES lens_models(id);
`);

    await client.query(`
      ALTER TABLE rental_applications
      DROP CONSTRAINT IF EXISTS rental_period_valid;
    `);

    await client.query(`
      ALTER TABLE rental_applications
      DROP COLUMN IF EXISTS rental_start,
      DROP COLUMN IF EXISTS rental_end;
    `);

      await client.query(`
      TRUNCATE TABLE rental_applications, camera_models, lens_models, bag_inventory
      RESTART IDENTITY CASCADE;
      `);

      await client.query(`
      ALTER TABLE rental_applications
      ADD COLUMN IF NOT EXISTS bag_count INTEGER NOT NULL DEFAULT 0;
      `);

    await client.query(`
      CREATE INDEX IF NOT EXISTS idx_applications_student_id
        ON rental_applications(student_id);
    `);

    await client.query(`
      CREATE INDEX IF NOT EXISTS idx_applications_applied_at_ms
        ON rental_applications(applied_at_ms);
    `);

    await client.query(`
      CREATE INDEX IF NOT EXISTS idx_applications_status
        ON rental_applications(status);
    `);

    await client.query(`
      CREATE INDEX IF NOT EXISTS idx_applications_camera_model
        ON rental_applications(camera_model_id);
    `);

    await client.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS uniq_active_rental_per_student
        ON rental_applications(student_id)
        WHERE status IN ('pending', 'approved');
    `);

    await client.query(`
      CREATE OR REPLACE FUNCTION update_updated_at_column()
      RETURNS TRIGGER AS $$
      BEGIN
        NEW.updated_at = NOW();
        RETURN NEW;
      END;
      $$ language 'plpgsql';
    `);

    await client.query(`
      DROP TRIGGER IF EXISTS update_camera_models_updated_at ON camera_models;
      CREATE TRIGGER update_camera_models_updated_at
        BEFORE UPDATE ON camera_models
        FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
    `);

  await client.query(`
  TRUNCATE TABLE rental_applications, camera_models
  RESTART IDENTITY CASCADE;
`);

    await client.query(`
  INSERT INTO camera_models
    (name, description, included_lens_name, total_stock, available_stock)
  VALUES
    ('Canon 450D', 'DSLR / Canon', NULL, 3, 3),
    ('Canon 550D', 'DSLR / Canon', NULL, 3, 3),
    ('Canon 600D', 'DSLR / Canon', NULL, 2, 2),
    ('Canon 700D', 'DSLR / Canon', NULL, 1, 1),
    ('Canon 750D', 'DSLR / Canon', NULL, 2, 2),
    ('Canon 800D', 'DSLR / Canon', NULL, 1, 1),
    ('Canon 60D', 'DSLR / Canon', NULL, 1, 1),

    ('Nikon D5300 + 50mm f1.8G', 'DSLR / Nikon', 'Nikon 50mm f1.8G', 1, 1),

    ('Sony A7M2 + 50mm f1.8', 'Mirrorless / Sony', 'Sony 50mm f1.8', 1, 1),
    ('Sony A7M2 + 28-70mm', 'Mirrorless / Sony', 'Sony 28-70mm', 1, 1),
    ('Sony A5100', 'Mirrorless / Sony', NULL, 2, 2),
    ('Sony A5000', 'Mirrorless / Sony', NULL, 2, 2),
    ('Sony A6000', 'Mirrorless / Sony', NULL, 1, 1),

    ('Pentax MX', 'Film', NULL, 2, 2),
    ('Nikon AD3', 'Film', NULL, 1, 1),
    ('Minolta X-700', 'Film', NULL, 1, 1)
  ON CONFLICT (name) DO NOTHING;
`);

await client.query(`
  INSERT INTO lens_models
    (name, description, mount, is_separately_rentable, total_stock, available_stock)
  VALUES
    ('Canon 18-55mm f3.5-5.6 STM', 'Canon lens', 'Canon EF/EF-S', TRUE, 9, 9),
    ('Canon 10-18mm f4.5-5.6 STM', 'Canon lens', 'Canon EF-S', TRUE, 1, 1),
    ('Canon 55-250mm f4-5.6 STM', 'Canon lens', 'Canon EF-S', TRUE, 1, 1),
    ('Canon 24mm f2.8 STM', 'Canon lens', 'Canon EF-S', TRUE, 1, 1),
    ('Canon 50mm f1.8', 'Canon lens', 'Canon EF', TRUE, 2, 2),

    ('Sigma 17-70mm f2.8-4', 'Canon lens', 'Canon EF/EF-S', TRUE, 1, 1),
    ('Sigma 30mm f1.4', 'Canon lens', 'Canon EF/EF-S', TRUE, 1, 1),

    ('Tamron 17-50mm f2.8', 'Canon lens', 'Canon EF/EF-S', TRUE, 3, 3),

    ('Sony 16-50mm f3.5-5.6', 'Sony lens / A5000, A5100, A6000 only', 'Sony E', TRUE, 3, 3),
    ('Viltrox 35mm f1.7', 'Sony lens / A5000, A5100, A6000 only', 'Sony E', TRUE, 1, 1)
  ON CONFLICT (name) DO NOTHING;
`);

await client.query(`
  INSERT INTO bag_inventory (id, total_stock, available_stock)
  VALUES (1, 12, 12)
  ON CONFLICT (id) DO UPDATE
  SET total_stock = EXCLUDED.total_stock
  WHERE bag_inventory.total_stock IS DISTINCT FROM EXCLUDED.total_stock;
`);


    const columnCheck = await client.query(`
      SELECT column_name
      FROM information_schema.columns
      WHERE table_name = 'rental_applications'
        AND column_name IN ('rental_start', 'rental_end');
    `);

    if (columnCheck.rows.length > 0) {
      throw new Error(`날짜 컬럼 삭제 실패: ${columnCheck.rows.map(row => row.column_name).join(', ')}`);
    }

    await client.query('COMMIT');

    console.log('DB 초기화 완료!');
    console.log('생성/확인된 테이블: camera_models, lens_models, bag_inventory, rental_applications');
    console.log('날짜 컬럼 제거 완료: rental_start, rental_end');
    console.log('카메라·렌즈 재고 및 세트 렌즈 정보 확인 완료');
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('DB 초기화 실패:', err.message);
    throw err;
  } finally {
    client.release();
    await pool.end();
  }
}

initDb();
