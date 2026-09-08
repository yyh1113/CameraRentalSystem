/**
 * public/js/admin.js
 * 관리자 페이지 클라이언트 스크립트
 */

let currentPage = 1;
let pendingStatusChange = null; // { id, newStatus }
let managedCameras = [];

// ── 초기화 ─────────────────────────────────────────────────────────────────────

document.addEventListener('DOMContentLoaded', async () => {
  const res = await fetch('/api/auth/admin/me');
  const json = await res.json();

  if (json.isAdmin) {
    showDashboard();
  } else {
    document.getElementById('loginOverlay').style.display = 'flex';
  }

  // 실시간 시계
  setInterval(() => {
    const el = document.getElementById('liveTime');
    if (el) el.textContent = new Date().toLocaleString('ko-KR') + ' | ' + Date.now() + 'ms';
  }, 100);
});

// ── 인증 ────────────────────────────────────────────────────────────────────────

async function adminLogin() {
  const pw = document.getElementById('adminPassword').value;
  const alertEl = document.getElementById('loginAlert');

  try {
    const res = await fetch('/api/auth/admin/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: pw }),
    });
    const json = await res.json();

    if (json.success) {
      document.getElementById('loginOverlay').style.display = 'none';
      showDashboard();
    } else {
      showAlert(alertEl, json.message, 'error');
    }
  } catch {
    showAlert(alertEl, '서버 연결 오류', 'error');
  }
}

async function adminLogout() {
  await fetch('/api/auth/admin/logout', { method: 'POST' });
  location.reload();
}

function showDashboard() {
  document.getElementById('adminDashboard').style.display = 'flex';
  loadDashboard();
  loadCamerasForFilter();
}

// ── 탭 전환 ─────────────────────────────────────────────────────────────────────

function showTab(tabName) {
  document.querySelectorAll('.tab-content').forEach(t => t.classList.remove('active'));
  document.querySelectorAll('.nav-btn').forEach(b => b.classList.remove('active'));

  document.getElementById(`tab-${tabName}`).classList.add('active');
  document.querySelector(`[data-tab="${tabName}"]`).classList.add('active');

  if (tabName === 'rentals') { currentPage = 1; loadRentals(); }
  if (tabName === 'cameras') { loadCameraManage(); }
}

// ── 대시보드 ─────────────────────────────────────────────────────────────────────

async function loadDashboard() {
  try {
    const res = await fetch('/api/rentals/stats');
    const json = await res.json();
    if (!json.success) return;

    const { summary, cameras } = json.data;
    document.getElementById('statPending').textContent = summary.pending_count;
    document.getElementById('statApproved').textContent = summary.approved_count;
    document.getElementById('statReturned').textContent = summary.returned_count;
    document.getElementById('statRejected').textContent = summary.rejected_count;

    renderCameraStatus(cameras);
  } catch (err) {
    console.error('대시보드 로드 오류:', err);
  }
}

function renderCameraStatus(cameras) {
  const grid = document.getElementById('cameraStatusGrid');
  grid.innerHTML = cameras.map(cam => {
    const pct = cam.total_stock > 0
      ? Math.round((cam.available_stock / cam.total_stock) * 100)
      : 0;
    const barClass = pct === 0 ? 'empty' : pct <= 30 ? 'low' : '';

    return `
      <div class="cam-status-card">
        <div class="cam-status-name">${escHtml(cam.name)}</div>
        <div class="stock-bar">
          <div class="stock-bar-fill ${barClass}" style="width:${pct}%"></div>
        </div>
        <div class="stock-numbers">
          가용 <strong>${cam.available_stock}</strong> / 총 ${cam.total_stock}
          ${cam.pending_requests > 0
            ? `<span style="color:var(--warning);margin-left:6px">심사 중 ${cam.pending_requests}건</span>`
            : ''}
        </div>
      </div>
    `;
  }).join('');
}

// ── 신청 목록 ─────────────────────────────────────────────────────────────────────

async function loadRentals() {
  const tableWrap = document.getElementById('rentalsTableWrap');
  tableWrap.innerHTML = '<div class="loading-mini">데이터 로딩 중...</div>';

  const status = document.getElementById('filterStatus').value;
  const cameraId = document.getElementById('filterCamera').value;
  const sort = document.getElementById('filterSort').value;

  const params = new URLSearchParams({ sort, page: currentPage, limit: 20 });
  if (status) params.append('status', status);
  if (cameraId) params.append('camera_id', cameraId);

  try {
    const res = await fetch(`/api/rentals?${params}`);
    const json = await res.json();
    if (!json.success) throw new Error(json.message);

    renderRentalsTable(json.data);
    renderPagination(json.pagination);
  } catch (err) {
    tableWrap.innerHTML = `<div class="loading-mini" style="color:var(--error)">오류: ${err.message}</div>`;
  }
}

