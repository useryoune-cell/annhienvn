const node = (tag, text = '', cls = '') => {
  const element = document.createElement(tag);
  element.textContent = text;
  element.className = cls;
  return element;
};

const dateLabel = value => new Date(value).toLocaleString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const conditionLabel = value => value === 'rest' ? 'Lúc nghỉ' : 'Sau vận động';

export function pulseChart(readings, title = 'Biểu đồ nhịp mạch') {
  const wrap = node('div', '', 'pulse-chart-wrap');
  const points = readings.filter(row => row.quality >= .65).slice(0, 20).reverse();
  if (!points.length) {
    wrap.append(node('p', 'Chưa có lần đo nào trong nhóm này.', 'pulse-empty'));
    return wrap;
  }
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  const compact = window.matchMedia('(max-width: 700px)').matches;
  const left = compact ? 48 : 58;
  const right = compact ? 338 : 640;
  svg.setAttribute('viewBox', `0 0 ${compact ? 360 : 680} 280`);
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', `${title}; ${points.length} lần đo. Chi tiết trong bảng lịch sử bên dưới.`);
  const add = (tag, attrs = {}, text = '') => {
    const item = document.createElementNS(ns, tag);
    for (const [key, value] of Object.entries(attrs)) item.setAttribute(key, value);
    if (text) item.textContent = text;
    svg.append(item);
    return item;
  };
  const all = points.map(row => row.bpm);
  const lower = Math.max(40, Math.floor((Math.min(55, ...all) - 5) / 10) * 10);
  const upper = Math.min(190, Math.ceil((Math.max(105, ...all) + 5) / 10) * 10);
  const x = index => left + (points.length === 1 ? (right - left) / 2 : index * (right - left) / (points.length - 1));
  const y = value => 218 - (value - lower) * 174 / (upper - lower);
  for (let tick = Math.ceil(lower / 10) * 10; tick <= upper; tick += 10) {
    const major = tick % 20 === 0 || tick === 60 || tick === 100;
    add('line', { x1: left, x2: right, y1: y(tick), y2: y(tick), stroke: '#dce7f5', 'stroke-width': 1, 'stroke-dasharray': '3 4' });
    if (major) add('text', { x: left - 12, y: y(tick) + 5, 'text-anchor': 'end', fill: '#536987', 'font-size': 14 }, String(tick));
  }
  const guides = [...new Set([0, Math.floor((points.length - 1) / 2), points.length - 1])];
  guides.forEach(index => add('line', { x1: x(index), x2: x(index), y1: 44, y2: 218, stroke: '#d6e3f4', 'stroke-width': 1, 'stroke-dasharray': '4 5' }));
  add('line', { x1: left, x2: right, y1: 218, y2: 218, stroke: '#a8bddb', 'stroke-width': 1.5 });
  if (points.length > 1) add('polyline', { points: points.map((row, index) => `${x(index)},${y(row.bpm)}`).join(' '), fill: 'none', stroke: '#1769d2', 'stroke-width': 1.8, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' });
  points.forEach((row, index) => {
    const dot = add('circle', { cx: x(index), cy: y(row.bpm), r: 4, fill: '#1769d2', stroke: '#fff', 'stroke-width': 1.5 });
    const tip = document.createElementNS(ns, 'title');
    tip.textContent = `${dateLabel(row.created)}: ${row.bpm} lần/phút`;
    dot.append(tip);
  });
  guides.forEach(index => add('text', { x: x(index), y: 252, 'text-anchor': index === 0 && points.length > 1 ? 'start' : index === points.length - 1 && points.length > 1 ? 'end' : 'middle', fill: '#536987', 'font-size': 12 }, new Date(points[index].created).toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' })));
  wrap.append(svg);
  wrap.append(node('p', 'Mỗi chấm là một lần đo. Mốc 60–100 lần/phút là khoảng nhịp nghỉ thường gặp; đường mảnh cho thấy diễn biến.', 'tiny'));
  return wrap;
}

export function spo2Chart(readings, title = 'Biểu đồ SpO₂ ước lượng') {
  const points = readings.filter(row => row.quality >= .65 && Number.isInteger(row.spo2_percent)).slice(0, 20).reverse();
  const wrap = node('div', '', 'pulse-chart-wrap spo2-chart-wrap');
  wrap.append(node('h4', title));
  if (!points.length) { wrap.append(node('p', 'Chưa có lần đo SpO₂ trong nhóm này.', 'pulse-empty')); return wrap; }
  const ns = 'http://www.w3.org/2000/svg', svg = document.createElementNS(ns, 'svg');
  const compact = window.matchMedia('(max-width: 700px)').matches;
  const left = compact ? 48 : 58, right = compact ? 338 : 640;
  svg.setAttribute('viewBox', `0 0 ${compact ? 360 : 680} 280`);
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', `${title}; ${points.length} lần đo, trục đứng từ 70 đến 100 phần trăm.`);
  const add = (tag, attrs = {}, label = '') => {
    const item = document.createElementNS(ns, tag);
    for (const [key, value] of Object.entries(attrs)) item.setAttribute(key, value);
    if (label) item.textContent = label;
    svg.append(item); return item;
  };
  const x = index => left + (points.length === 1 ? (right - left) / 2 : index * (right - left) / (points.length - 1));
  const y = value => 218 - (value - 70) * 174 / 30;
  for (let tick = 70; tick <= 100; tick += 5) {
    add('line', {x1:left,x2:right,y1:y(tick),y2:y(tick),stroke:'#dce7f5','stroke-width':1,'stroke-dasharray':'3 4'});
    add('text', {x:left-12,y:y(tick)+5,'text-anchor':'end',fill:'#536987','font-size':14},String(tick));
  }
  const guides = [...new Set([0, Math.floor((points.length - 1) / 2), points.length - 1])];
  guides.forEach(index => add('line', {x1:x(index),x2:x(index),y1:44,y2:218,stroke:'#d6e3f4','stroke-width':1,'stroke-dasharray':'4 5'}));
  if (points.length > 1) add('polyline', {points:points.map((row,index)=>`${x(index)},${y(row.spo2_percent)}`).join(' '),fill:'none',stroke:'#1769d2','stroke-width':1.8,'stroke-linecap':'round','stroke-linejoin':'round'});
  points.forEach((row,index)=>{const dot=add('circle',{cx:x(index),cy:y(row.spo2_percent),r:4,fill:'#1769d2',stroke:'#fff','stroke-width':1.5});const tip=document.createElementNS(ns,'title');tip.textContent=`${dateLabel(row.created)}: SpO₂ ước lượng ${row.spo2_percent}%`;dot.append(tip);});
  guides.forEach(index => add('text',{x:x(index),y:252,'text-anchor':index===0&&points.length>1?'start':index===points.length-1&&points.length>1?'end':'middle',fill:'#536987','font-size':12},new Date(points[index].created).toLocaleString('vi-VN',{hour:'2-digit',minute:'2-digit',day:'2-digit',month:'2-digit'})));
  wrap.append(svg,node('p','Mỗi chấm là một lần đo SpO₂ ước lượng. Mốc 95–100% là khoảng thường gặp khi nghỉ; đường mảnh cho thấy diễn biến.','tiny'));
  return wrap;
}

export function mountPulseBook({ api, toast, speak = () => {}, prepareSpeech = () => null }) {
  const section = node('section', '', 'panel health-card pulse-book');
  section.innerHTML = '<div class="pulse-book-head"><div><p class="pulse-kicker">THEO DÕI SỨC KHỎE</p><h3>♡ Sổ nhịp mạch</h3><p class="muted">Lịch sử từng lần đo và xu hướng lúc nghỉ của riêng bạn.</p></div><div class="pulse-latest" aria-live="polite"><span>GẦN NHẤT</span><strong data-latest>—</strong><small>lần/phút</small></div></div><div class="pulse-tabs" role="group" aria-label="Chọn điều kiện đo"><button type="button" data-filter="rest" aria-pressed="true">Lúc nghỉ</button><button type="button" data-filter="activity" aria-pressed="false">Sau vận động</button></div><div data-chart></div><p class="pulse-trend" data-trend role="status">Đang tải lịch sử…</p><button type="button" class="text-button read-message" data-read-trend>🔊 Nghe nhận xét xu hướng</button><div data-history></div>';
  const chart = section.querySelector('[data-chart]');
  const history = section.querySelector('[data-history]');
  const trend = section.querySelector('[data-trend]');
  section.querySelector('[data-read-trend]').onclick = () => speak(trend.textContent, { manual: true });
  let rows = [], filter = 'rest', trendData = null;
  const draw = () => {
    const selected = rows.filter(row => row.condition === filter);
    chart.replaceChildren(pulseChart(selected, `Nhịp mạch ${conditionLabel(filter).toLowerCase()}`));
    if(selected.some(row=>Number.isInteger(row.spo2_percent)))chart.append(spo2Chart(selected,`SpO₂ ước lượng ${conditionLabel(filter).toLowerCase()}`));
    section.querySelector('[data-latest]').textContent = rows[0]?.bpm ?? '—';
    trend.textContent = filter === 'rest' ? trendData?.message || 'Chưa có xu hướng.' : 'Các lần đo sau vận động được lưu riêng. Nhận xét xu hướng chỉ dựa trên lần đo lúc nghỉ.';
    trend.classList.toggle('pulse-trend-attention', filter === 'rest' && ['repeated_low', 'repeated_high', 'change'].includes(trendData?.kind));
    history.replaceChildren();
    const heading = node('h4', `Lịch sử ${conditionLabel(filter).toLowerCase()} · ${selected.length} lần`, 'pulse-history-title');
    history.append(heading);
    if (!selected.length) { history.append(node('p', 'Đo bằng camera để bắt đầu ghi sổ. Số đo sẽ xuất hiện ở đây.', 'pulse-empty')); return; }
    const list = node('div', '', 'pulse-reading-list');
    selected.forEach(row => {
      const item = node('div', '', 'pulse-reading');
      const main = node('div');
      main.append(node('strong', String(row.bpm)), node('span', ' lần/phút'));
      const detail = node('div', `${dateLabel(row.created)} · ${row.shared ? 'Đã chia sẻ' : 'Riêng tư'}${row.spo2_percent===null?'':` · SpO₂ ước lượng ${row.spo2_percent}%`} · Tín hiệu ${Math.round(row.quality * 100)}%`, 'pulse-reading-detail');
      const remove = node('button', 'Xóa', 'text-button');
      remove.type = 'button'; remove.setAttribute('aria-label', `Xóa lần đo ${row.bpm} lần/phút lúc ${dateLabel(row.created)}`);
      remove.onclick = async () => {
        if (!confirm('Xóa lần đo này khỏi Sổ nhịp mạch?')) return;
        try { await api(`/health/pulse-readings/${row.id}`, { method: 'DELETE' }); await reload(); }
        catch (error) { toast(error.message, true); }
      };
      item.append(main, detail, remove); list.append(item);
    });
    history.append(list);
  };
  const reload = async () => {
    try { const data = await api('/health/pulse-readings/mine'); rows = data.readings; trendData = data.trend; draw(); }
    catch (error) { trend.textContent = `Không tải được Sổ nhịp mạch: ${error.message}`; }
  };
  section.querySelectorAll('[data-filter]').forEach(button => button.onclick = () => {
    const audio = prepareSpeech();
    filter = button.dataset.filter;
    section.querySelectorAll('[data-filter]').forEach(tab => tab.setAttribute('aria-pressed', String(tab === button)));
    draw();
    speak(trend.textContent, { context: audio });
  });
  void reload();
  return { section, reload };
}
