import assert from 'node:assert/strict';
import { analyzePulse, pulseFeedback } from '../public/camera-pulse.js';

for (const bpm of [60, 72, 95, 120]) {
  const samples = [];
  for (let t = 0; t <= 20000; t += 50) {
    const wave = Math.sin(2 * Math.PI * bpm * t / 60000);
    samples.push({ t, r: 170 + 3 * wave, g: 80 + 2 * wave, b: 20 });
  }
  assert.ok(Math.abs(analyzePulse(samples)?.bpm - bpm) <= 2, `Missed ${bpm} bpm`);
}

const slowFrames = Array.from({length: 201}, (_, i) => {
  const t = i * 100;
  const wave = Math.sin(2 * Math.PI * 72 * t / 60000);
  return {t, r: 170 + 3 * wave, g: 80 + 2 * wave, b: 20};
});
assert.ok(Math.abs(analyzePulse(slowFrames)?.bpm - 72) <= 2, 'Missed pulse with 10 fps camera');
const faintPulse = slowFrames.map(row => ({...row,r:170+(row.r-170)*.075,g:80+(row.g-80)*.075}));
assert.ok(Math.abs(analyzePulse(faintPulse)?.bpm - 72) <= 2, 'Missed faint periodic pulse');

const flat = Array.from({ length: 401 }, (_, i) => ({ t: i * 50, r: 170, g: 80, b: 20 }));
assert.equal(analyzePulse(flat), null);

let seed = 42;
const noise = Array.from({ length: 401 }, (_, i) => {
  seed = (1664525 * seed + 1013904223) >>> 0;
  return { t: i * 50, r: 170 + (seed / 4294967296 - .5) * 6, g: 80 + ((seed >>> 8) / 16777216 - .5) * 6, b: 20 };
});
assert.equal(analyzePulse(noise), null);
assert.match(pulseFeedback({bpm:86,quality:.47}),/trong khoảng nhịp nghỉ thường gặp/);
assert.match(pulseFeedback({bpm:120,quality:.4}),/nghỉ 5–10 phút rồi đo lại/);
console.log('PASS camera pulse synthetic rates and noise rejection');
