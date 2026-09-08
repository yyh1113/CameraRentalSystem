const express = require('express');
const router = express.Router();
const db = require('../db');

router.get('/', async (_req, res) => {
  try {
    const result = await db.query(`
      SELECT id, name, description, mount, total_stock, available_stock
      FROM lens_models
      WHERE is_separately_rentable = TRUE
      ORDER BY name
    `);

    res.json({ success: true, data: result.rows });
  } catch (err) {
    console.error('렌즈 목록 조회 오류:', err);
    res.status(500).json({ success: false, message: '서버 오류가 발생했습니다.' });
  }
});

module.exports = router;
