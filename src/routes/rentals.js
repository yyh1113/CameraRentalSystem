/**
 * src/routes/rentals.js
 * 대여 신청 관련 라우트
 */

const express = require('express');
const router = express.Router();
const db = require('../db');
const { buildRentalWorkbook } = require('../services/rentalExcel');

// ── 헬퍼 ──────────────────────────────────────────────────────────────────────

function requireAdmin(req, res, next) {
  if (!req.session || !req.session.isAdmin) {
    return res.status(403).json({ success: false, message: '관리자 권한이 필요합니다.' });
  }
  next();
}

function validateStudentId(studentId) {
  return /^\d{8,12}$/.test(studentId);
}

function parsePositiveInteger(value) {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
}

function getCameraType(camera) {
  const text = `${camera.name} ${camera.description || ''}`.toLowerCase();

  if (text.includes('film')) return 'film';
  if (text.includes('mirrorless')) return 'mirrorless';
  if (text.includes('dslr')) return 'dslr';

  return 'unknown';
}

function getLensType(lens) {
  const text = `${lens.name} ${lens.description || ''} ${lens.mount || ''}`.toLowerCase();

  if (text.includes('sony') || text.includes('sony e')) return 'mirrorless';
  if (text.includes('canon') || text.includes('ef') || text.includes('ef-s')) return 'dslr';

  return 'unknown';
}


// ── 공개 라우트 ───────────────────────────────────────────────────────────────

/**
 * POST /api/rentals
 * 대여 신청 - 신청 시간 기준 저장
 */
