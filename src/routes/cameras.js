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
