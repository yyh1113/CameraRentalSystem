/**
 * 기존 신청 내역을 삭제하지 않고 카메라 세트 렌즈 정보를 추가한다.
 * 실행: npm run db:migrate:lens-bundles
 */

const db = require('../src/db');

async function migrateLensBundles() {
  const client = await db.getClient();

  try {
    await client.query('BEGIN');

    await client.query(`
      ALTER TABLE camera_models
      ADD COLUMN IF NOT EXISTS included_lens_name VARCHAR(120);
    `);

    await client.query(`
      ALTER TABLE lens_models
      ADD COLUMN IF NOT EXISTS is_separately_rentable BOOLEAN NOT NULL DEFAULT TRUE;
    `);

    await client.query(`
      UPDATE camera_models
      SET included_lens_name = CASE name
        WHEN 'Nikon D5300 + 50mm f1.8G' THEN 'Nikon 50mm f1.8G'
        WHEN 'Sony A7M2 + 50mm f1.8' THEN 'Sony 50mm f1.8'
        WHEN 'Sony A7M2 + 28-70mm' THEN 'Sony 28-70mm'
        ELSE included_lens_name
      END
      WHERE name IN (
        'Nikon D5300 + 50mm f1.8G',
        'Sony A7M2 + 50mm f1.8',
        'Sony A7M2 + 28-70mm'
      );
    `);

    await client.query('COMMIT');
    console.log('카메라 세트 렌즈 마이그레이션 완료');
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('카메라 세트 렌즈 마이그레이션 실패:', err.message);
    process.exitCode = 1;
  } finally {
    client.release();
    await db.pool.end();
  }
}

migrateLensBundles();
