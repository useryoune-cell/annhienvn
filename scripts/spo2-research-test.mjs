import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { extractRgbFeatures, estimateRgbSpO2, spo2Feedback } from '../public/spo2-research.js';
import { findRgbEstimate } from '../public/camera-pulse.js';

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
const redFlat={};
assert.equal(extractRgbFeatures(samples.map(sample=>({...sample,r:170})),redFlat),null);
assert.equal(redFlat.reason,'r-flat');
const gapSample=samples.filter(sample=>sample.t<8000||sample.t>9000);
const gapReason={};
assert.equal(extractRgbFeatures(gapSample,gapReason),null);
assert.equal(gapReason.reason,'gaps');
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
const lateNoise=[];
for(let t=0;t<=35000;t+=100){const wave=Math.sin(2*Math.PI*75*t/60000);lateNoise.push({t,r:t<=18000?170+3*wave:170,g:80+2*wave,b:20});}
assert.equal(extractRgbFeatures(lateNoise),null,'last 16 seconds have no useful red pulse');
assert.ok(findRgbEstimate(lateNoise,model).value,'an earlier clear window should still provide the estimate');
assert.match(spo2Feedback(97),/oxy trong máu.*khoảng thường gặp.*theo dõi cùng nhịp mạch/i);
assert.match(spo2Feedback(89,'bà'),/89%.*thấp hơn.*Bà nên nghỉ rồi đo lại.*bà nên đi khám sớm.*115/);
console.log('PASS RGB extraction, red-green research model and captured-signal prediction');
