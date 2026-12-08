import { chromium } from '@playwright/test';
import { mkdirSync } from 'node:fs';

const folder = 'D:/Temp/hieu-spo2-research-visual-20261203';
mkdirSync(folder, { recursive: true });
const browser = await chromium.launch({ headless: true, executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe' });
for (const [width, height] of [[390, 844], [1440, 900]]) {
  const page = await browser.newPage({ viewport: { width, height } });
  await page.goto('http://127.0.0.1:3218/');
  await page.evaluate(async () => {
    const { mountCameraPulse } = await import('/camera-pulse.js');
    const { estimateRgbSpO2, spo2Feedback } = await import('/spo2-research.js');
    const model = await fetch('/spo2-research-model.json').then(response => response.json());
    document.body.innerHTML = '<main style="max-width:900px;margin:24px auto;padding:12px"></main>';
    const card = mountCameraPulse({ post: async () => ({}) });
    document.querySelector('main').append(card);
    const center = Object.fromEntries(model.features.map((name, index) => [name, model.center[index]]));
    const estimate = estimateRgbSpO2(center, model);
    card.querySelector('[data-results]').hidden = false;
    card.querySelector('[data-bpm]').textContent = '78';
    card.querySelector('.camera-pulse-result').textContent = 'Tín hiệu khá rõ. Nếu đo lúc ngồi nghỉ, số này nằm trong khoảng nhịp nghỉ thường gặp ở người lớn.';
    card.querySelector('[data-spo2-value]').textContent = String(estimate.percent);
    card.querySelector('[data-spo2-estimate]').textContent = spo2Feedback(estimate.percent);
  });
  const metrics = await page.evaluate(() => ({ width: innerWidth, scroll: document.documentElement.scrollWidth, resultCards: document.querySelectorAll('.camera-result-panel').length, spo2: document.querySelector('[data-spo2-value]').textContent }));
  if (metrics.scroll > metrics.width || metrics.resultCards !== 2 || !metrics.spo2) throw Error('Dual result view failed');
  await page.screenshot({ path: `${folder}/spo2-${width}x${height}.png`, fullPage: true });
  console.log(JSON.stringify({ viewport: `${width}x${height}`, ...metrics }));
  await page.close();
}
await browser.close();
