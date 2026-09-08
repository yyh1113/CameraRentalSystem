/**
 * src/routes/cameras.js
 * 카메라 모델 관련 라우트
 */

const express = require('express');
const router = express.Router();
const db = require('../db');

// GET /api/cameras - 전체 카메라 목록 + 재고 현황
router.get('/', async (req, res) => {
  try {
    const result = await db.query(`
      SELECT
        cm.*,
        COUNT(ra.id) FILTER (WHERE ra.status = 'approved') AS active_rentals
      FROM camera_models cm
      LEFT JOIN rental_applications ra ON cm.id = ra.camera_model_id
      GROUP BY cm.id
      ORDER BY cm.name ASC
    `);
    res.json({ success: true, data: result.rows });
  } catch (err) {
    console.error('카메라 목록 조회 오류:', err);
    res.status(500).json({ success: false, message: '서버 오류가 발생했습니다.' });
  }
});

// GET /api/cameras/:id - 특정 카메라 상세
router.get('/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const result = await db.query(
      'SELECT * FROM camera_models WHERE id = $1',
      [id]
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ success: false, message: '카메라를 찾을 수 없습니다.' });
    }
    res.json({ success: true, data: result.rows[0] });
  } catch (err) {
    console.error('카메라 상세 조회 오류:', err);
    res.status(500).json({ success: false, message: '서버 오류가 발생했습니다.' });
  }
});

// POST /api/cameras - 카메라 모델 추가 (관리자 전용)
router.post('/', requireAdmin, async (req, res) => {
  const { name, description, total_stock } = req.body;
  if (!name || !total_stock) {
    return res.status(400).json({ success: false, message: '이름과 재고 수량은 필수입니다.' });
  }
  try {
    const result = await db.query(
      `INSERT INTO camera_models (name, description, total_stock, available_stock)
       VALUES ($1, $2, $3, $3) RETURNING *`,
      [name, description || '', parseInt(total_stock)]
    );
    res.status(201).json({ success: true, data: result.rows[0] });
  } catch (err) {
    if (err.code === '23505') {
      return res.status(409).json({ success: false, message: '이미 존재하는 카메라 모델명입니다.' });
    }
    console.error('카메라 추가 오류:', err);
    res.status(500).json({ success: false, message: '서버 오류가 발생했습니다.' });
  }
});

// PATCH /api/cameras/:id/availability - 출사 외 대여/반납 가용 재고 조정
router.patch('/:id/availability', requireAdmin, async (req, res) => {
  const cameraId = Number(req.params.id);
  const quantity = Number(req.body.quantity);
  const { action } = req.body;

  if (!Number.isInteger(cameraId) || cameraId <= 0) {
    return res.status(400).json({ success: false, message: '올바른 카메라 ID가 아닙니다.' });
  }

  if (!Number.isInteger(quantity) || quantity <= 0) {
    return res.status(400).json({ success: false, message: '수량은 1 이상의 정수로 입력해주세요.' });
  }

  if (!['checkout', 'return'].includes(action)) {
    return res.status(400).json({ success: false, message: '올바른 재고 처리 방식이 아닙니다.' });
  }

  const client = await db.getClient();

  try {
    await client.query('BEGIN');

    // 같은 장비의 신청/외부 대여가 겹쳐도 가용 재고가 음수가 되지 않도록 행을 잠근다.
    const cameraResult = await client.query(
      `SELECT id, name, total_stock, available_stock
       FROM camera_models
       WHERE id = $1
       FOR UPDATE`,
      [cameraId]
    );

    if (cameraResult.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ success: false, message: '카메라를 찾을 수 없습니다.' });
    }

    const camera = cameraResult.rows[0];
    const availableStock = Number(camera.available_stock);
    const totalStock = Number(camera.total_stock);
    const nextAvailableStock = action === 'checkout'
      ? availableStock - quantity
      : availableStock + quantity;

    if (nextAvailableStock < 0) {
      await client.query('ROLLBACK');
      return res.status(409).json({
        success: false,
        message: `[${camera.name}] 대여 가능 재고는 ${availableStock}대입니다.`,
      });
    }

    if (nextAvailableStock > totalStock) {
      await client.query('ROLLBACK');
      return res.status(409).json({
        success: false,
        message: `[${camera.name}] 총 재고 ${totalStock}대를 초과해 복구할 수 없습니다.`,
      });
    }

    const updateResult = await client.query(
      `UPDATE camera_models
       SET available_stock = $1
       WHERE id = $2
       RETURNING *`,
      [nextAvailableStock, cameraId]
    );

    await client.query('COMMIT');

    const actionLabel = action === 'checkout' ? '외부 대여' : '외부 반납';
    res.json({
      success: true,
      message: `${actionLabel} 처리가 완료되었습니다. 현재 가용 재고: ${nextAvailableStock}대`,
      data: updateResult.rows[0],
    });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('카메라 가용 재고 조정 오류:', err);
    res.status(500).json({ success: false, message: '서버 오류가 발생했습니다.' });
  } finally {
    client.release();
  }
});

// PATCH /api/cameras/:id - 카메라 정보 수정 (관리자 전용)
router.patch('/:id', requireAdmin, async (req, res) => {
  const { id } = req.params;
  const { name, description, total_stock } = req.body;
  try {
    const result = await db.query(
      `UPDATE camera_models
       SET name = COALESCE($1, name),
           description = COALESCE($2, description),
           total_stock = COALESCE($3, total_stock)
       WHERE id = $4 RETURNING *`,
      [name, description, total_stock ? parseInt(total_stock) : null, id]
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ success: false, message: '카메라를 찾을 수 없습니다.' });
    }
    res.json({ success: true, data: result.rows[0] });
  } catch (err) {
    console.error('카메라 수정 오류:', err);
    res.status(500).json({ success: false, message: '서버 오류가 발생했습니다.' });
  }
});

function requireAdmin(req, res, next) {
  if (!req.session || !req.session.isAdmin) {
    return res.status(403).json({ success: false, message: '관리자 권한이 필요합니다.' });
  }
  next();
}

module.exports = router;
