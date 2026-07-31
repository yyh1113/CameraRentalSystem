/**
 * public/js/main.js
 * 사용자 페이지 클라이언트 스크립트
 */

let cameras = [];
let selectedCameraId = null;

let lenses = [];
let selectedLensId = null;

// ── 초기화 ─────────────────────────────────────────────────────────────────────

document.addEventListener('DOMContentLoaded', () => {
  loadCameras();
  loadLenses();

  if (window.location.hash === '#check') {
    document.getElementById('check').scrollIntoView({ behavior: 'smooth' });
  }

  document.getElementById('checkNav').addEventListener('click', (e) => {
    e.preventDefault();
    document.getElementById('check').scrollIntoView({ behavior: 'smooth' });
  });
});

// ── 카메라 목록 로드 ─────────────────────────────────────────────────────────────

async function loadCameras() {
  const grid = document.getElementById('cameraGrid');
  grid.innerHTML = '<div class="loading-spinner"><span></span><span></span><span></span></div>';

  try {
    const res = await fetch('/api/cameras');
    const json = await res.json();

    if (!json.success) throw new Error(json.message);

    cameras = json.data;
    renderCameraGrid(cameras);
    populateCameraSelect(cameras);
  } catch (err) {
    grid.innerHTML = `<div style="padding:3rem;color:var(--text-muted);font-family:var(--font-mono);font-size:.8rem">오류: ${err.message}</div>`;
  }
}

async function loadLenses() {
  const grid = document.getElementById('lensGrid');
  grid.innerHTML = '<div class="loading-spinner"><span></span><span></span><span></span></div>';

  try {
    const res = await fetch('/api/lenses');
    const json = await res.json();

    if (!json.success) throw new Error(json.message);

    lenses = json.data;
    renderLensGrid(lenses);
    populateLensSelect(lenses);

  } catch (err) {
    grid.innerHTML = `<div style="padding:3rem;color:var(--text-muted);font-family:var(--font-mono);font-size:.8rem">오류: ${err.message}</div>`;
  }
}

function renderCameraGrid(cameras) {
  const grid = document.getElementById('cameraGrid');

  if (cameras.length === 0) {
    grid.innerHTML = '<div style="padding:3rem;color:var(--text-muted);font-family:var(--font-mono);font-size:.8rem">등록된 카메라가 없습니다.</div>';
    return;
  }

  grid.classList.add('grouped-grid');

  const groups = [
    { key: 'dslr', title: 'DSLR', items: cameras.filter(cam => getCameraType(cam) === 'dslr') },
    { key: 'mirrorless', title: 'MIRRORLESS', items: cameras.filter(cam => getCameraType(cam) === 'mirrorless') },
    { key: 'film', title: 'FILM CAMERA', items: cameras.filter(cam => getCameraType(cam) === 'film') },
  ];

  grid.innerHTML = groups.map(group => {
    if (group.items.length === 0) return '';

    return `
      <div class="equipment-group">
        <div class="equipment-group-header">
          <h3>${group.title}</h3>
          <span>${group.items.length} models</span>
        </div>
        <div class="equipment-row-grid">
          ${group.items.map(cam => {
            const avail = parseInt(cam.available_stock, 10);
            const total = parseInt(cam.total_stock, 10);
            const isEmpty = avail === 0;
            const isLow = avail > 0 && avail <= total / 2;

            const stockBadgeClass = isEmpty ? 'empty' : isLow ? 'low' : 'available';
            const stockLabel = isEmpty ? '재고 없음' : `${avail}대 가능`;

            return `
              <div class="camera-card ${isEmpty ? 'out-of-stock' : ''}"
                   id="cam-${cam.id}"
                   onclick="${isEmpty ? '' : `selectCamera(${cam.id})`}">
                <div class="camera-icon">📷</div>
                <div class="camera-name">${escHtml(cam.name)}</div>
                <div class="camera-desc">${escHtml(cam.description || '동아리 보유 장비')}</div>
                <div class="camera-stock">
                  <span class="stock-badge ${stockBadgeClass}">${stockLabel}</span>
                  <span style="color:var(--text-muted);font-size:.65rem">${avail}/${total}</span>
                </div>
              </div>
            `;
          }).join('')}
        </div>
      </div>
    `;
  }).join('');
}

