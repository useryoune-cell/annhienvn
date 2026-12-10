import assert from 'node:assert/strict';
import { chromium } from '@playwright/test';
import { testFamily } from './test-session.mjs';
import { mkdirSync } from 'node:fs';

const base = process.env.TEST_URL || 'http://127.0.0.1:3218';
const browser = await chromium.launch({ headless: true, executablePath: process.env.TEST_CHROMIUM,
  args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
mkdirSync('artifacts/pillars', { recursive: true });
try {
  for (const width of [390, 1440]) {
    const context = await browser.newContext({ viewport: { width, height: 844 }, permissions: ['microphone'] });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await testFamily(context, base);
    await page.goto(base);
    await page.locator('#app-shell').waitFor({ state: 'visible' });
    assert.equal(await page.locator('.feature-grid .feature-card').count(), 4);
    assert.equal(await page.locator('.mobile-nav').isVisible(), false);
    assert.equal(await page.locator('#cough-start').isVisible(), false);
    assert.equal(await page.locator('#voice-share-health').isChecked(), false);
    const family = await context.request.get(base + '/api/family').then(response => response.json());
    const contact = { contacts: [{ memberId: family.member.id, phone: '0901234567' }] };
    assert.equal((await context.request.put(base + '/api/emergency/contacts', { data: contact })).status(), 200);
    await page.locator('#home-emergency').click();
    await page.locator('#emergency-options a[href="tel:0901234567"]').waitFor();
    await page.locator('#emergency-close').click();
    await page.screenshot({ path: `artifacts/pillars/home-${width}.png`, fullPage: true });
    for (const mode of ['meals', 'companion', 'medicine', 'community', 'family']) {
      await page.goto(base + '/#' + mode);
      const section = ['meals', 'companion', 'medicine', 'community'].includes(mode) ? '#page-tool' : '#page-family';
      await page.locator(section).waitFor({ state: 'visible' });
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, `${width}/${mode} overflow`);
      if (mode === 'meals' && width === 390) {
        const sent = [];
        await page.route('**/api/chat', async route => {
          sent.push(route.request().postDataJSON());
          await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ message: { text: 'Đã nhận hai ảnh.' } }) });
        });
        const png = await page.evaluate(() => { const canvas = document.createElement('canvas'); canvas.width = canvas.height = 16; canvas.getContext('2d').fillRect(0, 0, 16, 16); return canvas.toDataURL('image/png').split(',')[1]; });
        const photo = { name: 'bua-an.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') };
        await page.locator('#meal-before').click();
        await page.locator('#camera-input').setInputFiles(photo);
        await page.locator('#attachment-preview .preview-image').waitFor();
        assert.equal(sent.length, 0, 'ảnh trước chưa tự gửi khi thiếu ảnh sau');
        await page.locator('#meal-after').click();
        await page.locator('#camera-input').setInputFiles(photo);
        await page.waitForFunction(() => document.querySelector('#attachment-preview').children.length === 0);
        assert.equal(sent.length, 1);
        assert.deepEqual(sent[0].images.map(image => image.kind), ['before', 'after']);
        await page.unroute('**/api/chat');
      }
      if (mode === 'community') {
        assert.equal(await page.locator('#community-feed').isVisible(), true);
        if (width === 390) {
          await page.locator('#community-words').click();
          await page.getByRole('button', { name: '■ Dừng ghi lời dặn' }).waitFor();
          await page.waitForTimeout(500);
          await page.locator('#community-words').click();
          await page.getByRole('button', { name: '🎙 Ghi lời dặn', exact: true }).waitFor();
          await page.locator('#community-record-status').filter({ hasText: 'Đã lưu bản ghi' }).waitFor({ timeout: 5000 });
        }
      }
      if (mode === 'family') {
        await page.locator('[data-family-tab=people]').click();
        assert.equal(await page.locator('#family-contacts').isVisible(), true);
        assert.equal(await page.locator('#emergency-saved').innerText().then(text => text.includes('0901234567')), true);
        await page.locator('[data-family-tab=measure]').click();
        assert.equal(await page.locator('.camera-pulse').isVisible(), true);
      }
      if (width === 390 || mode === 'community' || mode === 'family') await page.screenshot({ path: `artifacts/pillars/${mode}-${width}.png`, fullPage: true });
    }
    assert.deepEqual(errors, []);
    await context.close();
  }
  console.log('PASS: four pillars, navigation, family tabs and mobile layout');
} finally { await browser.close(); }
