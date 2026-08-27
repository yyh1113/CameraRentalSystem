/**
 * src/server.js
 * 메인 Express 서버
 */

require('dotenv').config();
const express = require('express');
const session = require('express-session');
const helmet = require('helmet');
const cors = require('cors');
const path = require('path');

const db = require('./db');
const camerasRouter = require('./routes/cameras');
const lensesRouter = require('./routes/lenses');
const rentalsRouter = require('./routes/rentals');
const authRouter = require('./routes/auth');

const app = express();
const PORT = process.env.PORT || 3000;

app.use('/api/lenses', lensesRouter);

app.set('trust proxy', 1);

// ── 미들웨어 ───────────────────────────────────────────────────────────────────

app.use(helmet({
  contentSecurityPolicy: false, // 개발 편의를 위해 비활성화
}));

app.use(cors({
  origin: process.env.NODE_ENV === 'production'
    ? process.env.ALLOWED_ORIGIN
    : 'http://localhost:3000',
  credentials: true,
}));

app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(express.static(path.join(__dirname, '../public')));

// 세션 설정
app.use(session({
  secret: process.env.SESSION_SECRET || 'dev-secret-change-in-production',
  resave: false,
  saveUninitialized: false,
  cookie: {
    secure: process.env.NODE_ENV === 'production',
    httpOnly: true,
    maxAge: 1000 * 60 * 60 * 8, // 8시간
  },
}));

// ── API 라우트 ─────────────────────────────────────────────────────────────────

app.use('/api/auth', authRouter);
app.use('/api/cameras', camerasRouter);
app.use('/api/rentals', rentalsRouter);

// 헬스체크
app.get('/api/health', async (req, res) => {
  try {
    await db.query('SELECT 1');
    res.json({ success: true, status: 'ok', timestamp: Date.now() });
  } catch {
    res.status(500).json({ success: false, status: 'db_error' });
  }
});

// ── SPA 폴백 ──────────────────────────────────────────────────────────────────

app.get('/admin*', (req, res) => {
  res.sendFile(path.join(__dirname, '../public/admin.html'));
});

app.get('/equipment', (req, res) => {
  res.sendFile(path.join(__dirname, '../public/equipment.html'));
});

app.get('/apply', (req, res) => {
  res.sendFile(path.join(__dirname, '../public/apply.html'));
});

app.get('/status', (req, res) => {
  res.sendFile(path.join(__dirname, '../public/status.html'));
});

app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, '../public/index.html'));
});

// ── 전역 에러 핸들러 ───────────────────────────────────────────────────────────

app.use((err, req, res, _next) => {
  console.error('전역 오류:', err);
  res.status(err.status || 500).json({
    success: false,
    message: err.message || '서버 내부 오류가 발생했습니다.',
  });
});


// ── 서버 시작 ─────────────────────────────────────────────────────────────────

const HOST = process.env.HOST || '0.0.0.0';

app.listen(PORT, HOST, () => {
  const publicUrl = process.env.PUBLIC_URL || `http://localhost:${PORT}`;

  console.log(`
╔════════════════════════════════════════╗
║   카메라 대여 시스템                   ║
╠════════════════════════════════════════╣
║  URL: ${publicUrl}
║  ADMIN: ${publicUrl}/admin
║  ENV: ${process.env.NODE_ENV || 'development'}
╚════════════════════════════════════════╝
  `);
});

module.exports = app;
