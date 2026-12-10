// RGB features for paired research samples. A phone camera does not provide the
// calibrated red and infrared wavelengths required by a pulse oximeter.
const CHANNELS = ['r', 'g', 'b'];

export function extractRgbFeatures(samples, diagnostics = null) {
  const fail = reason => { if (diagnostics) diagnostics.reason = reason; return null; };
  if (!Array.isArray(samples) || samples.length < 120) return fail('short');
  const end = samples.at(-1).t;
  const recent = samples.filter(sample => sample.t >= end - 16000);
  if (recent.length < 120 || end - recent[0].t < 15000) return fail('short');
  if (recent.some((sample, index) => index && sample.t - recent[index - 1].t > 400)) return fail('gaps');
  const values = Object.fromEntries(CHANNELS.map(channel => [channel, []]));
  let position = 0;
  for (let time = recent[0].t; time <= end; time += 40) {
    while (position + 1 < recent.length - 1 && recent[position + 1].t < time) position++;
    const a = recent[position], b = recent[position + 1];
    const mix = Math.max(0, Math.min(1, (time - a.t) / Math.max(1, b.t - a.t)));
    for (const channel of CHANNELS) {
      if (!Number.isFinite(a[channel]) || !Number.isFinite(b[channel])) return fail('invalid');
      values[channel].push(a[channel] + (b[channel] - a[channel]) * mix);
    }
  }
  const n = values.r.length;
  if (n < 375) return fail('short');
  const dc = {}, ac = {}, wave = {};
  for (const channel of CHANNELS) {
    const signal = values[channel];
    dc[channel] = signal.reduce((sum, value) => sum + value, 0) / n;
    if (channel !== 'b' && (dc[channel] < 8 || dc[channel] > 245)) return fail(dc[channel] > 245 ? `${channel}-bright` : `${channel}-dark`);
    wave[channel] = signal.map((value, index) => {
      const from = Math.max(0, index - 12), to = Math.min(n, index + 13);
      let baseline = 0;
      for (let i = from; i < to; i++) baseline += signal[i];
      return value - baseline / (to - from);
    });
    ac[channel] = Math.sqrt(wave[channel].reduce((sum, value) => sum + value * value, 0) / n);
    if (channel !== 'b' && (ac[channel] < .06 || ac[channel] > 30)) return fail(ac[channel] < .06 ? `${channel}-flat` : `${channel}-unstable`);
  }
  const normalized = Object.fromEntries(CHANNELS.map(channel => [channel, dc[channel] > 0 ? Math.min(100, ac[channel] / dc[channel]) : 0]));
  const correlation = wave.r.reduce((sum, value, index) => sum + value * wave.g[index], 0) / (n * ac.r * ac.g);
  if (Math.abs(correlation) < .35) return fail('desync');
  const features = {
    redAcDc: normalized.r,
    greenAcDc: normalized.g,
    blueAcDc: normalized.b,
    redGreenRatio: normalized.r / normalized.g,
    redGreenCorrelation: Math.abs(correlation),
  };
  if (Object.values(features).some(value => !Number.isFinite(value) || value < 0 || value > 100)) return fail('invalid');
  return Object.fromEntries(Object.entries(features).map(([key, value]) => [key, Number(value.toFixed(6))]));
}

export function rgbSignalChart(samples) {
  const end = samples.at(-1).t;
  const recent = samples.filter(sample => sample.t >= end - 16000);
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 400 166');
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', 'Dao động tín hiệu màu đỏ, xanh lá và xanh dương trong 16 giây cuối; mỗi kênh được chuẩn hóa riêng.');
  const add = (tag, attrs, text = '') => {
    const item = document.createElementNS(ns, tag);
    for (const [name, value] of Object.entries(attrs)) item.setAttribute(name, value);
    if (text) item.textContent = text;
    svg.append(item);
  };
  const channels = [
    ['r', '#cf4c56', 30, 'R'],
    ['g', '#269168', 79, 'G'],
    ['b', '#1769d2', 128, 'B'],
  ];
  channels.forEach(([channel, color, baseline, label]) => {
    const values = recent.map(sample => sample[channel]);
    const average = values.reduce((sum, value) => sum + value, 0) / values.length;
    const deviation = Math.max(.01, Math.sqrt(values.reduce((sum, value) => sum + (value - average) ** 2, 0) / values.length));
    add('line', {x1: 28, x2: 390, y1: baseline, y2: baseline, stroke: '#dce7f5', 'stroke-dasharray': '3 4'});
    const selected = recent.filter((_, index) => index % Math.max(1, Math.floor(recent.length / 90)) === 0);
    const path = selected.map((sample, index) => {
      const x = 30 + (sample.t - recent[0].t) / Math.max(1, end - recent[0].t) * 358;
      const y = baseline - Math.max(-2, Math.min(2, (sample[channel] - average) / deviation)) * 8;
      return `${index ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`;
    }).join(' ');
    add('path', {d: path, fill: 'none', stroke: color, 'stroke-width': 1.7, 'stroke-linecap': 'round'});
    add('text', {x: 7, y: baseline + 4, fill: color, 'font-size': 13, 'font-weight': 700}, label);
  });
  add('text', {x: 30, y: 160, fill: '#536987', 'font-size': 11}, '0 giây');
  add('text', {x: 388, y: 160, fill: '#536987', 'font-size': 11, 'text-anchor': 'end'}, '16 giây');
  return svg;
}

export function estimateRgbSpO2(features, model) {
  const names = ['redAcDc', 'greenAcDc', 'redGreenRatio', 'redGreenCorrelation'];
  if (model?.status !== 'experimental_phone_only' || !Array.isArray(model.features)
      || names.some((name, index) => model.features[index] !== name)
      || model.features.length !== names.length
      || ![model.weights,model.min,model.max,model.center,model.scale].every(array=>Array.isArray(array))
      || model.weights.length !== names.length + 1
      || [model.min,model.max,model.center,model.scale].some(array=>array.length!==names.length)) return null;
  const values = names.map(name => features?.[name]);
  // Perfectly aligned red/green camera waves round to 1.0. The training
  // maximum is just below 1, so keep this physical boundary in range.
  if (Number.isFinite(values[3]) && values[3] <= 1 && values[3] > model.max[3]) values[3] = model.max[3];
  if (values.some((value, index) => !Number.isFinite(value)
      || value < model.min[index] || value > model.max[index])) return null;
  const estimate = model.weights[0] + values.reduce((sum, value, index) =>
    sum + model.weights[index + 1] * (value - model.center[index]) / model.scale[index], 0);
  if (!Number.isFinite(estimate) || estimate < 70 || estimate > 100) return null;
  return {percent: Math.round(estimate), heldOutMae: Math.round(model.validation.mae * 10) / 10};
}

export function spo2Feedback(percent, address = 'bạn') {
  const person = /^[\p{L}]{1,8}$/u.test(address) ? address.toLowerCase() : 'bạn';
  if (percent >= 95) return `Mức oxy trong máu ước tính ${percent}%, trong khoảng thường gặp khi nghỉ. ${person[0].toUpperCase() + person.slice(1)} có thể theo dõi cùng nhịp mạch.`;
  return `Mức oxy trong máu ước tính ${percent}%, thấp hơn khoảng thường gặp. ${person[0].toUpperCase() + person.slice(1)} nên nghỉ rồi đo lại. Nếu vẫn thấp, ${person} nên đi khám sớm. Nếu khó thở nhiều hoặc đau ngực, hãy gọi cấp cứu 115.`;
}