function renderLensGrid(lenses) {
  const grid = document.getElementById('lensGrid');

  if (lenses.length === 0) {
    grid.innerHTML = '<div style="padding:3rem;color:var(--text-muted);font-family:var(--font-mono);font-size:.8rem">선택 가능한 렌즈가 없습니다.</div>';
    return;
  }

  grid.classList.add('grouped-grid');

  const groups = [
    { key: 'dslr', title: 'DSLR LENS', items: lenses.filter(lens => getLensType(lens) === 'dslr') },
    { key: 'mirrorless', title: 'MIRRORLESS LENS', items: lenses.filter(lens => getLensType(lens) === 'mirrorless') },
  ];

  grid.innerHTML = groups.map(group => {
    if (group.items.length === 0) return '';

    return `
      <div class="equipment-group">
        <div class="equipment-group-header">
          <h3>${group.title}</h3>
          <span>${group.items.length} models</span>
        </div>
        <div class="equipment-row-grid">
          ${group.items.map(lens => {
            const avail = parseInt(lens.available_stock, 10);
            const total = parseInt(lens.total_stock, 10);
            const isEmpty = avail === 0;
            const isLow = avail > 0 && avail <= total / 2;

            const stockBadgeClass = isEmpty ? 'empty' : isLow ? 'low' : 'available';
            const stockLabel = isEmpty ? '재고 없음' : `${avail}대 가능`;

            return `
              <div class="lens-card ${isEmpty ? 'out-of-stock' : ''}"
                   id="lens-${lens.id}"
                   onclick="${isEmpty ? '' : `selectLens(${lens.id})`}">
                <div class="lens-icon">◉</div>
                <div class="lens-name">${escHtml(lens.name)}</div>
                <div class="lens-desc">${escHtml(lens.description || lens.mount || '동아리 보유 렌즈')}</div>
                <div class="lens-stock">
                  <span class="stock-badge ${stockBadgeClass}">${stockLabel}</span>
                  <span style="color:var(--text-muted);font-size:.65rem">${avail}/${total}</span>
                </div>
              </div>
            `;
          }).join('')}
        </div>
      </div>
    `;
  }).join('');
}

function getCameraType(camera) {
  const text = `${camera.name} ${camera.description || ''}`.toLowerCase();

  if (text.includes('mirrorless')) return 'mirrorless';
  if (text.includes('dslr')) return 'dslr';
  if (text.includes('film')) return 'film';

  return 'unknown';
}

function getLensType(lens) {
  const text = `${lens.name} ${lens.description || ''} ${lens.mount || ''}`.toLowerCase();

  if (text.includes('sony') || text.includes('sony e')) return 'mirrorless';
  if (text.includes('canon') || text.includes('ef') || text.includes('ef-s')) return 'dslr';

  return 'unknown';
}

function populateCameraSelect(cameras) {
  const select = document.getElementById('cameraSelect');
  select.innerHTML = '<option value="">-- 모델 선택 --</option>';

function isCompatibleLens(camera, lens) {
  if (!camera || !lens) return true;

  const cameraType = getCameraType(camera);
  const lensType = getLensType(lens);

  if (cameraType === 'film') return false;
  if (cameraType === 'mirrorless') return lensType === 'mirrorless';
  if (cameraType === 'dslr') return lensType === 'dslr';

  return true;
}

  cameras.forEach(cam => {
    if (parseInt(cam.available_stock, 10) > 0) {
      const opt = document.createElement('option');
      opt.value = cam.id;
      opt.textContent = `${cam.name} (${cam.available_stock}대 가능)`;
      select.appendChild(opt);
    }
  });

  select.onchange = (e) => {
    if (e.target.value) {
      selectCamera(parseInt(e.target.value, 10), false);
    }
  };
}

