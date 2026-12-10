import { extractRgbFeatures, estimateRgbSpO2, spo2Feedback } from './spo2-research.js';

const TARGET_SECONDS = 20;
const MAX_SECONDS = 40;
const MIN_SIGNAL_QUALITY = .30;
const releaseAudio = context => { if (context && context.state !== 'closed') void context.close().catch(() => {}); };
let active = null;
let generation = 0;

function channelPulse(samples, channel) {
  const end = samples.at(-1).t;
  const start = end - 16000;
  const recent = samples.filter(sample => sample.t >= start);
  if (recent.length < 120 || recent.at(-1).t - recent[0].t < 15000) return { reason: 'samples' };
  const step = 40;
  const values = [];
  let position = 0;
  for (let time = recent[0].t; time <= end; time += step) {
    while (position + 1 < recent.length - 1 && recent[position + 1].t < time) position++;
    const a = recent[position], b = recent[position + 1];
    const fraction = Math.max(0, Math.min(1, (time - a.t) / Math.max(1, b.t - a.t)));
    values.push(a[channel] + (b[channel] - a[channel]) * fraction);
  }
  const signal = values.map((value, index) => {
    const from = Math.max(0, index - 15), to = Math.min(values.length, index + 16);
    let sum = 0;
    for (let i = from; i < to; i++) sum += values[i];
    return value - sum / (to - from);
  });
  const n = signal.length;
  const strength = Math.sqrt(signal.reduce((sum, value) => sum + value * value, 0) / n);
  if (strength < .05) return { reason: 'flat' };
  if (strength > 25) return { reason: 'unstable' };
  const windowed = signal.map((value, index) => value * (.5 - .5 * Math.cos(2 * Math.PI * index / (n - 1))));
  let total = 0, best = { power: 0, bin: 0 };
  const powers = new Map();
  for (let bin = Math.ceil(.75 * n / 25); bin <= Math.floor(3 * n / 25); bin++) {
    let real = 0, imaginary = 0;
    for (let i = 0; i < n; i++) {
      const angle = 2 * Math.PI * bin * i / n;
      real += windowed[i] * Math.cos(angle);
      imaginary += windowed[i] * Math.sin(angle);
    }
    const power = real * real + imaginary * imaginary;
    powers.set(bin, power); total += power;
    if (power > best.power) best = { power, bin };
  }
  const spectralQuality = total ? best.power / total : 0;
  if (spectralQuality < .24) return { reason: 'irregular', strength, spectralQuality };
  const left = powers.get(best.bin - 1) || 0, right = powers.get(best.bin + 1) || 0;
  const denominator = left - 2 * best.power + right;
  const adjustment = denominator ? Math.max(-.5, Math.min(.5, .5 * (left - right) / denominator)) : 0;
  const frequencyBpm = (best.bin + adjustment) * 1500 / n;
  const correlations = new Map();
  let strongest = { lag: 0, value: 0 };
  const expectedLag = 1500 / frequencyBpm;
  for (let lag = Math.max(8, Math.floor(expectedLag - 3)); lag <= Math.min(38, Math.ceil(expectedLag + 3)); lag++) {
    let sum = 0, energyA = 0, energyB = 0;
    for (let i = lag; i < n; i++) {
      sum += signal[i] * signal[i - lag];
      energyA += signal[i] ** 2;
      energyB += signal[i - lag] ** 2;
    }
    const value = sum / Math.sqrt(energyA * energyB || 1);
    correlations.set(lag, value);
    if (value > strongest.value) strongest = { lag, value };
  }
  if (strongest.value < .2) return { bpm: frequencyBpm, quality: spectralQuality, strength, spectralQuality, periodicity: strongest.value };
  const before = correlations.get(strongest.lag - 1) ?? strongest.value;
  const after = correlations.get(strongest.lag + 1) ?? strongest.value;
  const curve = before - 2 * strongest.value + after;
  const offset = curve ? Math.max(-.5, Math.min(.5, .5 * (before - after) / curve)) : 0;
  const periodBpm = 1500 / (strongest.lag + offset);
  if (Math.abs(frequencyBpm - periodBpm) > 12) return { bpm: frequencyBpm, quality: spectralQuality, strength, spectralQuality, periodicity: strongest.value };
  return { bpm: (frequencyBpm + periodBpm) / 2, quality: (spectralQuality + strongest.value) / 2, strength, spectralQuality, periodicity: strongest.value };
}

