/**
 * public/js/main.js
 * 사용자 페이지 클라이언트 스크립트
 */

let cameras = [];
let selectedCameraId = null;

let lenses = [];
let selectedLensId = null;

// ── 초기화 ─────────────────────────────────────────────────────────────────────

document.addEventListener('DOMContentLoaded', async () => {
  const page = document.body.dataset.page;

  if (page === 'equipment' || page === 'apply') {
    await Promise.all([loadCameras(), loadLenses()]);
  }

  if (page === 'apply') {
    updateLensOptionsByCamera();
    applySelectionsFromQuery();
  }

  const checkInput = document.getElementById('checkStudentId');
  if (checkInput) {
    checkInput.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') checkStatus();
    });
  }
});

function applySelectionsFromQuery() {
  const params = new URLSearchParams(window.location.search);
  const cameraId = Number(params.get('camera'));
  const lensId = Number(params.get('lens'));

  if (cameraId && cameras.some(camera => Number(camera.id) === cameraId)) {
    selectCamera(cameraId, false);
  }

  if (selectedCameraId && lensId && lenses.some(lens => Number(lens.id) === lensId)) {
    selectLens(lensId, false);
  }
}

// ── 카메라 목록 로드 ─────────────────────────────────────────────────────────────

async function loadCameras() {
  const grid = document.getElementById('cameraGrid');
  const select = document.getElementById('cameraSelect');
  if (!grid && !select) return;

  if (grid) {
    grid.innerHTML = '<div class="loading-spinner"><span></span><span></span><span></span></div>';
  }

  try {
    const res = await fetch('/api/cameras');
    const json = await res.json();

    if (!json.success) throw new Error(json.message);

    cameras = json.data;
    if (grid) renderCameraGrid(cameras);
    if (select) populateCameraSelect(cameras);
  } catch (err) {
    if (grid) {
      grid.innerHTML = `<div style="padding:3rem;color:var(--text-muted);font-family:var(--font-mono);font-size:.8rem">오류: ${err.message}</div>`;
    }
  }
}

async function loadLenses() {
  const grid = document.getElementById('lensGrid');
  const select = document.getElementById('lensSelect');
  if (!grid && !select) return;

  if (grid) {
    grid.innerHTML = '<div class="loading-spinner"><span></span><span></span><span></span></div>';
  }

  try {
    const res = await fetch('/api/lenses');
    const json = await res.json();

    if (!json.success) throw new Error(json.message);

    lenses = json.data;
    if (grid) renderLensGrid(lenses);
    if (select) populateLensSelect(lenses);

  } catch (err) {
    if (grid) {
      grid.innerHTML = `<div style="padding:3rem;color:var(--text-muted);font-family:var(--font-mono);font-size:.8rem">오류: ${err.message}</div>`;
    }
  }
}