router.post('/', async (req, res) => {
  const {
    student_id,
    student_name,
    contact,
    camera_model_id,
    lens_model_id,
    bag_requested,
    purpose,
  } = req.body;

  if (!student_id || !student_name || !contact || !camera_model_id) {
    return res.status(400).json({ success: false, message: '필수 항목을 모두 입력해주세요.' });
  }

  // 기존 DB와 엑셀 연동을 유지하기 위해 대여 시간은 purpose 필드에 저장한다.
  const rentalTime = typeof purpose === 'string' ? purpose.trim() : '';
  if (!rentalTime) {
    return res.status(400).json({ success: false, message: '대여 시간을 입력해주세요.' });
  }

  const sid = String(student_id).trim();
  const cameraModelId = parsePositiveInteger(camera_model_id);
  const lensModelId =
  lens_model_id === undefined || lens_model_id === null || lens_model_id === ''
    ? null
    : parsePositiveInteger(lens_model_id);

  const bagRequested = bag_requested === true || bag_requested === 'true';
  const bagCount = bagRequested ? 1 : 0;

  if (!validateStudentId(sid)) {
    return res.status(400).json({ success: false, message: '올바른 학번 형식이 아닙니다. (8~12자리 숫자)' });
  }

  if (!cameraModelId) {
    return res.status(400).json({ success: false, message: '올바른 카메라 모델이 아닙니다.' });
  }

  if (lens_model_id && !lensModelId) {
  return res.status(400).json({ success: false, message: '올바른 렌즈 모델이 아닙니다.' });
  }

  const appliedAtMs = Date.now();

  const client = await db.getClient();

  try {
    await client.query('BEGIN');

    const dupCheck = await client.query(
      `SELECT ra.id, ra.status, cm.name AS camera_name
       FROM rental_applications ra
       JOIN camera_models cm ON cm.id = ra.camera_model_id
       WHERE ra.student_id = $1
         AND ra.status IN ('pending', 'approved')
       LIMIT 1`,
      [sid]
    );

    if (dupCheck.rows.length > 0) {
      await client.query('ROLLBACK');

      const existing = dupCheck.rows[0];
      const statusLabel = existing.status === 'pending' ? '심사 중' : '대여 중';

      return res.status(409).json({
        success: false,
        message: `이미 ${statusLabel}인 신청이 있습니다. (카메라: ${existing.camera_name})`,
        existingApplicationId: existing.id,
      });
    }

    const cameraResult = await client.query(
      `SELECT id, name, available_stock, description, included_lens_name
       FROM camera_models
       WHERE id = $1
       FOR UPDATE`,
      [cameraModelId]
    );

    if (cameraResult.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ success: false, message: '존재하지 않는 카메라 모델입니다.' });
    }

    const camera = cameraResult.rows[0];

    if (camera.available_stock <= 0) {
      await client.query('ROLLBACK');

      return res.status(409).json({
        success: false,
        message: `[${camera.name}] 재고가 없습니다. 현재 대여 가능: 0대`,
      });
    }

    const cameraType = getCameraType(camera);

    const hasIncludedLens = Boolean(camera.included_lens_name);

    // 기본 렌즈가 없는 교환식 렌즈 카메라만 별도 렌즈 선택을 필수로 한다.
    if ((cameraType === 'dslr' || cameraType === 'mirrorless') && !hasIncludedLens && !lensModelId) {
      await client.query('ROLLBACK');
      const cameraTypeLabel = cameraType === 'dslr' ? 'DSLR' : '미러리스';

      return res.status(400).json({
        success: false,
        message: `${cameraTypeLabel} 카메라는 렌즈를 반드시 선택해야 합니다.`,
      });
    }

    if (hasIncludedLens && lensModelId) {
      await client.query('ROLLBACK');
      return res.status(400).json({
        success: false,
        message: `[${camera.name}]에는 ${camera.included_lens_name} 렌즈가 포함되어 있어 별도 렌즈를 선택할 수 없습니다.`,
      });
    }

let lens = null;

if (lensModelId) {
  const lensResult = await client.query(
    `SELECT id, name, available_stock, description, mount
     FROM lens_models
     WHERE id = $1
       AND is_separately_rentable = TRUE
     FOR UPDATE`,
    [lensModelId]
  );

  if (lensResult.rows.length === 0) {
    await client.query('ROLLBACK');
    return res.status(404).json({
      success: false,
      message: '존재하지 않는 렌즈 모델입니다.',
    });
  }

  lens = lensResult.rows[0];

  const lensType = getLensType(lens);

  if (cameraType === 'film') {
    await client.query('ROLLBACK');
    return res.status(400).json({
      success: false,
      message: '필름카메라는 렌즈 신청이 불가합니다.',
    });
  }

  if (cameraType === 'mirrorless' && lensType !== 'mirrorless') {
    await client.query('ROLLBACK');
    return res.status(400).json({
      success: false,
      message: '미러리스 카메라에 맞는 렌즈가 아닙니다.',
    });
  }

  if (cameraType === 'dslr' && lensType !== 'dslr') {
    await client.query('ROLLBACK');
    return res.status(400).json({
      success: false,
      message: 'DSLR 카메라에 맞는 렌즈가 아닙니다.',
    });
  }

  if (lens.available_stock <= 0) {
    await client.query('ROLLBACK');
    return res.status(409).json({
      success: false,
      message: `[${lens.name}] 재고가 없습니다.`,
    });
  }
}

    // 가방 신청 시 행을 잠가 동시 신청으로 재고가 음수가 되는 상황을 막는다.
    if (bagCount > 0) {
      const bagResult = await client.query(
        `SELECT id, available_stock
         FROM bag_inventory
         WHERE id = 1
         FOR UPDATE`
      );

      if (bagResult.rows.length === 0 || bagResult.rows[0].available_stock < bagCount) {
        await client.query('ROLLBACK');
        return res.status(409).json({
          success: false,
          message: '대여 가능한 가방이 없습니다.',
        });
      }
    }

    // 가방 신청 여부도 신청 내역에 저장해야 엑셀의 Y/N 열과 재고 복구에 사용할 수 있다.
    const insertResult = await client.query(
  `INSERT INTO rental_applications
     (student_id, student_name, contact, camera_model_id, lens_model_id, bag_count,
      purpose, applied_at_ms, applied_at)
   VALUES ($1, $2, $3, $4, $5, $6, $7, $8, NOW())
   RETURNING *`,
  [
    sid,
    student_name.trim(),
    contact.trim(),
    cameraModelId,
    lensModelId,
    bagCount,
    rentalTime,
    appliedAtMs,
  ]
);


    await client.query(
      `UPDATE camera_models
       SET available_stock = available_stock - 1
       WHERE id = $1`,
      [cameraModelId]
    );

  if (lensModelId) {
    await client.query(
      `UPDATE lens_models
      SET available_stock = available_stock - 1
      WHERE id = $1`,
      [lensModelId]
    );
  }

    // 신청 저장과 같은 트랜잭션에서 가방 재고를 차감한다.
    if (bagCount > 0) {
      await client.query(
        `UPDATE bag_inventory
         SET available_stock = available_stock - $1
         WHERE id = 1`,
        [bagCount]
      );
    }

    await client.query('COMMIT');

    res.status(201).json({
      success: true,
      message: '대여 신청이 완료되었습니다.',
      data: {
        ...insertResult.rows[0],
        camera_name: camera.name,
        lens_name: lens ? lens.name : null,
      },
    });
  } catch (err) {
    await client.query('ROLLBACK');

    if (err.code === '23505') {
      return res.status(409).json({
        success: false,
        message: '이미 심사 중이거나 대여 중인 신청이 있습니다.',
      });
    }

    console.error('대여 신청 오류:', err);
    res.status(500).json({ success: false, message: '서버 오류가 발생했습니다.' });
  } finally {
    client.release();
  }
});