function pulseAnalysis(samples) {
  if (!Array.isArray(samples) || samples.length < 120) return { signal: null, reason: 'samples' };
  const channels = ['g', 'r'].map(channel => channelPulse(samples, channel));
  const candidates = channels.filter(item => Number.isFinite(item.bpm));
  if (!candidates.length) {
    const reasons = channels.map(item => item.reason);
    return { signal: null, reason: reasons.includes('samples') ? 'samples' : reasons.every(reason => reason === 'flat') ? 'flat' : reasons.includes('unstable') ? 'unstable' : 'irregular' };
  }
  candidates.sort((a, b) => b.quality - a.quality);
  if (candidates.length > 1 && candidates[1].quality > .3 && Math.abs(candidates[0].bpm - candidates[1].bpm) > 15) return { signal: null, reason: 'mismatch' };
  const best = candidates[0];
  if (best.bpm < 40 || best.bpm > 190) return { signal: null, reason: 'range' };
  return { signal: { bpm: Math.round(best.bpm), quality: Math.round(best.quality * 100) / 100, seconds: Math.round((samples.at(-1).t - samples[0].t) / 1000) }, reason: null };
}

export function analyzePulse(samples) {
  return pulseAnalysis(samples).signal;
}

function cameraDiagnostics(samples) {
  if (samples.length < 2) return 'Camera chưa thu được mẫu màu.';
  const end = samples.at(-1).t;
  const recent = samples.filter(sample => sample.t >= end - 16000);
  const duration = (recent.at(-1).t - recent[0].t) / 1000;
  const fps = duration > 0 ? Math.round((recent.length - 1) / duration) : 0;
  const average = channel => Math.round(recent.reduce((sum, sample) => sum + sample[channel], 0) / recent.length);
  const range = channel => Math.round(Math.max(...recent.map(sample => sample[channel])) - Math.min(...recent.map(sample => sample[channel])));
  return `Camera ${fps} khung/giây; màu đỏ ${average('r')}/255, xanh lá ${average('g')}/255; dao động đỏ ${range('r')}, xanh lá ${range('g')}.`;
}

function spo2Hint(samples, features, model, reason = null) {
  const recent = samples.filter(sample => sample.t >= samples.at(-1).t - 16000);
  const red = recent.reduce((sum, sample) => sum + sample.r, 0) / recent.length;
  const green = recent.reduce((sum, sample) => sum + sample.g, 0) / recent.length;
  if (red > 245 || green > 245) return 'Camera bị chói sáng ở ngón tay. Đặt ngón tay nhẹ hơn hoặc dịch nhẹ rồi đo lại.';
  if (reason?.endsWith('-bright')) return 'Một kênh màu bị chói sáng. Đặt ngón tay nhẹ hơn và dịch đầu ngón tay một chút.';
  if (reason === 'g-dark') return 'Màu xanh lá quá tối. Nới nhẹ ngón tay hoặc dịch vài milimét để ánh sáng xuyên qua ngón tay, vẫn che camera và flash.';
  if (reason === 'r-dark') return 'Màu đỏ quá tối. Dịch nhẹ đầu ngón tay để camera thấy vùng da được flash chiếu sáng.';
  if (reason === 'short' || reason === 'gaps') return 'Camera thu được quá ít khung màu liên tục. Giữ màn hình đo mở và giữ điện thoại yên.';
  if (reason === 'invalid') return 'Camera gửi khung màu không ổn định. Hãy đóng các ứng dụng dùng camera rồi thử lại.';
  if (reason === 'r-flat') return 'Camera thấy nhịp mạch nhưng màu đỏ gần như không dao động. Đặt ngón tay nhẹ hơn và dịch một chút để camera thấy rõ màu đỏ.';
  if (reason === 'g-flat') return 'Màu xanh lá gần như không dao động. Giữ ngón tay nhẹ và yên trên camera.';
  if (reason === 'desync') return 'Hai kênh màu dao động khác nhịp. Giữ tay yên và tránh ấn quá mạnh.';
  if (reason?.endsWith('-unstable')) return 'Màu thay đổi quá mạnh. Giữ điện thoại và ngón tay yên.';
  if (!features) return 'Tín hiệu màu đỏ và xanh chưa đủ rõ. Giữ ngón tay yên, che kín camera và flash rồi đo lại.';
  if (model?.features?.some((name, index) => features[name] < model.min?.[index] || features[name] > model.max?.[index]))
    return 'Tín hiệu màu của điện thoại này khác vùng mô hình đang hỗ trợ. Nhịp mạch vẫn được lưu; thử đo lại với ngón tay đặt nhẹ hơn.';
  return 'Chưa tính được mức oxy trong máu từ lần đo này. Hãy đo lại.';
}