function selectCamera(id, scrollToForm = true) {
  selectedCameraId = id;

  document.querySelectorAll('.camera-card').forEach(c => c.classList.remove('selected'));

  const card = document.getElementById(`cam-${id}`);
  if (card) card.classList.add('selected');

  document.getElementById('cameraSelect').value = id;

  updateLensOptionsByCamera(true);

  if (scrollToForm) {
    document.getElementById('apply').scrollIntoView({ behavior: 'smooth' });
  }
}

function populateLensSelect(lenses) {
  const select = document.getElementById('lensSelect');
  select.innerHTML = '<option value="">-- 렌즈 선택 안 함 --</option>';

  lenses.forEach(lens => {
    if (parseInt(lens.available_stock, 10) > 0) {
      const opt = document.createElement('option');
      opt.value = lens.id;
      opt.textContent = `${lens.name} (${lens.available_stock}대 가능)`;
      select.appendChild(opt);
    }
  });

  select.onchange = (e) => {
    if (e.target.value) {
      selectLens(parseInt(e.target.value, 10), false);
    } else {
      selectedLensId = null;
      document.querySelectorAll('.lens-card').forEach(c => c.classList.remove('selected'));
    }
  };
}

function updateLensOptionsByCamera(showMessage = false) {
  const lensSelect = document.getElementById('lensSelect');
  const selectedCamera = cameras.find(cam => Number(cam.id) === Number(selectedCameraId));

  if (!selectedCamera) {
    populateLensSelect(lenses);
    renderLensGrid(lenses);
    lensSelect.disabled = false;
    return;
  }

  const cameraType = getCameraType(selectedCamera);

  if (cameraType === 'film') {
    selectedLensId = null;
    lensSelect.value = '';
    lensSelect.disabled = true;
    lensSelect.innerHTML = '<option value="">필름카메라는 렌즈 선택 불가</option>';

    document.getElementById('lensGrid').innerHTML =
      '<div class="lens-disabled-message">필름카메라는 렌즈를 선택할 수 없습니다.</div>';

    if (showMessage) {
      showAlert(document.getElementById('applyAlert'), '필름카메라는 렌즈를 선택할 수 없습니다.', 'error');
    }

    return;
  }

  lensSelect.disabled = false;

  const compatibleLenses = lenses.filter(lens => {
    if (parseInt(lens.available_stock, 10) <= 0) return true;
    return isCompatibleLens(selectedCamera, lens);
  });

  if (selectedLensId) {
    const selectedLens = lenses.find(lens => Number(lens.id) === Number(selectedLensId));

    if (selectedLens && !isCompatibleLens(selectedCamera, selectedLens)) {
      selectedLensId = null;
      lensSelect.value = '';

      if (showMessage) {
        const message = cameraType === 'dslr'
          ? 'DSLR 카메라는 DSLR 렌즈만 선택할 수 있습니다. 미러리스 렌즈 선택이 해제되었습니다.'
          : '미러리스 카메라는 미러리스 렌즈만 선택할 수 있습니다. DSLR 렌즈 선택이 해제되었습니다.';

        showAlert(document.getElementById('applyAlert'), message, 'error');
      }
    }
  }

  populateLensSelect(compatibleLenses);
  renderLensGrid(compatibleLenses);
}

