const $ = (selector) => document.querySelector(selector);
const els = {
  login: $('#login-view'), dashboard: $('#dashboard-view'), form: $('#login-form'), loginError: $('#login-error'),
  syncData: $('#sync-data'), refresh: $('#refresh'), logout: $('#logout'),
  modal: $('#confirm-modal'), modalTitle: $('#modal-title'), modalMessage: $('#modal-message'), modalCancel: $('#modal-cancel'), modalConfirm: $('#modal-confirm'),
  restoreModal: $('#restore-modal'), restoreSnapshot: $('#restore-snapshot'), restoreInput: $('#restore-confirm-input'), restoreCancel: $('#restore-cancel'), restoreConfirm: $('#restore-confirm'),
  toast: $('#toast'), progress: $('#progress-panel'), progressBar: $('#progress-bar'), progressPercent: $('#progress-percent'), progressPhase: $('#progress-phase'), progressMessage: $('#progress-message')
};
let csrf = null;
let pendingMode = 'data';
let pendingRestore = null;
let poller = null;
let operationRunning = false;
let restoreAvailable = false;

async function api(path, options = {}) {
  const headers = { ...(options.headers || {}) };
  if (options.body) headers['Content-Type'] = 'application/json';
  if (csrf && options.method && options.method !== 'GET') headers['X-CSRF-Token'] = csrf;
  const response = await fetch(path, { credentials: 'same-origin', ...options, headers });
  const payload = response.status === 204 ? {} : await response.json().catch(() => ({}));
  if (response.status === 401) { showLogin(); throw new Error('登录已过期'); }
  if (!response.ok) throw new Error(payload.error || `请求失败 (${response.status})`);
  return payload;
}
function showLogin() { els.login.classList.remove('hidden'); els.dashboard.classList.add('hidden'); if (poller) clearInterval(poller); }
function showDashboard() { els.login.classList.add('hidden'); els.dashboard.classList.remove('hidden'); refreshAll(); poller = setInterval(refreshAll, 5000); }
function toast(message, error = false) { els.toast.textContent = message; els.toast.classList.toggle('error', error); els.toast.classList.remove('hidden'); setTimeout(() => els.toast.classList.add('hidden'), 4200); }
function formatBytes(value) { if (value == null) return '—'; const units = ['B','KB','MB','GB','TB']; let n = Number(value), i = 0; while (n >= 1024 && i < units.length - 1) { n /= 1024; i++; } return `${n.toFixed(i > 1 ? 1 : 0)} ${units[i]}`; }
function formatTime(value) { if (!value || value === 'n/a') return '—'; const date = new Date(value); return Number.isNaN(date.getTime()) ? value : date.toLocaleString('zh-CN', { hour12: false }); }
function serviceCard(name, label, state) { const active = state?.ActiveState === 'active'; const enabled = state?.UnitFileState === 'enabled'; return `<div class="service"><i class="${active ? 'good' : ''}"></i><div><strong>${label}</strong><span>${name}</span></div><span>${active ? '运行中' : '异常'} · ${enabled ? '自启动' : '未启用'}</span></div>`; }
function renderStatus(data) {
  const sync = data.sync || {};
  const healthy = data.source?.reachable && sync.status !== 'failed' && Object.values(data.services || {}).every((item) => item.ActiveState === 'active');
  $('#global-dot').className = `pulse-dot ${healthy ? 'good' : 'bad'}`;
  $('#global-status').textContent = healthy ? '所有镜像服务运行正常' : '检测到需要关注的状态';
  $('#hero-message').textContent = sync.message || '安全通道已就绪，可随时创建一致性恢复点。';
  $('#channel-health').textContent = data.source?.reachable ? '通道在线' : '通道中断';
  $('#channel-detail').textContent = data.source?.reachable ? '云端只读导出可用' : (data.source?.error || '无法连接云端');
  $('#timer-badge').textContent = data.timer?.ActiveState === 'active' ? '已启用' : '未启用';
  $('#timer-badge').className = `badge ${data.timer?.ActiveState === 'active' ? 'good' : ''}`;
  $('#next-run').textContent = formatTime(data.timer?.NextElapseUSecRealtime);
  $('#last-sync').textContent = sync.status === 'running' ? '同步进行中' : sync.status === 'success' ? formatTime(sync.completed_at) : sync.status === 'failed' ? '上次失败' : '尚无记录';
  $('#last-sync-detail').textContent = sync.operation === 'restore-check' ? `预恢复验证 · ${sync.backup_name || '恢复点'}` : sync.operation === 'restore' ? `云端恢复 · ${sync.backup_name || '恢复点'}` : sync.snapshot_id ? `数据快照 · ${sync.snapshot_id}` : '等待首次自动任务';
  const tables = sync.database?.tables || {};
  $('#user-count').textContent = tables.users == null ? '—' : `${tables.users} 位`;
  $('#profile-count').textContent = `玩家资料 ${sync.player_files ?? '—'} 份`;
  $('#disk-free').textContent = formatBytes(data.disk?.free);
  $('#disk-detail').textContent = `总容量 ${formatBytes(data.disk?.total)}`;
  $('#services').innerHTML = [
    serviceCard('ee2x-user-admin.service', '用户数据服务', data.services?.user_admin),
    serviceCard('ee2x-rank.service', '荣耀天梯页面', data.services?.rank),
    serviceCard('ee2x-mirror-admin.service', '镜像控制中心', data.services?.admin)
  ].join('');
  const running = sync.status === 'running';
  operationRunning = running;
  restoreAvailable = Boolean(data.restore_available);
  els.progress.classList.toggle('hidden', !running);
  if (running) { const progress = Number(sync.progress || 0); $('#progress-title').textContent = sync.operation === 'restore' ? '正在恢复云服务器' : sync.operation === 'restore-check' ? '正在验证云端恢复流程' : '同步任务执行中'; els.progressBar.style.width = `${progress}%`; els.progressPercent.textContent = `${progress}%`; els.progressPhase.textContent = sync.phase || '运行中'; els.progressMessage.textContent = sync.message || ''; }
  els.syncData.disabled = running;
  renderBackups(data.backups || []);
}
function renderBackups(backups) {
  $('#backup-count').textContent = `${backups.length} 份`;
  $('#backup-table').innerHTML = backups.length ? backups.map((item) => { const failed = item.status === 'failed'; const statusClass = item.ok ? 'status-ok' : failed ? 'status-failed' : 'status-pending'; const statusText = item.ok ? '✓ 已校验' : failed ? '× 部署失败' : '◌ 同步中'; const action = item.restorable && restoreAvailable ? `<button class="restore-button" data-restore="${item.name}" ${operationRunning ? 'disabled' : ''}>恢复到云端</button>` : '—'; return `<tr><td><code>${item.snapshot_id || item.name}</code></td><td><span class="type-pill">数据快照</span></td><td>${formatTime(item.completed_at || item.created_at)}</td><td>${item.users ?? '—'} / ${item.player_files ?? '—'}</td><td>${formatBytes(item.size)}</td><td class="${statusClass}">${statusText}</td><td>${action}</td></tr>`; }).join('') : '<tr><td colspan="7" class="empty">暂无自动备份</td></tr>';
}
function renderLogs(logs) {
  $('#logs').innerHTML = logs.length ? [...logs].reverse().map((item) => `<div class="event ${item.level || ''}"><span class="event-dot"></span><div><strong>${item.message || '同步事件'}</strong><p>${item.snapshot_id || item.backup_name || item.mode || '镜像中心'}</p></div><time>${formatTime(item.time)}</time></div>`).join('') : '<p class="empty">暂无同步事件</p>';
}
async function refreshAll() { try { const [status, logs] = await Promise.all([api('/api/status'), api('/api/logs')]); renderStatus(status); renderLogs(logs.logs || []); } catch (error) { toast(error.message, true); } }
function askSync(mode) { pendingMode = mode; const full = mode === 'full'; els.modalTitle.textContent = full ? '创建完整镜像' : '立即同步用户数据'; els.modalMessage.textContent = full ? '将传输应用、页面、运行依赖和用户数据，耗时较长。云端服务不会停机。' : '将创建在线一致性快照，校验后原子替换本地数据；异常会自动回滚。'; els.modal.classList.remove('hidden'); }
async function startSync() { els.modal.classList.add('hidden'); try { await api('/api/sync', { method: 'POST', body: JSON.stringify({ mode: pendingMode }) }); toast(pendingMode === 'full' ? '完整镜像任务已启动' : '数据同步任务已启动'); setTimeout(refreshAll, 700); } catch (error) { toast(error.message, true); } }
function askRestore(backupName) { pendingRestore = backupName; els.restoreSnapshot.textContent = backupName; els.restoreInput.value = ''; els.restoreConfirm.disabled = true; els.restoreModal.classList.remove('hidden'); }
async function startRestore() { if (!pendingRestore || els.restoreInput.value !== '恢复到云服务器') return; els.restoreModal.classList.add('hidden'); try { await api('/api/restore', { method: 'POST', body: JSON.stringify({ backup: pendingRestore, confirmation: els.restoreInput.value }) }); toast('云端恢复任务已启动；已启用紧急备份与自动回滚'); setTimeout(refreshAll, 700); } catch (error) { toast(error.message, true); } }
els.form.addEventListener('submit', async (event) => { event.preventDefault(); els.loginError.textContent = ''; try { const result = await api('/api/login', { method: 'POST', body: JSON.stringify({ username: $('#username').value, password: $('#password').value }) }); csrf = result.csrf; $('#password').value = ''; showDashboard(); } catch (error) { els.loginError.textContent = error.message; } });
els.syncData.addEventListener('click', () => askSync('data')); els.modalCancel.addEventListener('click', () => els.modal.classList.add('hidden')); els.modalConfirm.addEventListener('click', startSync); els.refresh.addEventListener('click', refreshAll);
$('#backup-table').addEventListener('click', (event) => { const button = event.target.closest('[data-restore]'); if (button && !button.disabled) askRestore(button.dataset.restore); });
els.restoreInput.addEventListener('input', () => { els.restoreConfirm.disabled = els.restoreInput.value !== '恢复到云服务器'; }); els.restoreCancel.addEventListener('click', () => els.restoreModal.classList.add('hidden')); els.restoreConfirm.addEventListener('click', startRestore);
els.logout.addEventListener('click', async () => { try { await api('/api/logout', { method: 'POST', body: '{}' }); } catch (_) {} csrf = null; showLogin(); });
setInterval(() => { $('#clock').textContent = new Date().toLocaleString('zh-CN', { hour12: false }); }, 1000);
(async () => { try { const session = await api('/api/session'); if (session.authenticated) { csrf = session.csrf; showDashboard(); } else showLogin(); } catch (_) { showLogin(); } })();