export function findRgbEstimate(samples, model) {
  let fallbackFeatures = null;
  let failureReason = null;
  const first = samples[0]?.t ?? 0;
  for (let end = samples.at(-1)?.t ?? 0; end - first >= 15000; end -= 1000) {
    const window = samples.filter(sample => sample.t <= end);
    const diagnostics = {};
    const features = extractRgbFeatures(window, diagnostics);
    failureReason ||= diagnostics.reason;
    if (!features) continue;
    fallbackFeatures ||= features;
    const value = model ? estimateRgbSpO2(features, model) : null;
    if (value) return {features, value, reason: null};
  }
  return {features: fallbackFeatures, value: null, reason: failureReason};
}

function findBestRgbEstimate(samples, regions, model) {
  const whole = findRgbEstimate(samples, model);
  if (whole.value) return whole;
  for (const region of regions) {
    const candidate = findRgbEstimate(region, model);
    if (candidate.value) return candidate;
    if (!whole.features && candidate.features) whole.features = candidate.features;
  }
  return whole;
}

const pulseHint = {
  samples: 'Camera lấy quá ít khung hình. Giữ màn hình sáng và không chuyển ứng dụng.',
  flat: 'Màu gần như không dao động. Đặt ngón tay nhẹ hơn, che kín camera và flash.',
  unstable: 'Ánh sáng thay đổi quá mạnh. Giữ ngón tay và điện thoại yên.',
  irregular: 'Chưa thấy nhịp lặp lại rõ. Đặt ngón tay nhẹ, che kín camera và flash rồi giữ yên.',
  mismatch: 'Hai kênh màu cho nhịp khác nhau. Giữ ngón tay ổn định, không ấn mạnh.',
  range: 'Nhịp tín hiệu nằm ngoài khoảng app hỗ trợ. Hãy đo lại sau khi nghỉ.',
  saturated: 'Ảnh quá sáng và mất chi tiết màu. Đặt ngón tay nhẹ hơn hoặc dịch ngón tay một chút.'
};

export function pulseFeedback({ bpm, quality }) {
  const meaning = bpm >= 60 && bpm <= 100
    ? 'Nếu đo lúc ngồi nghỉ, số này nằm trong khoảng nhịp nghỉ thường gặp ở người lớn (60–100 lần/phút). Nếu không có triệu chứng, không cần đi khám riêng chỉ vì số đo này.'
    : `Nếu đo lúc ngồi nghỉ, số này ${bpm < 60 ? 'thấp hơn' : 'cao hơn'} khoảng thường gặp ở người lớn (60–100 lần/phút). Hãy nghỉ 5–10 phút rồi đo lại; nếu vẫn như vậy nhiều lần, trao đổi với nhân viên y tế.`;
  return `Nhịp mạch ước tính: ${bpm} lần/phút. ${meaning}`;
}

export function stopCameraPulse() {
  generation++;
  active?.stop();
  active = null;
}

