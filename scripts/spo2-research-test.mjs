import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { extractRgbFeatures, estimateRgbSpO2, spo2Feedback } from '../public/spo2-research.js';

const samples = [];
for (let t = 0; t <= 20000; t += 50) {
  const wave = Math.sin(2 * Math.PI * 75 * t / 60000);
  samples.push({t, r: 170 + 3 * wave, g: 80 + 2 * wave, b: 20});
}
const features = extractRgbFeatures(samples);
assert.ok(features);
assert.ok(extractRgbFeatures(samples.filter((_,index)=>index%2===0)), 'RGB extraction should accept a 10 fps camera');
assert.ok(features.redAcDc > 0 && features.greenAcDc > 0);
assert.ok(features.redGreenRatio > 0 && features.redGreenCorrelation > .9);
assert.equal(features.blueAcDc, 0);
assert.ok(extractRgbFeatures(samples.map(sample=>({...sample,b:0}))));
assert.equal(extractRgbFeatures(samples.slice(0, 100)), null);
assert.equal(extractRgbFeatures(samples.map(({t}) => ({t, r: 170, g: 80, b: 20}))), null);
const model = JSON.parse(readFileSync(new URL('../public/spo2-research-model.json', import.meta.url)));
assert.deepEqual(model.features,['redAcDc','greenAcDc','redGreenRatio','redGreenCorrelation']);
const center = Object.fromEntries(model.features.map((name, index) => [name, model.center[index]]));
assert.equal(estimateRgbSpO2(center, model).percent, 88);
assert.equal(estimateRgbSpO2({...center, redAcDc: 1}, model), null);
assert.equal(estimateRgbSpO2({...center, blueAcDc: 0}, model).percent,88);
assert.ok(estimateRgbSpO2({...center, redGreenCorrelation: 1}, model), 'perfectly correlated RGB waves must remain measurable');
const captured={redAcDc:.0102,greenAcDc:.0303,blueAcDc:.0381,redGreenRatio:.0102/.0303,redGreenCorrelation:.75};
for(const correlation of [.36,.5,.75,.99]){
 const percent=estimateRgbSpO2({...captured,redGreenCorrelation:correlation},model)?.percent;
 assert.ok(percent>=80&&percent<=95,`captured signal at correlation ${correlation}: ${percent}`);
}
assert.ok(model.validation.mae > 6 && model.validation.mae < 7 && model.participants === 6);
assert.match(spo2Feedback(97),/oxy trong máu.*khoảng thường gặp.*theo dõi cùng nhịp mạch/i);
assert.match(spo2Feedback(89,'bà'),/89%.*thấp hơn.*Bà nên nghỉ rồi đo lại.*bà nên đi khám sớm.*115/);
console.log('PASS RGB extraction, red-green research model and captured-signal prediction');