function updateLensAvailabilityByCamera() {
  const lensSelect = document.getElementById('lensSelect');
  const lensGrid = document.getElementById('lensGrid');
  if (!selectedCamera) {
  lensGrid.classList.remove('is-disabled');
  lensSelect.disabled = false;
  populateLensSelect(lenses);
  renderLensGrid(lenses);
  return;
}

if (cameraType === 'film') {
  selectedLensId = null;
  lensSelect.value = '';
  lensSelect.disabled = true;
  lensSelect.innerHTML = '<option value="">필름카메라는 렌즈 선택 불가</option>';

  document.querySelectorAll('.lens-card').forEach(c => c.classList.remove('selected'));
  lensGrid.classList.add('is-disabled');
  lensGrid.innerHTML =
    '<div class="lens-disabled-message">필름카메라는 렌즈를 선택할 수 없습니다.</div>';

  return;
}

lensGrid.classList.remove('is-disabled');
lensSelect.disabled = false;
  const selectedCamera = cameras.find(cam => Number(cam.id) === Number(selectedCameraId));

  if (!selectedCamera) {
    lensSelect.disabled = false;
    populateLensSelect(lenses);
    renderLensGrid(lenses);
    updateLensAvailabilityByCamera();
    return;
  }

  const cameraType = getCameraType(selectedCamera);

  if (cameraType === 'film') {
    selectedLensId = null;
    lensSelect.value = '';
    lensSelect.disabled = true;
    lensSelect.innerHTML = '<option value="">필름카메라는 렌즈 선택 불가</option>';

    document.querySelectorAll('.lens-card').forEach(c => c.classList.remove('selected'));
    lensGrid.classList.add('is-disabled');
    lensGrid.innerHTML = '<div class="lens-disabled-message">필름카메라는 렌즈를 선택할 수 없습니다.</div>';
    lensGrid.classList.remove('is-disabled');

    return;
  }

  lensSelect.disabled = false;

  const filteredLenses = lenses.filter(lens => {
    const lensType = getLensType(lens);

    if (cameraType === 'mirrorless') {
      return lensType === 'mirrorless';
    }

    if (cameraType === 'dslr') {
      return lensType === 'dslr';
    }

    return true;
  });

  selectedLensId = null;
  lensSelect.value = '';

  populateLensSelect(filteredLenses);
  renderLensGrid(filteredLenses);
}

function selectLens(id, scrollToForm = true) {
  const selectedCamera = cameras.find(cam => Number(cam.id) === Number(selectedCameraId));
  const lens = lenses.find(lens => Number(lens.id) === Number(id));

  if (selectedCamera && lens && !isCompatibleLens(selectedCamera, lens)) {
    const cameraType = getCameraType(selectedCamera);
    const message = cameraType === 'dslr'
      ? 'DSLR 카메라는 DSLR 렌즈만 선택할 수 있습니다.'
      : '미러리스 카메라는 미러리스 렌즈만 선택할 수 있습니다.';

    showAlert(document.getElementById('applyAlert'), message, 'error');
    return;
  }
  
  selectedLensId = id;

  document.querySelectorAll('.lens-card').forEach(c => c.classList.remove('selected'));

  const card = document.getElementById(`lens-${id}`);
  if (card) card.classList.add('selected');

  document.getElementById('lensSelect').value = id;

  if (scrollToForm) {
    document.getElementById('apply').scrollIntoView({ behavior: 'smooth' });
  }
}



// ── 신청 제출 ───────────────────────────────────────────────────────────────────