export function mountCameraPulse({ post, onMeasured, onResponse = () => {}, prepareSpeech = () => null, address = 'bạn' }) {
  stopCameraPulse();
  const card = document.createElement('section');
  card.className = 'panel health-card camera-pulse';
  card.innerHTML = `<h3>📷 Đo nhịp mạch và oxy trong máu</h3>
    <p class="muted">Trên điện thoại có flash: đặt nhẹ đầu ngón tay che kín camera sau và đèn flash, giữ yên khoảng 20 giây. Dừng nếu ngón tay thấy nóng.</p>
    <img class="finger-guide" src="/illustrations/pulse-finger.svg" alt="Đầu ngón tay đặt nhẹ che camera sau và đèn flash của điện thoại">
    <p class="tiny">Đo khi đã ngồi nghỉ ít nhất 5 phút. Cùng một lần đo sẽ trả nhịp mạch và mức oxy trong máu ước tính.</p>
    <div class="pulse-options"><fieldset class="pulse-condition"><legend>Điều kiện đo</legend><button type="button" data-pulse-condition="rest" aria-pressed="true">Đang ngồi nghỉ ≥ 5 phút</button><button type="button" data-pulse-condition="activity" aria-pressed="false">Sau vận động</button></fieldset><label class="consent"><input type="checkbox" data-share><span>Chia sẻ lần đo này với người quản lý gia đình</span></label></div>
    <video playsinline muted autoplay hidden aria-label="Hình camera trong lúc đo"></video>
    <p class="camera-pulse-status" role="status">Sẵn sàng. Camera chỉ bật khi bạn bấm bắt đầu.</p>
    <div class="camera-pulse-actions"><button class="button primary" type="button" data-start>Bắt đầu đo</button><button class="button secondary" type="button" data-stop hidden>Dừng</button><button class="button secondary" type="button" data-explain hidden>Nhờ Hiếu AI giải thích</button><button class="button secondary" type="button" data-read-result hidden>🔊 Nghe lại kết quả</button></div>
    <div class="camera-result-grid" data-results hidden>
      <section class="camera-result-panel" aria-label="Kết quả nhịp mạch"><h4>Nhịp mạch</h4><div class="camera-result-value"><strong data-bpm>—</strong><span>lần/phút</span></div><p class="camera-pulse-result" aria-live="polite"></p></section>
      <section class="camera-result-panel camera-result-spo2" aria-label="Mức oxy trong máu ước tính"><h4>Oxy trong máu</h4><div class="camera-result-value"><strong data-spo2-value>—</strong><span>%</span></div><p data-spo2-estimate role="status"></p></section>
    </div>
    <p class="tiny">Nếu đau ngực, khó thở nặng, choáng nhiều hoặc ngất, hãy tìm cấp cứu bất kể số đo. Khung hình được xử lý trên thiết bị, không tải video lên máy chủ. Số đo được lưu vào sổ nhịp mạch; chỉ số đo và cách xưng hô được gửi cho dịch vụ AI khi bạn bấm “Giải thích”.</p>`;
  const video = card.querySelector('video'), status = card.querySelector('[role=status]'), result = card.querySelector('.camera-pulse-result');
  const results = card.querySelector('[data-results]'), bpmValue = card.querySelector('[data-bpm]');
  const spo2Value = card.querySelector('[data-spo2-value]'), spo2Status = card.querySelector('[data-spo2-estimate]');
  const startButton = card.querySelector('[data-start]'), stopButton = card.querySelector('[data-stop]'), explainButton = card.querySelector('[data-explain]');
  const readButton = card.querySelector('[data-read-result]');
  let selectedCondition = 'rest';
  card.querySelectorAll('[data-pulse-condition]').forEach(button=>button.onclick=()=>{selectedCondition=button.dataset.pulseCondition;card.querySelectorAll('[data-pulse-condition]').forEach(option=>option.setAttribute('aria-pressed',String(option===button)));});
  const canvas = document.createElement('canvas'); canvas.width = canvas.height = 32;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  let measurement = null;
  let rgbFeatures = null;
  let responseAudio = null;
  let spokenResult = '';
  function announce(text, audio = null) {
    spokenResult = text;
    readButton.hidden = !text;
    onResponse(text, { context: audio });
  }
  function stop(message = 'Đã dừng đo.', keepAudio = false) {
    if (active?.card !== card) return;
    generation++;
    const session = active; active = null;
    cancelAnimationFrame(session.frame);
    const track = session.stream.getVideoTracks()[0];
    track?.applyConstraints({ advanced: [{ torch: false }] }).catch(() => {});
    session.stream.getTracks().forEach(item => item.stop());
    video.pause(); video.srcObject = null; video.hidden = true;
    startButton.disabled = false; stopButton.hidden = true;
    status.textContent = message;
    if (!keepAudio && responseAudio) { releaseAudio(responseAudio); responseAudio = null; }
  }
  async function start() {
    if (active || !window.isSecureContext || !navigator.mediaDevices?.getUserMedia || !context) {
      status.textContent = 'Thiết bị hoặc trình duyệt chưa hỗ trợ đo bằng camera trên HTTPS.'; return;
    }
    responseAudio = prepareSpeech();
    startButton.disabled = true; explainButton.hidden = true; readButton.hidden = true; spokenResult = ''; measurement = null; rgbFeatures = null; result.textContent = ''; spo2Status.textContent = ''; results.hidden = true;
    status.textContent = 'Đang xin quyền camera và bật flash…';
    const ticket = ++generation;
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 320 }, height: { ideal: 240 }, frameRate: { ideal: 30 } } });
      if (ticket !== generation || !card.isConnected || document.querySelector('#page-family')?.hidden) throw Error('Đã rời màn hình đo.');
      const track = stream.getVideoTracks()[0], capability = track.getCapabilities?.().torch;
      const torch = Array.isArray(capability) ? capability.includes(true) : capability === true;
      if (!torch) throw Error('Trình duyệt hoặc camera này không cho bật flash liên tục. Hãy thử Chrome trên Android có camera sau và đèn flash.');
      await track.applyConstraints({ advanced: [{ torch: true }] });
      video.srcObject = stream; await video.play();
      if (ticket !== generation || !card.isConnected || document.querySelector('#page-family')?.hidden) throw Error('Đã rời màn hình đo.');
      const session = { card, stream, frame: 0, samples: [], regionSamples: [[],[],[],[]], first: 0, lastFrame: 0, invalidSince: 0, started: performance.now(), stop, model: null, modelError: false, bestPulse: null };
      void fetch('/spo2-research-model.json', {cache: 'no-cache'})
        .then(response => {if (!response.ok) throw Error('Không tải được mô hình màu.'); return response.json();})
        .then(model => {session.model = model;})
        .catch(() => {session.modelError = true;});
      active = session; stopButton.hidden = false;
      status.textContent = 'Đặt ngón tay che kín camera và flash, giữ yên…';
      const frame = now => {
        if (active !== session) return;
        if (!card.isConnected || document.hidden || document.querySelector('#page-family')?.hidden) { stop('Đã tắt camera khi rời trang.'); return; }
        if (now - session.started > 50000) { const message = 'Hết thời gian. Camera chưa nhận đủ tín hiệu từ ngón tay. Hãy kiểm tra vị trí camera và flash rồi thử lại.'; stop(message, true); announce(message, responseAudio); responseAudio = null; return; }
        session.frame = requestAnimationFrame(frame);
        if (now - session.lastFrame < 50 || video.readyState < 2) return;
        session.lastFrame = now;
        context.drawImage(video, 0, 0, 32, 32);
        const pixels = context.getImageData(4, 4, 24, 24).data;
        let red = 0, green = 0, blue = 0, covered = 0;
        const regions = Array.from({length:4},()=>({r:0,g:0,b:0,covered:0}));
        for (let i = 0; i < pixels.length; i += 4) {
          const r = pixels[i], g = pixels[i + 1], b = pixels[i + 2];
          const pixel=i/4, region=regions[(Math.floor(pixel/24)>=12?2:0)+(pixel%24>=12?1:0)];
          red += r; green += g; blue += b;
          region.r+=r;region.g+=g;region.b+=b;
          if (r > 45 && r > g * 1.1 && r > b * 1.2){covered++;region.covered++;}
        }
        if (covered < 400) {
          if (!session.invalidSince) session.invalidSince = now;
          if (now - session.invalidSince > 700) { session.samples = []; session.regionSamples = [[],[],[],[]]; session.first = 0; }
          status.textContent = red / 576 > 245 && green / 576 > 220
            ? 'Ảnh quá sáng, camera mất chi tiết màu. Đặt ngón tay nhẹ hơn hoặc dịch ngón tay một chút.'
            : 'Hãy che kín cả camera và flash bằng một ngón tay, đừng ấn mạnh.';
          return;
        }
        session.invalidSince = 0;
        if (!session.first) session.first = now;
        session.samples.push({ t: now, r: red / 576, g: green / 576, b: blue / 576 });
        regions.forEach((region,index)=>{if(region.covered>=125)session.regionSamples[index].push({t:now,r:region.r/144,g:region.g/144,b:region.b/144});});
        const elapsed = (now - session.first) / 1000;
        if (elapsed >= TARGET_SECONDS && (!session.lastAnalysis || now - session.lastAnalysis >= 1000)) {
          session.lastAnalysis = now;
          const { signal, reason } = pulseAnalysis(session.samples);
          if (signal?.quality >= MIN_SIGNAL_QUALITY && (!session.bestPulse || signal.quality > session.bestPulse.quality)) session.bestPulse = signal;
          const selectedPulse = session.bestPulse;
          const rgb = findBestRgbEstimate(session.samples, session.regionSamples, session.model);
          if ((!selectedPulse || (!rgb.value && !session.modelError)) && elapsed < MAX_SECONDS) {
            status.textContent = !selectedPulse
              ? `Đang đo thêm… ${Math.floor(elapsed)}/${MAX_SECONDS} giây. ${signal ? 'Giữ ngón tay nhẹ và yên.' : pulseHint[reason]}`
              : `Đã thấy nhịp mạch. Đang thu thêm tín hiệu màu cho oxy trong máu… ${Math.floor(elapsed)}/${MAX_SECONDS} giây. ${spo2Hint(session.samples, rgb.features, session.model, rgb.reason)}`;
            return;
          }
          const accepted = Boolean(selectedPulse);
          const recent = session.samples.filter(sample => sample.t >= now - 16000);
          const saturated = recent.length && recent.reduce((sum, sample) => sum + Number(sample.r > 248 || sample.g > 248), 0) / recent.length > .8;
          const finalMessage = accepted ? 'Đã đo xong.' : signal ? 'Camera chưa bắt được nhịp đủ rõ để lưu. Hãy đặt ngón tay nhẹ, che kín camera và đèn flash rồi đo lại.' : `Chưa đo được nhịp mạch. ${pulseHint[saturated ? 'saturated' : reason]}`;
          stop(finalMessage, true);
          if (!accepted) { announce(finalMessage, responseAudio); responseAudio = null; }
          if (accepted) {
            measurement = selectedPulse; bpmValue.textContent = selectedPulse.bpm;
            result.textContent = pulseFeedback(selectedPulse).replace(/^Nhịp mạch ước tính: \d+ lần\/phút\. /, '');
            results.hidden = false; explainButton.hidden = false;
            results.scrollIntoView({block:'nearest'});
            rgbFeatures = rgb.features;
            spo2Value.textContent = rgb.value?.percent ?? '—';
            spo2Status.textContent = rgb.value
              ? spo2Feedback(rgb.value.percent, address)
              : session.modelError ? 'Chưa tải được mô hình tính oxy trong máu. Hãy thử lại khi có mạng.' : spo2Hint(session.samples, rgb.features, session.model, rgb.reason);
            announce(`${pulseFeedback(selectedPulse)} ${spo2Status.textContent}`, responseAudio); responseAudio = null;
            const condition = selectedCondition;
            const shared = card.querySelector('[data-share]').checked;
            void post('/health/pulse-readings', {...selectedPulse, condition, shared,
              spo2Percent:rgb.value?.percent ?? null, spo2Mae:rgb.value?.heldOutMae ?? null, rgbFeatures}).then(() => {
              if (measurement === selectedPulse) status.textContent = 'Đã lưu vào Sổ nhịp mạch.';
              onMeasured?.();
            }).catch(error => { if (measurement === selectedPulse) status.textContent = `Đo xong nhưng chưa lưu được: ${error.message}`; });
          }
        } else if (elapsed < TARGET_SECONDS && (!session.lastColorCheck || now - session.lastColorCheck >= 500)) {
          session.lastColorCheck=now;
          const recentColors=session.samples.filter(sample=>sample.t>=now-2000);
          const average=channel=>recentColors.reduce((sum,sample)=>sum+sample[channel],0)/recentColors.length;
          status.textContent=elapsed>=2&&average('g')<8
            ? 'Màu xanh lá đang quá tối. Nới nhẹ ngón tay hoặc dịch vài milimét để ánh sáng xuyên qua, rồi giữ yên.'
            : elapsed>=2&&average('r')>245
              ? 'Màu đỏ đang quá sáng. Dịch nhẹ ngón tay hoặc giảm lực ấn, rồi giữ yên.'
              : `Đang đọc tín hiệu mạch và màu… ${Math.floor(elapsed)}/${TARGET_SECONDS} giây`;
        }
      };
      session.frame = requestAnimationFrame(frame);
    } catch (error) {
      stream?.getTracks().forEach(track => track.stop());
      startButton.disabled = false; video.hidden = true; video.srcObject = null;
      status.textContent = error.name === 'NotAllowedError' ? 'Bạn chưa cho phép dùng camera.' : error.message || 'Không mở được camera.';
      announce(status.textContent, responseAudio); responseAudio = null;
    }
  }
  startButton.onclick = () => void start();
  stopButton.onclick = () => stop();
  readButton.onclick = () => { if (spokenResult) onResponse(spokenResult, { manual: true }); };
  explainButton.onclick = async () => {
    if (!measurement) return;
    const audio = prepareSpeech();
    explainButton.disabled = true; status.textContent = 'Hiếu AI đang giải thích…';
    try { const answer = await post('/health/camera-pulse/explain', measurement); result.textContent += '\n' + answer.message; status.textContent = 'Đã có lời giải thích.'; announce(`${pulseFeedback(measurement)} ${spo2Status.textContent} ${answer.message}`, audio); }
    catch (error) { status.textContent = error.message; announce(error.message, audio); }
    finally { explainButton.disabled = false; }
  };
  return card;
}