async function exportRentals() {
  const btn = document.getElementById('exportExcelBtn');
  const originalText = btn.textContent;
  btn.disabled = true;
  btn.textContent = '파일 생성 중...';

  try {
    const res = await fetch('/api/rentals/export');

    if (!res.ok) {
      const json = await res.json().catch(() => ({}));
      throw new Error(json.message || '엑셀 파일을 만들 수 없습니다.');
    }

    const blob = await res.blob();
    const disposition = res.headers.get('Content-Disposition') || '';
    const utf8Name = disposition.match(/filename\*=UTF-8''([^;]+)/i);
    const fallbackName = `카메라_대여현황_${new Date().toISOString().slice(0, 10)}.xlsx`;
    const filename = utf8Name ? decodeURIComponent(utf8Name[1]) : fallbackName;
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');

    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  } catch (err) {
    alert(`오류: ${err.message}`);
  } finally {
    btn.disabled = false;
    btn.textContent = originalText;
  }
}

function renderRentalsTable(rentals) {
  const wrap = document.getElementById('rentalsTableWrap');

  if (rentals.length === 0) {
    wrap.innerHTML = '<div class="empty-state">해당 조건의 신청이 없습니다.</div>';
    return;
  }

  const rows = rentals.map(r => {
    const appliedAt = new Date(parseInt(r.applied_at_ms));
    const actions = buildActionBtns(r);

    return `
      <tr>
        <td><span style="font-family:var(--font-mono);font-size:.75rem">#${r.id}</span></td>
        <td>
          <div style="font-weight:500">${escHtml(r.student_name)}</div>
          <div style="font-family:var(--font-mono);font-size:.65rem;color:var(--text-muted)">${escHtml(r.student_id)}</div>
        </td>
        <td style="font-size:.8rem">${escHtml(r.contact)}</td>
      <td>
        <div style="font-weight:500">${escHtml(r.camera_name)}</div>
        <div style="font-size:.75rem;color:var(--text-muted)">
        렌즈: ${r.lens_name
          ? escHtml(r.lens_name)
          : r.included_lens_name
            ? `기본 포함: ${escHtml(r.included_lens_name)}`
            : '선택 안 함'}
        </div>
        <div style="font-size:.75rem;color:var(--text-muted)">
        재고 ${r.camera_available_stock ?? r.available_stock}/${r.camera_total_stock ?? r.total_stock}
        </div>
      </td>
        <td style="font-size:.8rem">${r.rental_start}<br><span style="color:var(--text-muted)">→ ${r.rental_end}</span></td>
        <td>
          <span class="status-badge status-${r.status}">${statusLabel(r.status)}</span>
        </td>
        <td>
          <div style="font-family:var(--font-mono);font-size:.7rem">${appliedAt.toLocaleString('ko-KR')}</div>
          <div class="timestamp-ms">${r.applied_at_ms} ms</div>
        </td>
        <td>
          <div class="action-btns">${actions}</div>
          ${r.admin_note ? `<div style="font-size:.65rem;color:var(--text-muted);margin-top:4px">${escHtml(r.admin_note)}</div>` : ''}
        </td>
      </tr>
    `;
  }).join('');

  wrap.innerHTML = `
    <table class="data-table">
      <thead>
        <tr>
          <th>#</th>
          <th>신청자</th>
          <th>연락처</th>
          <th>카메라</th>
          <th>대여 기간</th>
          <th>상태</th>
          <th class="sorted">신청 시각 (ms순 ↕)</th>
          <th>처리</th>
        </tr>
      </thead>
      <tbody>${rows}</tbody>
    </table>
  `;
}

function buildActionBtns(r) {
  const btns = [];
  if (r.status === 'pending') {
    btns.push(`<button class="action-btn approve" onclick="openStatusModal(${r.id}, 'approved', '${escHtml(r.student_name)}', '${escHtml(r.camera_name)}')">승인</button>`);
    btns.push(`<button class="action-btn reject" onclick="openStatusModal(${r.id}, 'rejected', '${escHtml(r.student_name)}', '${escHtml(r.camera_name)}')">반려</button>`);
  } else if (r.status === 'approved') {
    btns.push(`<button class="action-btn return" onclick="openStatusModal(${r.id}, 'returned', '${escHtml(r.student_name)}', '${escHtml(r.camera_name)}')">반납 확인</button>`);
    btns.push(`<button class="action-btn reject" onclick="openStatusModal(${r.id}, 'rejected', '${escHtml(r.student_name)}', '${escHtml(r.camera_name)}')">반려</button>`);
  }
  return btns.join('');
}