/**
 * GET /api/rentals/check/:studentId
 * 학번으로 신청 현황 조회
 */
router.get('/check/:studentId', async (req, res) => {
  const { studentId } = req.params;

  if (!validateStudentId(studentId)) {
    return res.status(400).json({ success: false, message: '올바른 학번 형식이 아닙니다.' });
  }

  try {
    const result = await db.query(
  `SELECT ra.id, ra.status,
          ra.applied_at, ra.applied_at_ms, ra.admin_note,
          cm.name AS camera_name,
          cm.included_lens_name,
          lm.name AS lens_name
   FROM rental_applications ra
   JOIN camera_models cm ON cm.id = ra.camera_model_id
   LEFT JOIN lens_models lm ON lm.id = ra.lens_model_id
   WHERE ra.student_id = $1
   ORDER BY ra.applied_at_ms DESC`,
  [studentId]
  );

    res.json({ success: true, data: result.rows });
  } catch (err) {
    console.error('신청 조회 오류:', err);
    res.status(500).json({ success: false, message: '서버 오류가 발생했습니다.' });
  }
});


/**
 * PATCH /api/rentals/:id/cancel
 * 본인 신청 취소 - pending 상태만 가능
 */
router.patch('/:id/cancel', async (req, res) => {
  const { id } = req.params;
  const { student_id } = req.body;

  const rentalId = parsePositiveInteger(id);
  const sid = String(student_id || '').trim();

  if (!rentalId) {
    return res.status(400).json({ success: false, message: '올바른 신청 ID가 아닙니다.' });
  }

  if (!validateStudentId(sid)) {
    return res.status(400).json({ success: false, message: '올바른 학번 형식이 아닙니다.' });
  }

  const client = await db.getClient();

  try {
    await client.query('BEGIN');

    const appResult = await client.query(
      `SELECT *
       FROM rental_applications
       WHERE id = $1 AND student_id = $2
       FOR UPDATE`,
      [rentalId, sid]
    );

    if (appResult.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({
        success: false,
        message: '신청 내역을 찾을 수 없습니다.',
      });
    }

    const app = appResult.rows[0];

    if (app.status !== 'pending') {
      await client.query('ROLLBACK');
      return res.status(400).json({
        success: false,
        message: '심사 중인 신청만 취소할 수 있습니다.',
      });
    }

    await client.query(
      `UPDATE camera_models
       SET available_stock = available_stock + 1
       WHERE id = $1`,
      [app.camera_model_id]
    );

    if (app.lens_model_id) {
      await client.query(
        `UPDATE lens_models
         SET available_stock = available_stock + 1
         WHERE id = $1`,
        [app.lens_model_id]
      );
    }

    // 신청자가 취소하면 신청 당시 차감했던 가방 수량을 복구한다.
    if (app.bag_count > 0) {
      await client.query(
        `UPDATE bag_inventory
         SET available_stock = available_stock + $1
         WHERE id = 1`,
        [app.bag_count]
      );
    }

    const updateResult = await client.query(
      `UPDATE rental_applications
       SET status = 'cancelled',
           admin_note = COALESCE(admin_note, '신청자가 직접 취소함')
       WHERE id = $1
       RETURNING *`,
      [rentalId]
    );

    await client.query('COMMIT');

    res.json({
      success: true,
      message: '신청이 취소되었습니다. 새 장비로 다시 신청할 수 있습니다.',
      data: updateResult.rows[0],
    });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('신청 취소 오류:', err);
    res.status(500).json({ success: false, message: '서버 오류가 발생했습니다.' });
  } finally {
    client.release();
  }
});

// ── 관리자 전용 라우트 ─────────────────────────────────────────────────────────

/**
 * GET /api/rentals/export
 * 현재 심사 중/대여 중인 신청을 견본 형식의 Excel 파일로 내보내기
 */
