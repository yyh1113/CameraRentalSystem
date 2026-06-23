/**
 * src/routes/auth.js
 * 관리자 인증 라우트
 */

const express = require('express');
const router = express.Router();

// POST /api/auth/admin/login
router.post('/admin/login', (req, res) => {
  const { password } = req.body;
  const adminPassword = process.env.ADMIN_PASSWORD || 'admin1234';

  if (!password) {
    return res.status(400).json({ success: false, message: '비밀번호를 입력해주세요.' });
  }

  if (password !== adminPassword) {
    return res.status(401).json({ success: false, message: '비밀번호가 올바르지 않습니다.' });
  }

  req.session.isAdmin = true;
  req.session.loginAt = Date.now();

  res.json({ success: true, message: '관리자 로그인 성공' });
});

// POST /api/auth/admin/logout
router.post('/admin/logout', (req, res) => {
  req.session.destroy((err) => {
    if (err) {
      return res.status(500).json({ success: false, message: '로그아웃 오류' });
    }
    res.clearCookie('connect.sid');
    res.json({ success: true, message: '로그아웃 완료' });
  });
});

// GET /api/auth/admin/me
router.get('/admin/me', (req, res) => {
  res.json({
    success: true,
    isAdmin: !!(req.session && req.session.isAdmin),
  });
});

module.exports = router;