async function submitApplication() {
  const btn = document.getElementById('submitBtn');
  const alertEl = document.getElementById('applyAlert');

  const data = {
    student_id: document.getElementById('studentId').value.trim(),
    student_name: document.getElementById('studentName').value.trim(),
    contact: document.getElementById('contact').value.trim(),
    camera_model_id: document.getElementById('cameraSelect').value,
    lens_model_id: document.getElementById('lensSelect').value || null,
    purpose: document.getElementById('purpose').value.trim(),
  };

  if (!data.student_id || !data.student_name || !data.contact || !data.camera_model_id) {
    showAlert(alertEl, '필수 항목(*)을 모두 입력해주세요.', 'error');
    return;
  }

  if (!/^\d{8,12}$/.test(data.student_id)) {
    showAlert(alertEl, '학번은 8~12자리 숫자로 입력해주세요.', 'error');
    return;
  }

  btn.disabled = true;
  btn.querySelector('span').textContent = '처리 중...';

  try {
    const res = await fetch('/api/rentals', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });

    const json = await res.json();

    if (json.success) {
      showAlert(
        alertEl,
        `✓ 신청이 완료되었습니다!\n` +
        `신청 번호: #${json.data.id} | ${json.data.camera_name}\n` +
        `신청 시각: ${new Date(parseInt(json.data.applied_at_ms, 10)).toLocaleString('ko-KR')}`,
        'success'
      );

      resetForm();
      loadCameras();
    } else {
      showAlert(alertEl, `✗ ${json.message}`, 'error');
    }
  } catch (err) {
    showAlert(alertEl, '네트워크 오류가 발생했습니다. 다시 시도해주세요.', 'error');
  } finally {
    btn.disabled = false;
    btn.querySelector('span').textContent = '신청 완료';
  }
}

function resetForm() {
  ['studentId', 'studentName', 'contact', 'purpose'].forEach(id => {
    document.getElementById(id).value = '';
  });

  document.getElementById('cameraSelect').value = '';
  selectedCameraId = null;
  document.getElementById('lensSelect').value = '';
  selectedLensId = null;
  document.getElementById('lensSelect').disabled = false;
  populateLensSelect(lenses);
  renderLensGrid(lenses);
  document.querySelectorAll('.camera-card').forEach(c => c.classList.remove('selected'));
  document.querySelectorAll('.lens-card').forEach(c => c.classList.remove('selected'));
}

// ── 신청 조회 ───────────────────────────────────────────────────────────────────

async function checkStatus() {
  const studentId = document.getElementById('checkStudentId').value.trim();
  const resultEl = document.getElementById('checkResult');

  if (!studentId) {
    resultEl.innerHTML = `<div class="alert error">학번을 입력해주세요.</div>`;
    return;
  }

  if (!/^\d{8,12}$/.test(studentId)) {
    resultEl.innerHTML = `<div class="alert error">올바른 학번 형식이 아닙니다. (8~12자리 숫자)</div>`;
    return;
  }

  resultEl.innerHTML = `<div class="alert info">조회 중...</div>`;

  try {
    const res = await fetch(`/api/rentals/check/${studentId}`);
    const json = await res.json();

    if (!json.success) {
      resultEl.innerHTML = `<div class="alert error">${json.message}</div>`;
      return;
    }

    if (json.data.length === 0) {
      resultEl.innerHTML = `<div class="alert info">해당 학번으로 신청한 내역이 없습니다.</div>`;
      return;
    }

    resultEl.innerHTML = json.data.map(app => {
      const appliedDate = new Date(parseInt(app.applied_at_ms, 10));

      return `
        <div class="result-card">
          <div class="result-card-header">
            <span class="result-camera">${escHtml(app.camera_name)}</span>
            <span class="status-badge status-${app.status}">${statusLabel(app.status)}</span>
          </div>
          <div class="result-meta">
            <span>신청 #${app.id}</span>
            <span>신청: ${appliedDate.toLocaleString('ko-KR')}</span>
            ${app.admin_note ? `<span style="color:var(--warning)">메모: ${escHtml(app.admin_note)}</span>` : ''}
          </div>
        </div>
      `;
    }).join('');
  } catch (err) {
    resultEl.innerHTML = `<div class="alert error">오류가 발생했습니다.</div>`;
  }
}

// ── 유틸 ────────────────────────────────────────────────────────────────────────

function showAlert(el, message, type) {
  el.className = `alert ${type}`;
  el.textContent = message;
  el.style.display = 'block';
  el.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

function statusLabel(status) {
  const map = {
    pending: '심사 중',
    approved: '대여 중',
    rejected: '반려',
    returned: '반납 완료',
  };

  return map[status] || status;
}

function escHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