function renderPagination(pg) {
  const wrap = document.getElementById('paginationWrap');
  if (pg.totalPages <= 1) { wrap.innerHTML = ''; return; }

  const btns = [];
  btns.push(`<button class="page-btn" onclick="goPage(${pg.page - 1})" ${pg.page === 1 ? 'disabled' : ''}>‹</button>`);

  for (let i = 1; i <= pg.totalPages; i++) {
    if (i === 1 || i === pg.totalPages || Math.abs(i - pg.page) <= 2) {
      btns.push(`<button class="page-btn ${i === pg.page ? 'active' : ''}" onclick="goPage(${i})">${i}</button>`);
    } else if (Math.abs(i - pg.page) === 3) {
      btns.push(`<span style="color:var(--text-muted);padding:0 4px">…</span>`);
    }
  }

  btns.push(`<button class="page-btn" onclick="goPage(${pg.page + 1})" ${pg.page === pg.totalPages ? 'disabled' : ''}>›</button>`);
  btns.push(`<span style="font-family:var(--font-mono);font-size:.65rem;color:var(--text-muted);margin-left:8px">총 ${pg.total}건</span>`);

  wrap.innerHTML = btns.join('');
}

function goPage(page) {
  currentPage = page;
  loadRentals();
}

// ── 상태 변경 모달 ─────────────────────────────────────────────────────────────────

function openStatusModal(id, newStatus, studentName, cameraName) {
  pendingStatusChange = { id, newStatus };

  const statusLbls = { approved: '승인 (대여 중)', rejected: '반려', returned: '반납 완료' };
  document.getElementById('modalTitle').textContent = `상태 변경: ${statusLbls[newStatus]}`;
  document.getElementById('modalInfo').innerHTML = `
    신청 #${id}<br>
    신청자: ${escHtml(studentName)}<br>
    카메라: ${escHtml(cameraName)}<br>
    변경 상태: <strong style="color:var(--accent)">${statusLbls[newStatus]}</strong>
  `;
  document.getElementById('modalNote').value = '';
  document.getElementById('statusModal').style.display = 'flex';
}

function closeModal() {
  document.getElementById('statusModal').style.display = 'none';
  pendingStatusChange = null;
}

async function confirmStatusChange() {
  if (!pendingStatusChange) return;

  const { id, newStatus } = pendingStatusChange;
  const adminNote = document.getElementById('modalNote').value.trim();
  const btn = document.getElementById('modalConfirmBtn');
  btn.disabled = true;
  btn.textContent = '처리 중...';

  try {
    const res = await fetch(`/api/rentals/${id}/status`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: newStatus, admin_note: adminNote }),
    });
    const json = await res.json();

    if (json.success) {
      closeModal();
      loadRentals();
      loadDashboard();
    } else {
      alert(`오류: ${json.message}`);
    }
  } catch {
    alert('네트워크 오류가 발생했습니다.');
  } finally {
    btn.disabled = false;
    btn.textContent = '확인';
  }
}

// ── 장비 관리 ──────────────────────────────────────────────────────────────────

async function loadCamerasForFilter() {
  try {
    const res = await fetch('/api/cameras');
    const json = await res.json();
    if (!json.success) return;

    const select = document.getElementById('filterCamera');
    json.data.forEach(cam => {
      const opt = document.createElement('option');
      opt.value = cam.id;
      opt.textContent = cam.name;
      select.appendChild(opt);
    });
  } catch {}
}

async function loadCameraManage() {
  const grid = document.getElementById('cameraManageGrid');
  grid.innerHTML = '<div class="loading-mini">로딩 중...</div>';

  try {
    const res = await fetch('/api/cameras');
    const json = await res.json();
    if (!json.success) throw new Error(json.message);

    managedCameras = json.data;

    grid.innerHTML = managedCameras.map(cam => `
      <div class="camera-manage-card">
        <div class="cam-info">
          <div class="cam-name">${escHtml(cam.name)}</div>
          <div class="cam-desc">${escHtml(cam.description || '—')}</div>
          ${cam.included_lens_name
            ? `<div class="cam-desc">기본 포함 렌즈: ${escHtml(cam.included_lens_name)}</div>`
            : ''}
        </div>
        <div class="cam-stock-info">
          가용 <strong>${cam.available_stock}</strong> / 총 ${cam.total_stock}
          <div style="color:var(--text-muted);font-size:.65rem;margin-top:2px">
            가용 제외: ${parseInt(cam.total_stock) - parseInt(cam.available_stock)}대
          </div>
        </div>
      </div>
    `).join('');
  } catch (err) {
    grid.innerHTML = `<div class="loading-mini" style="color:var(--error)">오류: ${err.message}</div>`;
  }
}

