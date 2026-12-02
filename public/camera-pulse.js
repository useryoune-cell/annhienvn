const TARGET_SECONDS = 20;
let active = null;
let generation = 0;

function channelPulse(samples, channel) {
  const end = samples.at(-1).t;
  const start = end - 16000;
  const recent = samples.filter(sample => sample.t >= start);
  if (recent.length < 220 || recent.at(-1).t - recent[0].t < 15000) return null;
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
  if (strength < .12 || strength > 25) return null;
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
  if (!total || best.power / total < .24) return null;
  const left = powers.get(best.bin - 1) || 0, right = powers.get(best.bin + 1) || 0;
  const denominator = left - 2 * best.power + right;
  const adjustment = denominator ? Math.max(-.5, Math.min(.5, .5 * (left - right) / denominator)) : 0;
  return { bpm: (best.bin + adjustment) * 1500 / n, quality: best.power / total };
}

export function analyzePulse(samples) {
  if (!Array.isArray(samples) || samples.length < 220) return null;
  const candidates = ['g', 'r'].map(channel => channelPulse(samples, channel)).filter(Boolean);
  if (!candidates.length) return null;
  candidates.sort((a, b) => b.quality - a.quality);
  if (candidates.length > 1 && candidates[1].quality > .3 && Math.abs(candidates[0].bpm - candidates[1].bpm) > 15) return null;
  const best = candidates[0];
  if (best.bpm < 40 || best.bpm > 190) return null;
  return { bpm: Math.round(best.bpm), quality: Math.round(best.quality * 100) / 100, seconds: Math.round((samples.at(-1).t - samples[0].t) / 1000) };
}

export function stopCameraPulse() {
  generation++;
  active?.stop();
  active = null;
}

export function mountCameraPulse({ post }) {
  stopCameraPulse();
  const card = document.createElement('section');
  card.className = 'panel health-card camera-pulse';
  card.innerHTML = '<h3>📷 Đo nhịp mạch bằng camera · thử nghiệm</h3><p class="muted">Trên điện thoại có flash: đặt nhẹ đầu ngón tay che kín camera sau và đèn flash, giữ yên khoảng 20 giây. Dừng nếu ngón tay thấy nóng.</p><p class="health-attention">Chức năng này không đo SpO₂. Muốn biết oxy máu, hãy dùng máy đo kẹp ngón tay đã được kiểm chứng.</p><video playsinline muted autoplay hidden aria-label="Hình camera trong lúc đo"></video><p class="camera-pulse-status" role="status">Sẵn sàng. Camera chỉ bật khi bạn bấm bắt đầu.</p><div class="camera-pulse-actions"><button class="button primary" type="button" data-start>Bắt đầu đo</button><button class="button secondary" type="button" data-stop hidden>Dừng</button><button class="button secondary" type="button" data-explain hidden>Nhờ Hiếu AI giải thích</button></div><p class="camera-pulse-result" aria-live="polite"></p><p class="tiny">Khung hình được xử lý ngay trên thiết bị, không tải video lên máy chủ. Nhịp mạch, độ rõ tín hiệu và cách xưng hô được gửi cho SkyTruong khi bạn bấm “Giải thích”.</p>';
  const video = card.querySelector('video'), status = card.querySelector('[role=status]'), result = card.querySelector('.camera-pulse-result');
  const startButton = card.querySelector('[data-start]'), stopButton = card.querySelector('[data-stop]'), explainButton = card.querySelector('[data-explain]');
  const canvas = document.createElement('canvas'); canvas.width = canvas.height = 32;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  let measurement = null;
  function stop(message = 'Đã dừng đo.') {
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
  }
  async function start() {
    if (active || !window.isSecureContext || !navigator.mediaDevices?.getUserMedia || !context) {
      status.textContent = 'Thiết bị hoặc trình duyệt chưa hỗ trợ đo bằng camera trên HTTPS.'; return;
    }
    startButton.disabled = true; explainButton.hidden = true; measurement = null; result.textContent = '';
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
      video.srcObject = stream; video.hidden = false; await video.play();
      if (ticket !== generation || !card.isConnected || document.querySelector('#page-family')?.hidden) throw Error('Đã rời màn hình đo.');
      const session = { card, stream, frame: 0, samples: [], first: 0, lastFrame: 0, invalidSince: 0, started: performance.now(), stop };
      active = session; stopButton.hidden = false;
      status.textContent = 'Đặt ngón tay che kín camera và flash, giữ yên…';
      const frame = now => {
        if (active !== session) return;
        if (!card.isConnected || document.hidden || document.querySelector('#page-family')?.hidden) { stop('Đã tắt camera khi rời trang.'); return; }
        if (now - session.started > 50000) { stop('Hết thời gian. Hãy thử lại và giữ ngón tay yên.'); return; }
        session.frame = requestAnimationFrame(frame);
        if (now - session.lastFrame < 50 || video.readyState < 2) return;
        session.lastFrame = now;
        context.drawImage(video, 0, 0, 32, 32);
        const pixels = context.getImageData(4, 4, 24, 24).data;
        let red = 0, green = 0, blue = 0, covered = 0;
        for (let i = 0; i < pixels.length; i += 4) {
          const r = pixels[i], g = pixels[i + 1], b = pixels[i + 2];
          red += r; green += g; blue += b;
          if (r > 45 && r > g * 1.1 && r > b * 1.2) covered++;
        }
        if (covered < 400) {
          if (!session.invalidSince) session.invalidSince = now;
          if (now - session.invalidSince > 700) { session.samples = []; session.first = 0; }
          status.textContent = 'Hãy che kín cả camera và flash bằng một ngón tay, đừng ấn mạnh.';
          return;
        }
        session.invalidSince = 0;
        if (!session.first) session.first = now;
        session.samples.push({ t: now, r: red / 576, g: green / 576, b: blue / 576 });
        const elapsed = (now - session.first) / 1000;
        if (elapsed >= TARGET_SECONDS) {
          const signal = analyzePulse(session.samples);
          stop(signal ? 'Đã đo xong.' : 'Tín hiệu chưa đủ rõ. Giữ tay yên hơn và thử lại.');
          if (signal) { measurement = signal; result.textContent = `Nhịp mạch tham khảo: ${signal.bpm} lần/phút. Tín hiệu ${signal.quality >= .45 ? 'khá rõ' : 'vừa đủ rõ'}. Đây không phải kết quả SpO₂.`; explainButton.hidden = false; }
        } else if (Math.round(elapsed * 2) % 2 === 0) status.textContent = `Đang đọc tín hiệu mạch… ${Math.floor(elapsed)}/${TARGET_SECONDS} giây`;
      };
      session.frame = requestAnimationFrame(frame);
    } catch (error) {
      stream?.getTracks().forEach(track => track.stop());
      startButton.disabled = false; video.hidden = true; video.srcObject = null;
      status.textContent = error.name === 'NotAllowedError' ? 'Bạn chưa cho phép dùng camera.' : error.message || 'Không mở được camera.';
    }
  }
  startButton.onclick = () => void start();
  stopButton.onclick = () => stop();
  explainButton.onclick = async () => {
    if (!measurement) return;
    explainButton.disabled = true; status.textContent = 'Hiếu AI đang giải thích…';
    try { const answer = await post('/health/camera-pulse/explain', measurement); result.textContent += '\n' + answer.message; status.textContent = 'Đã có lời giải thích.'; }
    catch (error) { status.textContent = error.message; }
    finally { explainButton.disabled = false; }
  };
  return card;
}
