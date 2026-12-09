(() => {
  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
  const fmt = (value) => Number.isFinite(value) ? Math.round(value).toLocaleString('zh-CN') : '—';
  const clock = (seconds) => Number.isFinite(seconds) ? `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(Math.floor(seconds % 60)).padStart(2, '0')}` : '--:--';
  const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const titles = { live: '总览直播', feed: '战况播报', data: '对抗数据', roster: '编制与科技', final: '赛后结算', console: '直播中控' };
  const packets = [], events = [];
  let matchId = null, playTime = null, live = true, delayMs = 60000, bounds = null;
  let lastNow = performance.now(), lastUi = 0, streamStatus = '正在连接', closed = false, feedFilter = 'all';
  const map = $('.map-panel');
  $$('.unit,.unit-label,.sector,.frontline,.control-layer', map).forEach((el) => el.remove());
  const canvas = document.createElement('canvas');
  canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none';
  canvas.setAttribute('aria-label', '真实对局单位沙盘');
  map.append(canvas);
  const ctx = canvas.getContext('2d');
  $('.map-caption strong').textContent = '真实对局 · 战况沙盘';
  map.setAttribute('aria-label', '真实对局单位沙盘');
  $('.map-legend').innerHTML = '<span><i class="legend-dot red"></i>队伍一</span><span><i class="legend-dot blue"></i>其他队伍</span>';
  $('.match-chip .overline').textContent = '当前真实对局';
  $('.match-chip strong').textContent = '等待已公开遥测';
  $('.match-chip span:last-child').textContent = '服务端延迟公开';
  $('.sidebar-foot').innerHTML = '<span class="overline">数据边界</span>仅显示服务端已公开且经过验证的真实遥测。尚未校准的字段显示为“暂无可靠数据”。';
  $('.crumb span').textContent = '真实对局 · 只读遥测';
  $('.top-metrics').innerHTML = '<span id="stream-status">正在连接公开流</span><span id="delay-status">延迟 60s</span><span id="public-sequence">序列 --</span>';
  $$('.team-panel').forEach((panel) => panel.innerHTML = '<div class="panel-title"><h2>等待队伍数据</h2><small>仅已公开数据</small></div><p style="padding:16px;color:var(--muted)">等待延迟流</p>');
  $('.event-list').innerHTML = '<article class="event"><b>等待已验证战况</b><p>只根据公开的累计数值变化生成播报。</p></article>';
  $('.feed').innerHTML = '<div class="feed-item">等待已公开战况</div>';
  $('#feed-view .content-head p').textContent = '已公开的累计值变化按游戏时间排序，筛选不改变播放水位。';
  $('#feed-view .filter-set').innerHTML = '<button class="filter active" data-filter="all">全部</button><button class="filter" data-filter="loss">单位损失</button><button class="filter" data-filter="territory">领土申领</button>';
  $('#data-view .filter-set').remove();
  $('#roster-view .filter-set').remove();
  $('#data-view .content-head p').textContent = '仅绘制公开遥测支持的得分与累计资源；人口、科技和击毁方尚未校准。';
  $('#roster-view .content-head p').textContent = '展示玩家槽位、文明编号、得分及已验证累计统计；生产与科技任务暂无可靠数据。';
  $('#data-view .chart-grid').innerHTML = '<article class="panel chart"><h3>队伍得分</h3><small>公开样本</small><div class="chart-area"><svg id="score-chart" class="line-svg" viewBox="0 0 300 150" preserveAspectRatio="none"></svg></div><div class="chart-meta"><span id="chart-start">--:--</span><span id="chart-end">--:--</span></div></article><article class="panel chart"><h3>累计资源采集</h3><small>按玩家统计求和</small><div class="compare-bars" id="resource-bars"></div></article><article class="panel chart"><h3>累计消耗与损失</h3><small>仅展示权威累计值</small><div class="compare-bars" id="loss-bars"></div></article><article class="panel chart"><h3>数据覆盖</h3><small>字段边界</small><p class="coverage-line">得分、资源、单位损失、领土申领：已接入</p><p class="coverage-line">人口、科技、生产、击毁方：暂无可靠数据</p></article>';
  $('#roster-view .roster').innerHTML = '<article class="panel roster-card">等待选手数据</article>';
  $('.final-card').innerHTML = '<div><span class="winner">POSTGAME</span><h2>等待终局</h2><p>本页只接受已公开终局遥测；当前协议未提供已验证胜方，不推断胜负。</p></div>';
  $('#console-view .content-head .overline').textContent = 'PUBLIC STREAM STATUS';
  $('#console-view .content-head p').textContent = '只读公开状态；采集候选、未公开队列和管理控制不向观众提供。';
  $('.console-grid').innerHTML = '<article class="panel console-main"><h3>公开流状态</h3><div class="status-row" id="public-status"></div></article><aside class="panel console-side"><h3>数据边界</h3><div class="audit"><p>仅使用服务端已公开事件和检查点。</p><p>不能由此页修改延迟、暂停发布或结束对局。</p></div></aside>';
  $('#timeline-status').textContent = '等待已公开数据';
  $('.timeline-scale').innerHTML = '<span>--:--</span><span>--:--</span>';
  $$('.nav button').forEach((button) => button.addEventListener('click', () => {
    $$('.nav button').forEach((item) => item.classList.toggle('active', item === button));
    $$('.workspace .view').forEach((item) => item.classList.toggle('active', item.id === `${button.dataset.view}-view`));
    $('#page-title').textContent = titles[button.dataset.view];
  }));
  $$('#feed-view [data-filter]').forEach((button) => button.addEventListener('click', () => {
    feedFilter = button.dataset.filter;
    $$('#feed-view [data-filter]').forEach((item) => item.classList.toggle('active', item === button));
    renderFeed();
  }));
  const scrubber = $('#timeline-scrubber');
  scrubber.addEventListener('input', () => { live = false; playTime = Number(scrubber.value); renderUi(); });
  $('#timeline-live-button').addEventListener('click', () => {
    live = true;
    playTime = packets.length ? Math.max(packets[0].gameSeconds, packets.at(-1).gameSeconds - 2.5) : null;
    renderUi();
  });

  function addPacket(packet) {
    if (!packet || !Number.isSafeInteger(packet.sequence) || !Number.isFinite(packet.gameSeconds)) return;
    if (matchId && packet.matchId !== matchId) { packets.length = 0; events.length = 0; playTime = null; bounds = null; closed = false; }
    matchId = packet.matchId;
    if (packets.length && packet.sequence <= packets.at(-1).sequence) return;
    const prior = packets.at(-1);
    const known = new Map(prior?.known || []);
    for (const unit of packet.units || []) {
      const old = known.get(unit.id);
      known.set(unit.id, { ...unit, seen: unit.confirmed ? 2 : Math.min(2, (old?.seen || 0) + 1) });
    }
    packet.known = known;
    packets.push(packet);
    if (packets.length > 150) {
      packets.shift();
      if (playTime !== null && playTime < packets[0].gameSeconds) playTime = packets[0].gameSeconds;
    }
    if (prior) {
      const before = new Map(prior.players.map((p) => [p.slot, p]));
      for (const player of packet.players) {
        const old = before.get(player.slot);
        if (!old || player.isObserver) continue;
        const loss = player.deadUnits - old.deadUnits;
        const territory = player.territoriesClaimed - old.territoriesClaimed;
        if (loss > 0) events.push({ type: 'loss', seconds: packet.gameSeconds, text: `${player.name} 单位损失 +${loss}` });
        if (territory > 0) events.push({ type: 'territory', seconds: packet.gameSeconds, text: `${player.name} 申领领土 +${territory}` });
      }
    }
    while (events.length > 120) events.shift();
    if (!bounds) {
      const units = [...known.values()].filter((u) => u.seen >= 2);
      if (units.length >= 2) {
        const xs = units.map((u) => u.x), ys = units.map((u) => u.y);
        const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
        const pad = Math.max(8, Math.max(maxX - minX, maxY - minY) * .08);
        bounds = { minX: minX - pad, maxX: maxX + pad, minY: minY - pad, maxY: maxY + pad };
      }
    }
    renderUi();
  }
  function sample() {
    if (!packets.length) return null;
    if (playTime === null) playTime = packets[0].gameSeconds;
    let a = packets[0], b = a;
    for (let i = 1; i < packets.length; i++) {
      if (packets[i].gameSeconds >= playTime) { b = packets[i]; break; }
      a = packets[i]; b = a;
    }
    const t = a === b ? 0 : Math.max(0, Math.min(1, (playTime - a.gameSeconds) / Math.max(.001, b.gameSeconds - a.gameSeconds)));
    return { a, b, t };
  }
  function teamRows(packet) {
    const roster = packet.players.filter((p) => !p.isObserver);
    const firstTeam = [...new Set(roster.map((p) => p.team))].sort((a, b) => a - b)[0];
    return [roster.filter((p) => p.team === firstTeam), roster.filter((p) => p.team !== firstTeam)];
  }
  function metric(rows, key) { return rows.reduce((sum, p) => sum + (Number(p[key]) || 0), 0); }
  function renderTeam(panel, players, side) {
    const color = side ? 'blue-text' : 'red-text';
    const team = players[0]?.team;
    const heading = team === undefined ? '暂无队伍' : `队伍 ${team}`;
    panel.innerHTML = `<div class="panel-title"><h2 class="${color}">${heading}</h2><small>${players.length} 位选手</small></div><div class="team-head"><div class="team-name"><span>${heading}</span><b class="${color}">${players.length}</b></div><p>得分 ${fmt(metric(players, 'score'))} · 领土申领 ${fmt(metric(players, 'territoriesClaimed'))}</p></div>${players.map((p) => `<div class="player"><div class="avatar ${color}">${esc(p.name.slice(0, 1))}</div><div><strong>${esc(p.name)}</strong><span>文明编号 ${p.civilizationRaw ?? '—'} · 槽位 ${p.slot}${p.defeated ? ' · 战败' : ''}</span></div><b class="age">P ${fmt(p.score)}</b></div>`).join('')}<div class="team-total"><div><b>${fmt(metric(players, 'collected'))}</b><small>累计采集</small></div><div><b>${fmt(metric(players, 'spent'))}</b><small>累计消耗</small></div><div><b>${fmt(metric(players, 'deadUnits'))}</b><small>单位损失</small></div><div><b>${fmt(metric(players, 'territoriesClaimed'))}</b><small>领土申领</small></div></div>`;
  }
  function renderFeed() {
    const visible = events.filter((e) => e.seconds <= (playTime ?? Infinity) && (feedFilter === 'all' || e.type === feedFilter)).slice(-30).reverse();
    $('.feed').innerHTML = visible.length ? visible.map((e) => `<time class="feed-time">${clock(e.seconds)}</time><article class="feed-item"><i class="feed-mark ${e.type === 'loss' ? 'red' : 'gold'}"></i><div><b>${esc(e.text)}</b><p>由相邻已公开累计值的差分生成。</p></div><span class="tag ${e.type === 'loss' ? 'red' : 'gold'}">${e.type === 'loss' ? '损失' : '领土'}</span></article>`).join('') : '<div class="feed-item">当前播放时间内暂无已验证变化</div>';
    $('.event-list').innerHTML = visible.length ? visible.slice(0, 4).map((e) => `<article class="event"><time>${clock(e.seconds)}</time><b>${esc(e.text)}</b><p>已公开累计值变化</p></article>`).join('') : '<article class="event"><b>暂无已验证变化</b><p>单位坐标与得分更新不被推断为战斗事件。</p></article>';
  }
  function bar(label, left, right) {
    const total = left + right;
    const percent = total > 0 ? Math.round(left / total * 100) : 50;
    return `<div class="bar-row"><span>${label}</span><div class="bar-track"><i class="bar-red" style="width:${percent}%"></i><i class="bar-blue" style="width:${100 - percent}%"></i></div><b>${fmt(left)} / ${fmt(right)}</b></div>`;
  }
  function renderChart() {
    const history = packets.filter((p) => p.gameSeconds <= playTime).slice(-60);
    if (!history.length) return;
    const max = Math.max(1, ...history.flatMap((p) => teamRows(p).map((rows) => metric(rows, 'score'))));
    const x = (i) => history.length === 1 ? 0 : i / (history.length - 1) * 300;
    const line = (side, color) => `<polyline fill="none" stroke="${color}" stroke-width="3" points="${history.map((p, i) => `${x(i).toFixed(1)},${(145 - metric(teamRows(p)[side], 'score') / max * 135).toFixed(1)}`).join(' ')}"/>`;
    const dot = (side, color) => `<circle cx="${x(history.length - 1).toFixed(1)}" cy="${(145 - metric(teamRows(history.at(-1))[side], 'score') / max * 135).toFixed(1)}" r="3.5" fill="${color}"/>`;
    $('#score-chart').innerHTML = line(0, '#e1615c') + line(1, '#56a8d3') + dot(0, '#e1615c') + dot(1, '#56a8d3');
    $('#chart-start').textContent = clock(history[0].gameSeconds);
    $('#chart-end').textContent = clock(history.at(-1).gameSeconds);
  }
  function renderUi() {
    const s = sample();
    if (!s) return;
    const { a, b, t } = s;
    const nextBySlot = new Map(b.players.map((p) => [p.slot, p]));
    const base = { ...a, phase: t >= 1 ? b.phase : a.phase,
      players: a.players.map((p) => {
        const next = nextBySlot.get(p.slot);
        if (!next || a === b) return p;
        const result = { ...p };
        for (const key of ['score', 'collected', 'spent', 'deadUnits', 'territoriesClaimed']) {
          result[key] = p[key] + (next[key] - p[key]) * t;
        }
        return result;
      }) };
    const teams = teamRows(base);
    renderTeam($('.team-panel:not(.blue)'), teams[0], 0);
    renderTeam($('.team-panel.blue'), teams[1], 1);
    $('.match-chip strong').textContent = `${teams[0][0]?.name || '队伍一'} vs ${teams[1][0]?.name || '其他队伍'}`;
    $('.match-chip span:last-child').textContent = `${live ? '延迟直播' : '已公开回看'} · ${clock(playTime)}`;
    $('#game-clock').textContent = clock(playTime);
    $('.match-clock small').textContent = live ? '已公开数据间连续播放' : '已公开历史回看';
    $$('.side-score')[0].innerHTML = `<span class="red-text">队伍 ${teams[0][0]?.team ?? '—'}</span><b>${fmt(metric(teams[0], 'score'))}</b>`;
    $$('.side-score')[1].innerHTML = `<span class="blue-text">其他队伍</span><b>${fmt(metric(teams[1], 'score'))}</b>`;
    $('.map-caption small').textContent = `公开序列 ${base.sequence} · ${[...base.known.values()].filter((u) => u.seen >= 2).length} 个可信单位`;
    $('#timeline-status').textContent = `${live ? '直播' : '回看'} · ${clock(playTime)} / ${clock(packets.at(-1).gameSeconds)}`;
    $('#sequence-label')?.remove();
    const first = packets[0].gameSeconds, last = packets.at(-1).gameSeconds;
    scrubber.min = String(first); scrubber.max = String(Math.max(first + .1, last));
    scrubber.value = String(Math.max(first, Math.min(last, playTime)));
    scrubber.disabled = packets.length < 2;
    $('.timeline-scale span:first-child').textContent = clock(first);
    $('.timeline-scale span:last-child').textContent = clock(last);
    $('.rail-progress').style.width = `${Math.max(0, Math.min(100, (playTime - first) / Math.max(.1, last - first) * 100))}%`;
    $('.playhead').style.left = `${Math.max(0, Math.min(100, (playTime - first) / Math.max(.1, last - first) * 100))}%`;
    const players = base.players.filter((p) => !p.isObserver);
    $('.roster').innerHTML = players.map((p) => `<article class="panel roster-card"><h3 class="${p.team === teams[0][0]?.team ? 'red-text' : 'blue-text'}">${esc(p.name)}</h3><p>队伍 ${p.team} · 槽位 ${p.slot} · 文明编号 ${p.civilizationRaw ?? '—'}</p><div class="queue"><b>得分</b><span>${fmt(p.score)}</span></div><div class="queue"><b>累计采集 / 消耗</b><span>${fmt(p.collected)} / ${fmt(p.spent)}</span></div><span class="tech-pill">单位损失 ${fmt(p.deadUnits)}</span><span class="tech-pill">科技任务暂无可靠数据</span></article>`).join('');
    $('#resource-bars').innerHTML = bar('累计采集', metric(teams[0], 'collected'), metric(teams[1], 'collected'));
    $('#loss-bars').innerHTML = bar('累计消耗', metric(teams[0], 'spent'), metric(teams[1], 'spent')) + bar('单位损失', metric(teams[0], 'deadUnits'), metric(teams[1], 'deadUnits'));
    $('.final-card').innerHTML = base.phase === 'endgame' ? `<div><span class="winner">POSTGAME · 已公开</span><h2>对局已结束</h2><p>终局遥测已公开；当前协议未提供已验证胜方。</p><div class="summary-cards"><div><b>${clock(base.gameSeconds)}</b><small>对局时长</small></div><div><b>${fmt(metric(players, 'deadUnits'))}</b><small>累计单位损失</small></div><div><b>${fmt(metric(players, 'territoriesClaimed'))}</b><small>领土申领</small></div></div></div>` : '<div><span class="winner">LIVE MATCH</span><h2>对局进行中</h2><p>等待已公开终局；不预判胜方。</p></div>';
    $('#public-status').innerHTML = `<div><b class="mint-text">${esc(streamStatus)}</b><span>公开流</span></div><div><b>${base.sequence}</b><span>已播放序列</span></div><div><b>${packets.at(-1).sequence}</b><span>最新公开序列</span></div><div><b>${Math.round(delayMs / 1000)}s</b><span>服务端延迟</span></div>`;
    renderFeed(); renderChart();
  }
  function drawMap(s) {
    const rect = map.getBoundingClientRect(), dpr = Math.min(devicePixelRatio || 1, 2);
    if (canvas.width !== Math.round(rect.width * dpr) || canvas.height !== Math.round(rect.height * dpr)) {
      canvas.width = Math.round(rect.width * dpr); canvas.height = Math.round(rect.height * dpr);
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, rect.width, rect.height);
    if (!s || !bounds) return;
    const firstTeam = teamRows(s.a)[0][0]?.team;
    const roster = new Map(s.a.players.map((p) => [p.slot, p]));
    for (const [id, unit] of s.a.known) {
      if (unit.seen < 2) continue;
      const next = s.b.known.get(id);
      const x = next?.seen >= 2 ? unit.x + (next.x - unit.x) * s.t : unit.x;
      const y = next?.seen >= 2 ? unit.y + (next.y - unit.y) * s.t : unit.y;
      const px = 22 + Math.max(0, Math.min(1, (x - bounds.minX) / (bounds.maxX - bounds.minX))) * Math.max(1, rect.width - 44);
      const py = 22 + Math.max(0, Math.min(1, (y - bounds.minY) / (bounds.maxY - bounds.minY))) * Math.max(1, rect.height - 44);
      const color = roster.get(unit.ownerSlot)?.team === firstTeam ? '#e96d68' : '#58b6dc';
      ctx.fillStyle = color; ctx.shadowColor = color; ctx.shadowBlur = 8;
      ctx.beginPath(); ctx.arc(px, py, /City|Barracks|Fort/i.test(unit.type) ? 5.5 : 3.5, 0, Math.PI * 2); ctx.fill();
    }
    ctx.shadowBlur = 0;
  }
  function tick(now) {
    const dt = Math.min(.1, Math.max(0, (now - lastNow) / 1000)); lastNow = now;
    if (live && packets.length >= 2) {
      const target = Math.max(packets[0].gameSeconds, packets.at(-1).gameSeconds - 2.5);
      if (playTime === null) playTime = packets[0].gameSeconds;
      playTime = Math.min(target, playTime + dt);
    }
    if (now - lastUi > 250 && packets.length) { renderUi(); lastUi = now; }
    if ($('#live-view').classList.contains('active')) drawMap(sample());
    requestAnimationFrame(tick);
  }
  requestAnimationFrame(tick);
  async function refreshHealth() {
    try {
      const response = await fetch('/api/state?summary=1', { cache: 'no-store' });
      const state = await response.json();
      delayMs = state.delayMs;
      $('#delay-status').textContent = `延迟 ${Math.round(delayMs / 1000)}s`;
      $('#public-sequence').textContent = `公开序列 ${state.publishedSequence}`;
      if (!packets.length) $('#stream-status').textContent = '等待首条已公开遥测';
    } catch { $('#stream-status').textContent = '直播服务未连接'; }
  }
  const source = new EventSource('/api/stream');
  source.addEventListener('checkpoint', (event) => { streamStatus = '延迟直播中'; $('#stream-status').textContent = streamStatus; addPacket(JSON.parse(event.data)); });
  source.addEventListener('telemetry', (event) => { streamStatus = '延迟直播中'; $('#stream-status').textContent = streamStatus; addPacket(JSON.parse(event.data)); });
  source.addEventListener('closed', () => { closed = true; streamStatus = '本局已结束'; $('#stream-status').textContent = streamStatus; });
  source.onerror = () => { streamStatus = closed ? '本局已结束' : '连接中断，正在重连'; $('#stream-status').textContent = streamStatus; };
  refreshHealth(); setInterval(refreshHealth, 5000);
  window.lucide?.createIcons();
})();