function openAddCamera() {
  document.getElementById('cameraModal').style.display = 'flex';
}

function closeCameraModal() {
  document.getElementById('cameraModal').style.display = 'none';
}

async function addCamera() {
  const name = document.getElementById('newCameraName').value.trim();
  const description = document.getElementById('newCameraDesc').value.trim();
  const total_stock = document.getElementById('newCameraStock').value;

  if (!name || !total_stock) {
    alert('모델명과 재고 수량을 입력해주세요.');
    return;
  }

  try {
    const res = await fetch('/api/cameras', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, description, total_stock }),
    });
    const json = await res.json();

    if (json.success) {
      closeCameraModal();
      loadCameraManage();
      loadDashboard();
    } else {
      alert(`오류: ${json.message}`);
    }
  } catch {
    alert('서버 오류가 발생했습니다.');
  }
}

function openStockAdjustModal() {
  const modal = document.getElementById('stockAdjustModal');
  const select = document.getElementById('stockCameraSelect');
  const alertEl = document.getElementById('stockAdjustAlert');

  if (managedCameras.length === 0) {
    alert('조정할 카메라가 없습니다.');
    return;
  }

  select.innerHTML = managedCameras.map(camera => `
    <option value="${camera.id}">${escHtml(camera.name)} (${camera.available_stock}/${camera.total_stock})</option>
  `).join('');

  document.getElementById('stockAdjustAction').value = 'checkout';
  document.getElementById('stockAdjustQuantity').value = '1';
  alertEl.style.display = 'none';
  updateStockAdjustInfo();
  modal.style.display = 'flex';
}

function closeStockAdjustModal() {
  document.getElementById('stockAdjustModal').style.display = 'none';
}

function updateStockAdjustInfo() {
  const cameraId = Number(document.getElementById('stockCameraSelect').value);
  const action = document.getElementById('stockAdjustAction').value;
  const quantity = Number(document.getElementById('stockAdjustQuantity').value) || 0;
  const camera = managedCameras.find(item => Number(item.id) === cameraId);
  const info = document.getElementById('stockAdjustInfo');

  if (!camera) {
    info.textContent = '카메라를 선택해주세요.';
    return;
  }

  const current = Number(camera.available_stock);
  const next = action === 'checkout' ? current - quantity : current + quantity;
  info.innerHTML = `현재 가용 <strong>${current}</strong> / 총 ${camera.total_stock}<br>처리 후 예상 가용 <strong>${next}</strong>`;
  info.classList.toggle('stock-warning', next < 0 || next > Number(camera.total_stock));
}

async function adjustCameraStock() {
  const cameraId = Number(document.getElementById('stockCameraSelect').value);
  const action = document.getElementById('stockAdjustAction').value;
  const quantity = Number(document.getElementById('stockAdjustQuantity').value);
  const alertEl = document.getElementById('stockAdjustAlert');
  const btn = document.getElementById('stockAdjustConfirmBtn');

  if (!Number.isInteger(cameraId) || !Number.isInteger(quantity) || quantity <= 0) {
    showAlert(alertEl, '카메라와 1개 이상의 수량을 입력해주세요.', 'error');
    return;
  }

  btn.disabled = true;
  btn.textContent = '처리 중...';

  try {
    const res = await fetch(`/api/cameras/${cameraId}/availability`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, quantity }),
    });
    const json = await res.json();

    if (!json.success) {
      showAlert(alertEl, json.message, 'error');
      return;
    }

    closeStockAdjustModal();
    await loadCameraManage();
    await loadDashboard();
    alert(json.message);
  } catch {
    showAlert(alertEl, '서버 연결 오류가 발생했습니다.', 'error');
  } finally {
    btn.disabled = false;
    btn.textContent = '적용';
  }
}

// ── 유틸 ────────────────────────────────────────────────────────────────────────

function showAlert(el, message, type) {
  el.className = `alert ${type}`;
  el.textContent = message;
  el.style.display = 'block';
}

function statusLabel(status) {
  const map = { pending: '심사 중', approved: '대여 중', rejected: '반려', returned: '반납 완료' };
  return map[status] || status;
}

function escHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// ESC로 모달 닫기
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    closeModal();
    closeCameraModal();
    closeStockAdjustModal();
  }
});
