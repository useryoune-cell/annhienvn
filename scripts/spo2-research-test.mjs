import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { extractRgbFeatures, estimateRgbSpO2 } from '../public/spo2-research.js';

const samples = [];
for (let t = 0; t <= 20000; t += 50) {
  const wave = Math.sin(2 * Math.PI * 75 * t / 60000);
  samples.push({t, r: 170 + 3 * wave, g: 80 + 2 * wave, b: 20});
}
const features = extractRgbFeatures(samples);
assert.ok(features);
assert.ok(features.redAcDc > 0 && features.greenAcDc > 0);
assert.ok(features.redGreenRatio > 0 && features.redGreenCorrelation > .9);
assert.equal(features.blueAcDc, 0);
assert.equal(extractRgbFeatures(samples.slice(0, 100)), null);
assert.equal(extractRgbFeatures(samples.map(({t}) => ({t, r: 170, g: 80, b: 20}))), null);
const model = JSON.parse(readFileSync(new URL('../public/spo2-research-model.json', import.meta.url)));
const center = Object.fromEntries(model.features.map((name, index) => [name, model.center[index]]));
assert.equal(estimateRgbSpO2(center, model).percent, 88);
assert.equal(estimateRgbSpO2({...center, redAcDc: 1}, model), null);
assert.equal(estimateRgbSpO2({...center, blueAcDc: 0}, model), null);
assert.ok(model.validation.mae > 6 && model.participants === 6);
console.log('PASS RGB feature extraction and quality rejection');
