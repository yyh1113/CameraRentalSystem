/**
 * 같은 학번의 대여 신청을 동시에 보내 중복 방지와 재고 정합성을 검증한다.
 * 실행: npm run test:concurrency
 */

require('dotenv').config();
const db = require('../src/db');

const baseUrl = process.env.TEST_BASE_URL || 'http://localhost:3000';
const requestCount = Math.min(Math.max(Number(process.env.TEST_REQUEST_COUNT) || 20, 2), 100);
const testStudentId = `99${Date.now().toString().slice(-10)}`;
const testStudentName = 'Concurrency Test';

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

async function fetchJson(url, options) {
  const response = await fetch(url, options);
  const body = await response.json().catch(() => ({}));
  return { status: response.status, body };
}

async function getCamera(cameraId) {
  const result = await fetchJson(`${baseUrl}/api/cameras`);
  assert(result.status === 200 && result.body.success, '카메라 목록을 조회할 수 없습니다.');

  if (!cameraId) {
    // 렌즈가 필요 없는 세트/필름 카메라를 골라 학번 중복과 카메라 재고만 검증한다.
    return result.body.data.find(camera => {
      const description = String(camera.description || '').toLowerCase();
      return Number(camera.available_stock) > 0 &&
        (Boolean(camera.included_lens_name) || description.includes('film'));
    });
  }

  return result.body.data.find(camera => Number(camera.id) === Number(cameraId));
}

async function cleanupTestApplications(applicationIds) {
  if (applicationIds.length === 0) return;

  const client = await db.getClient();

  try {
    await client.query('BEGIN');

    const result = await client.query(
      `SELECT id, camera_model_id, lens_model_id, bag_count, status
       FROM rental_applications
       WHERE id = ANY($1::int[])
         AND student_id = $2
         AND student_name = $3
       FOR UPDATE`,
      [applicationIds, testStudentId, testStudentName]
    );

    for (const application of result.rows) {
      if (!['pending', 'approved'].includes(application.status)) continue;

      await client.query(
        `UPDATE camera_models
         SET available_stock = available_stock + 1
         WHERE id = $1`,
        [application.camera_model_id]
      );

      if (application.lens_model_id) {
        await client.query(
          `UPDATE lens_models
           SET available_stock = available_stock + 1
           WHERE id = $1`,
          [application.lens_model_id]
        );
      }

      if (Number(application.bag_count) > 0) {
        await client.query(
          `UPDATE bag_inventory
           SET available_stock = available_stock + $1
           WHERE id = 1`,
          [application.bag_count]
        );
      }
    }

    await client.query(
      `DELETE FROM rental_applications
       WHERE id = ANY($1::int[])
         AND student_id = $2
         AND student_name = $3`,
      [applicationIds, testStudentId, testStudentName]
    );

    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

async function run() {
  const target = new URL(baseUrl);
  const isLocal = ['localhost', '127.0.0.1', '::1'].includes(target.hostname);

  if (!isLocal && process.env.ALLOW_REMOTE_CONCURRENCY_TEST !== 'true') {
    throw new Error('원격 서버 테스트는 ALLOW_REMOTE_CONCURRENCY_TEST=true 설정이 필요합니다.');
  }

  const health = await fetchJson(`${baseUrl}/api/health`);
  assert(health.status === 200 && health.body.success, `${baseUrl} 서버 또는 DB에 연결할 수 없습니다.`);

  const requestedCameraId = process.env.TEST_CAMERA_ID || null;
  const cameraBefore = await getCamera(requestedCameraId);
  assert(
    cameraBefore,
    '렌즈 선택 없이 신청할 수 있는 대여 가능 세트/필름 카메라가 없습니다. TEST_CAMERA_ID를 지정해주세요.'
  );

  const stockBefore = Number(cameraBefore.available_stock);
  const payload = {
    student_id: testStudentId,
    student_name: testStudentName,
    contact: '010-0000-0000',
    camera_model_id: cameraBefore.id,
    lens_model_id: null,
    bag_requested: false,
    purpose: '동시성 자동 테스트',
  };

  let releaseRequests;
  const startGate = new Promise(resolve => {
    releaseRequests = resolve;
  });

  const attempts = Array.from({ length: requestCount }, async (_, index) => {
    await startGate;
    const startedAt = performance.now();

    try {
      const result = await fetchJson(`${baseUrl}/api/rentals`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      return {
        request: index + 1,
        status: result.status,
        elapsedMs: Math.round(performance.now() - startedAt),
        body: result.body,
      };
    } catch (error) {
      return {
        request: index + 1,
        status: 0,
        elapsedMs: Math.round(performance.now() - startedAt),
        body: { message: error.message },
      };
    }
  });

  console.log(`\n동일 학번 ${testStudentId}으로 ${requestCount}개 요청을 동시에 전송합니다.`);
  releaseRequests();
  const results = await Promise.all(attempts);
  const successes = results.filter(result => result.status === 201);
  const conflicts = results.filter(result => result.status === 409);
  const applicationIds = successes
    .map(result => Number(result.body.data?.id))
    .filter(Number.isInteger);

  try {
    const cameraAfterRequests = await getCamera(cameraBefore.id);
    const stockAfterRequests = Number(cameraAfterRequests.available_stock);

    console.table(results.map(result => ({
      request: result.request,
      status: result.status,
      elapsed_ms: result.elapsedMs,
      message: result.body.message || '',
    })));

    console.log(`성공(201): ${successes.length}건`);
    console.log(`중복 거절(409): ${conflicts.length}건`);
    console.log(`카메라 재고: ${stockBefore} -> ${stockAfterRequests}`);

    assert(successes.length === 1, `성공 요청이 1건이어야 하지만 ${successes.length}건입니다.`);
    assert(conflicts.length === requestCount - 1, '나머지 요청이 모두 409로 거절되지 않았습니다.');
    assert(stockAfterRequests === stockBefore - 1, '신청 후 카메라 재고가 정확히 1개만 차감되지 않았습니다.');

    console.log('\nPASS: 동시 신청 중 1건만 저장되고 나머지는 중복으로 거절되었습니다.');
  } finally {
    await cleanupTestApplications(applicationIds);

    const cameraAfterCleanup = await getCamera(cameraBefore.id);
    const stockAfterCleanup = Number(cameraAfterCleanup.available_stock);

    assert(stockAfterCleanup === stockBefore, '테스트 정리 후 카메라 재고가 원래 값으로 복구되지 않았습니다.');
    console.log(`정리 완료: 테스트 신청 삭제, 카메라 재고 ${stockAfterCleanup}개로 복구`);
  }
}

run()
  .catch(error => {
    console.error(`\nFAIL: ${error.message}`);
    process.exitCode = 1;
  })
  .finally(async () => {
    await db.pool.end();
  });