function renderCameraGrid(cameras) {
  const grid = document.getElementById('cameraGrid');
  if (!grid) return;

  if (cameras.length === 0) {
    grid.innerHTML = '<div style="padding:3rem;color:var(--text-muted);font-family:var(--font-mono);font-size:.8rem">등록된 카메라가 없습니다.</div>';
    return;
  }

  grid.classList.add('grouped-grid');

  const groups = [
    { key: 'dslr', title: 'DSLR', items: cameras.filter(cam => getCameraType(cam) === 'dslr') },
    { key: 'mirrorless', title: 'MIRRORLESS', items: cameras.filter(cam => getCameraType(cam) === 'mirrorless') },
    {
      key: 'film',
      title: 'FILM CAMERA',
      note: '필름카메라는 렌즈 대여가 불가합니다.',
      noteEn: 'Lens rental is not available for film cameras.',
      items: cameras.filter(cam => getCameraType(cam) === 'film'),
    },
  ];

  grid.innerHTML = groups.map(group => {
    if (group.items.length === 0) return '';

    return `
      <div class="equipment-group">
        <div class="equipment-group-header">
          <div class="equipment-group-heading">
            <h3>${group.title}</h3>
            ${group.note ? `<p class="equipment-group-note">${group.note} <small>${group.noteEn}</small></p>` : ''}
          </div>
          <span class="equipment-model-count">${group.items.length} models</span>
        </div>
        <div class="equipment-row-grid">
          ${group.items.map(cam => {
            const avail = parseInt(cam.available_stock, 10);
            const total = parseInt(cam.total_stock, 10);
            const isEmpty = avail === 0;
            const isLow = avail > 0 && avail <= total / 2;

            const stockBadgeClass = isEmpty ? 'empty' : isLow ? 'low' : 'available';
            const stockLabel = isEmpty
              ? '재고 없음 <small>Out of stock</small>'
              : `${avail}대 가능 <small>${avail} available</small>`;

            return `
              <div class="camera-card ${isEmpty ? 'out-of-stock' : ''}"
                   id="cam-${cam.id}"
                   onclick="${isEmpty ? '' : `selectCamera(${cam.id})`}">
                <div class="camera-icon">📷</div>
                <div class="camera-name">${escHtml(cam.name)}</div>
                <div class="camera-desc">${escHtml(cam.description || '동아리 보유 장비')}</div>
                ${cam.included_lens_name
                  ? `<div class="camera-included-lens">기본 렌즈 포함 <small>Included lens</small>: ${escHtml(cam.included_lens_name)}</div>`
                  : ''}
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
  if (!grid) return;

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
          <span class="equipment-model-count">${group.items.length} models</span>
        </div>
        <div class="equipment-row-grid">
          ${group.items.map(lens => {
            const avail = parseInt(lens.available_stock, 10);
            const total = parseInt(lens.total_stock, 10);
            const isEmpty = avail === 0;
            const isLow = avail > 0 && avail <= total / 2;

            const stockBadgeClass = isEmpty ? 'empty' : isLow ? 'low' : 'available';
            const stockLabel = isEmpty
              ? '재고 없음 <small>Out of stock</small>'
              : `${avail}대 가능 <small>${avail} available</small>`;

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

function isCompatibleLens(camera, lens) {
  if (!camera || !lens) return true;

  const cameraType = getCameraType(camera);
  const lensType = getLensType(lens);

  if (cameraType === 'film') return false;
  if (cameraType === 'mirrorless') return lensType === 'mirrorless';
  if (cameraType === 'dslr') return lensType === 'dslr';
  return true;
}

function populateCameraSelect(cameras) {
  const select = document.getElementById('cameraSelect');
  if (!select) return;

  select.innerHTML = '<option value="">-- 모델 선택 --</option>';

  cameras.forEach(cam => {
    if (parseInt(cam.available_stock, 10) > 0) {
      const opt = document.createElement('option');
      opt.value = cam.id;
      opt.textContent = `${cam.name} (${cam.available_stock}대 가능)`;
      select.appendChild(opt);
    }
  });

  select.onchange = () => {
    const value = select.value;

    if (!value) {
      selectedCameraId = null;
    } else {
      selectedCameraId = parseInt(value, 10);
    }

    updateLensOptionsByCamera(true);
    syncSelectedCameraCard();
  };
}

function syncSelectedCameraCard() {
  document.querySelectorAll('.camera-card').forEach(c => c.classList.remove('selected'));

  if (!selectedCameraId) return;

  const card = document.getElementById(`cam-${selectedCameraId}`);
  if (card) card.classList.add('selected');
}

function selectCamera(id, scrollToForm = true) {
  const select = document.getElementById('cameraSelect');
  if (!select) {
    window.location.href = `/apply?camera=${id}`;
    return;
  }

  selectedCameraId = id;
  select.value = String(id);
  syncSelectedCameraCard();
  updateLensOptionsByCamera();

  const form = document.getElementById('apply');
  if (scrollToForm && form) {
    form.scrollIntoView({ behavior: 'smooth' });
  }
}

function populateLensSelect(lenses, placeholder = '-- 렌즈 선택 --') {
  const select = document.getElementById('lensSelect');
  if (!select) return;

  select.disabled = false;
  select.innerHTML = `<option value="">${placeholder}</option>`;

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

function updateLensOptionsByCamera() {
  const lensSelect = document.getElementById('lensSelect');
  if (!lensSelect) return;

  selectedLensId = null;
  lensSelect.value = '';
  document.querySelectorAll('.lens-card').forEach(card => card.classList.remove('selected'));

  const selectedCamera = cameras.find(camera => Number(camera.id) === Number(selectedCameraId));

  if (!selectedCamera) {
    lensSelect.disabled = true;
    lensSelect.innerHTML = '<option value="">-- 카메라를 먼저 선택하세요 --</option>';
    return;
  }

  if (selectedCamera.included_lens_name) {
    lensSelect.disabled = true;
    lensSelect.innerHTML = `<option value="">기본 렌즈 포함: ${escHtml(selectedCamera.included_lens_name)}</option>`;
    return;
  }

  const cameraType = getCameraType(selectedCamera);
  if (cameraType === 'film') {
    lensSelect.disabled = true;
    lensSelect.innerHTML = '<option value="">-- 필름카메라는 렌즈 선택 불가 --</option>';
    return;
  }

  const compatibleLenses = lenses.filter(lens => isCompatibleLens(selectedCamera, lens));
  populateLensSelect(compatibleLenses);
}

function selectLens(id, scrollToForm = true) {
  const select = document.getElementById('lensSelect');
  if (!select) {
    window.location.href = `/apply?lens=${id}`;
    return;
  }

  const selectedCamera = cameras.find(cam => Number(cam.id) === Number(selectedCameraId));
  const lens = lenses.find(lens => Number(lens.id) === Number(id));

  if (selectedCamera?.included_lens_name) {
    showAlert(
      document.getElementById('applyAlert'),
      `${selectedCamera.included_lens_name} 렌즈가 기본으로 포함된 카메라입니다.`,
      'info'
    );
    return;
  }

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

  select.value = String(id);

  const form = document.getElementById('apply');
  if (scrollToForm && form) {
    form.scrollIntoView({ behavior: 'smooth' });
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
    bag_requested: document.getElementById('bagRequested').value === 'true',
    purpose: document.getElementById('purpose').value.trim(),
  };

  const selectedCamera = cameras.find(cam => Number(cam.id) === Number(data.camera_model_id));
  const selectedLens = lenses.find(lens => Number(lens.id) === Number(data.lens_model_id));
  const selectedCameraType = selectedCamera ? getCameraType(selectedCamera) : null;
  const requiresSeparateLens =
    (selectedCameraType === 'dslr' || selectedCameraType === 'mirrorless') &&
    !selectedCamera?.included_lens_name;

  if (requiresSeparateLens && !selectedLens) {
    const cameraTypeLabel = selectedCameraType === 'dslr' ? 'DSLR' : '미러리스';
    showAlert(alertEl, `${cameraTypeLabel} 카메라는 렌즈를 반드시 선택해야 합니다.`, 'error');
    document.getElementById('lensSelect').focus();
    return;
  }

  if (selectedCamera && selectedLens && selectedCameraType === 'film') {
    showAlert(alertEl, '필름카메라는 렌즈 신청이 불가합니다.', 'error');
    return;
  }

  if (selectedCamera &&
  selectedLens &&
  selectedCameraType === 'mirrorless' &&
  getLensType(selectedLens) !== 'mirrorless') 
  {
  showAlert(alertEl, '미러리스 카메라에 맞는 렌즈가 아닙니다.', 'error');
  return;
  }

  if (selectedCamera &&
  selectedLens &&
  selectedCameraType === 'dslr' &&
  getLensType(selectedLens) !== 'dslr') 
  {
  showAlert(alertEl, 'DSLR 카메라에 맞는 렌즈가 아닙니다.', 'error');
  return;
  }

  if (!data.student_id || !data.student_name || !data.contact || !data.camera_model_id) {
    showAlert(alertEl, '필수 항목(*)을 모두 입력해주세요.', 'error');
    return;
  }

  if (!/^\d{8,12}$/.test(data.student_id)) {
    showAlert(alertEl, '학번은 8~12자리 숫자로 입력해주세요.', 'error');
    return;
  }

  // type="button" 제출이므로 required 속성과 별도로 빈 값을 검사한다.
  if (!data.purpose) {
    showAlert(alertEl, '대여 시간을 입력해주세요.', 'error');
    document.getElementById('purpose').focus();
    return;
  }

  btn.disabled = true;
  document.getElementById('submitBtnLabel').innerHTML = '처리 중... <small class="en-button">Processing</small>';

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
      await Promise.all([loadCameras(), loadLenses()]);
      updateLensOptionsByCamera();
    } else {
      showAlert(alertEl, `✗ ${json.message}`, 'error');
    }
  } catch (err) {
    showAlert(alertEl, '네트워크 오류가 발생했습니다. 다시 시도해주세요.', 'error');
  } finally {
    btn.disabled = false;
    document.getElementById('submitBtnLabel').innerHTML = '신청 완료 <small class="en-button">Submit Application</small>';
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
  document.getElementById('bagRequested').value = 'false';
  updateLensOptionsByCamera();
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
            <span>신청 <small class="en-meta">Application</small> #${app.id}</span>
            <span>신청 시각 <small class="en-meta">Applied at</small>: ${appliedDate.toLocaleString('ko-KR')}</span>
            ${app.admin_note ? `<span style="color:var(--warning)">메모 <small class="en-meta">Note</small>: ${escHtml(app.admin_note)}</span>` : ''}
          </div>
          ${app.status === 'pending'
  ? `<button class="cancel-btn" onclick="cancelRental(${app.id}, '${studentId}')">신청 취소 <small class="en-button">Cancel</small></button>`
  : ''}
        </div>
      `;
    }).join('');
  } catch (err) {
    resultEl.innerHTML = `<div class="alert error">오류가 발생했습니다.</div>`;
  }
}

async function cancelRental(id, studentId) {
  if (!confirm('신청을 취소하시겠습니까? 취소 후 새 장비로 다시 신청할 수 있습니다.')) {
    return;
  }

  try {
    const res = await fetch(`/api/rentals/${id}/cancel`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ student_id: studentId }),
    });

    const json = await res.json();

    if (json.success) {
      alert(json.message);
      checkStatus();
      loadCameras();
      loadLenses();
    } else {
      alert(json.message);
    }
  } catch {
    alert('신청 취소 중 오류가 발생했습니다.');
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
    pending: '심사 중 <small class="en-status">Pending</small>',
    approved: '대여 중 <small class="en-status">On rental</small>',
    rejected: '반려 <small class="en-status">Rejected</small>',
    returned: '반납 완료 <small class="en-status">Returned</small>',
    cancelled: '취소됨 <small class="en-status">Cancelled</small>',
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