router.get('/export', requireAdmin, async (req, res) => {
  try {
    const [rentalsResult, camerasResult, lensesResult, bagResult] = await Promise.all([
      db.query(`
        SELECT
          ra.student_name,
          ra.bag_count,
          ra.purpose,
          ra.applied_at_ms,
          cm.name AS camera_name,
          cm.included_lens_name,
          lm.name AS lens_name
        FROM rental_applications ra
        JOIN camera_models cm ON cm.id = ra.camera_model_id
        LEFT JOIN lens_models lm ON lm.id = ra.lens_model_id
        WHERE ra.status IN ('pending', 'approved')
        ORDER BY ra.applied_at_ms ASC
      `),
      db.query(`SELECT name, total_stock, available_stock FROM camera_models ORDER BY id`),
      db.query(`
        SELECT name, total_stock, available_stock
        FROM lens_models
        WHERE is_separately_rentable = TRUE
        ORDER BY id
      `),
      db.query(`SELECT total_stock, available_stock FROM bag_inventory WHERE id = 1`),
    ]);

    const workbook = buildRentalWorkbook({
      rentals: rentalsResult.rows,
      cameras: camerasResult.rows,
      lenses: lensesResult.rows,
      bagInventory: bagResult.rows[0] || { total_stock: 12, available_stock: 12 },
    });
    const buffer = await workbook.xlsx.writeBuffer();
    const date = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Seoul',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());
    const downloadName = `카메라_대여현황_${date}.xlsx`;

    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="camera-rentals-${date}.xlsx"; filename*=UTF-8''${encodeURIComponent(downloadName)}`
    );
    res.send(Buffer.from(buffer));
  } catch (err) {
    console.error('엑셀 내보내기 오류:', err);
    res.status(500).json({ success: false, message: '엑셀 파일 생성 중 오류가 발생했습니다.' });
  }
});

/**
 * GET /api/rentals
 * 전체 신청 목록 (관리자) - 신청 시간순 정렬
 */
router.get('/', requireAdmin, async (req, res) => {
  const { status, camera_id, sort = 'desc', page = 1, limit = 20 } = req.query;

  const pageNum = parsePositiveInteger(page) || 1;
  const limitNum = parsePositiveInteger(limit) || 20;
  const offset = (pageNum - 1) * limitNum;

  let whereConditions = [];
  let params = [];
  let paramIndex = 1;

  if (status) {
    whereConditions.push(`ra.status = $${paramIndex++}`);
    params.push(status);
  }

  if (camera_id) {
    const cameraModelId = parsePositiveInteger(camera_id);

    if (!cameraModelId) {
      return res.status(400).json({ success: false, message: '올바른 카메라 모델이 아닙니다.' });
    }

    whereConditions.push(`ra.camera_model_id = $${paramIndex++}`);
    params.push(cameraModelId);
  }

  const whereClause = whereConditions.length > 0
    ? 'WHERE ' + whereConditions.join(' AND ')
    : '';

  const sortOrder = sort === 'asc' ? 'ASC' : 'DESC';

  try {
    const countResult = await db.query(
      `SELECT COUNT(*)
       FROM rental_applications ra
       ${whereClause}`,
      params
    );

    const dataResult = await db.query(
  `SELECT
     ra.*,
     cm.name AS camera_name,
     cm.included_lens_name,
     cm.available_stock AS camera_available_stock,
     cm.total_stock AS camera_total_stock,
     lm.name AS lens_name,
     lm.available_stock AS lens_available_stock,
     lm.total_stock AS lens_total_stock
     FROM rental_applications ra
     JOIN camera_models cm ON cm.id = ra.camera_model_id
     LEFT JOIN lens_models lm ON lm.id = ra.lens_model_id
     ${whereClause}
     ORDER BY ra.applied_at_ms ${sortOrder}
     LIMIT $${paramIndex++} OFFSET $${paramIndex++}`,
     [...params, limitNum, offset]
    );

    const total = parseInt(countResult.rows[0].count, 10);

    res.json({
      success: true,
      data: dataResult.rows,
      pagination: {
        total,
        page: pageNum,
        limit: limitNum,
        totalPages: Math.ceil(total / limitNum),
      },
    });
  } catch (err) {
    console.error('신청 목록 조회 오류:', err);
    res.status(500).json({ success: false, message: '서버 오류가 발생했습니다.' });
  }
});

/**
 * PATCH /api/rentals/:id/status
 * 신청 상태 변경 (관리자): pending → approved/rejected, approved → returned/rejected
 */
router.patch('/:id/status', requireAdmin, async (req, res) => {
  const { id } = req.params;
  const { status, admin_note } = req.body;

  const rentalId = parsePositiveInteger(id);

  if (!rentalId) {
    return res.status(400).json({ success: false, message: '올바른 신청 ID가 아닙니다.' });
  }

  const validTransitions = {
    pending: ['approved', 'rejected'],
    approved: ['returned', 'rejected'],
    rejected: [],
    returned: [],
  };

  const client = await db.getClient();

  try {
    await client.query('BEGIN');

  const appResult = await client.query(
  `SELECT ra.*, cm.name AS camera_name, lm.name AS lens_name
   FROM rental_applications ra
   JOIN camera_models cm ON cm.id = ra.camera_model_id
   LEFT JOIN lens_models lm ON lm.id = ra.lens_model_id
   WHERE ra.id = $1
   FOR UPDATE OF ra`,
  [rentalId]
);

    if (appResult.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ success: false, message: '신청을 찾을 수 없습니다.' });
    }

    const app = appResult.rows[0];
    const allowed = validTransitions[app.status] || [];

    if (!allowed.includes(status)) {
      await client.query('ROLLBACK');

      return res.status(400).json({
        success: false,
        message: `[${app.status}] 상태에서 [${status}]로 변경할 수 없습니다.`,
      });
    }

    let extraUpdates = '';

    if (status === 'approved') {
      extraUpdates = ', approved_at = NOW()';
    } else if (status === 'returned') {
      extraUpdates = ', returned_at = NOW()';

      await client.query(
        `UPDATE camera_models
         SET available_stock = available_stock + 1
         WHERE id = $1`,
        [app.camera_model_id]
      );

      if (app.lens_model_id) {
    await client.query(
      `UPDATE lens_models
       SET available_stock = available_stock + 1
       WHERE id = $1`,
      [app.lens_model_id]
    );
  }

      // 반납 완료 처리 시 가방도 카메라·렌즈와 함께 재고로 돌려놓는다.
      if (app.bag_count > 0) {
        await client.query(
          `UPDATE bag_inventory
           SET available_stock = available_stock + $1
           WHERE id = 1`,
          [app.bag_count]
        );
      }

    } else if (status === 'rejected') {
      await client.query(
        `UPDATE camera_models
         SET available_stock = available_stock + 1
         WHERE id = $1`,
        [app.camera_model_id]
      );

      if (app.lens_model_id) {
        await client.query(
          `UPDATE lens_models
          SET available_stock = available_stock + 1
          WHERE id = $1`,
          [app.lens_model_id]
        );
      }

      // 반려된 신청은 대여로 이어지지 않으므로 선점한 가방 재고를 복구한다.
      if (app.bag_count > 0) {
        await client.query(
          `UPDATE bag_inventory
           SET available_stock = available_stock + $1
           WHERE id = 1`,
          [app.bag_count]
        );
      }

    }

    const updateResult = await client.query(
      `UPDATE rental_applications
       SET status = $1, admin_note = COALESCE($2, admin_note) ${extraUpdates}
       WHERE id = $3
       RETURNING *`,
      [status, admin_note || null, rentalId]
    );

    await client.query('COMMIT');

    res.json({
      success: true,
      message: `신청이 [${status}] 상태로 변경되었습니다.`,
      data: {
        ...updateResult.rows[0],
        camera_name: app.camera_name,
      },
    });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('상태 변경 오류:', err);
    res.status(500).json({ success: false, message: '서버 오류가 발생했습니다.' });
  } finally {
    client.release();
  }
});

/**
 * GET /api/rentals/stats
 * 신청 통계 요약 (관리자 대시보드용)
 */
router.get('/stats', requireAdmin, async (req, res) => {
  try {
    const stats = await db.query(`
      SELECT
        COUNT(*) FILTER (WHERE status = 'pending')  AS pending_count,
        COUNT(*) FILTER (WHERE status = 'approved') AS approved_count,
        COUNT(*) FILTER (WHERE status = 'rejected') AS rejected_count,
        COUNT(*) FILTER (WHERE status = 'returned') AS returned_count,
        COUNT(*) AS total_count
      FROM rental_applications
    `);

    const cameraStats = await db.query(`
      SELECT
        cm.name,
        cm.total_stock,
        cm.available_stock,
        cm.total_stock - cm.available_stock AS in_use,
        COUNT(ra.id) FILTER (WHERE ra.status = 'pending') AS pending_requests
      FROM camera_models cm
      LEFT JOIN rental_applications ra ON ra.camera_model_id = cm.id
      GROUP BY cm.id
      ORDER BY cm.name
    `);

    res.json({
      success: true,
      data: {
        summary: stats.rows[0],
        cameras: cameraStats.rows,
      },
    });
  } catch (err) {
    console.error('통계 조회 오류:', err);
    res.status(500).json({ success: false, message: '서버 오류가 발생했습니다.' });
  }
});

module.exports = router;
