const assert = require('node:assert/strict');
const http = require('node:http');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const fs = require('node:fs/promises');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');

const assets = path.join(__dirname, '../app/assets');
const mime = { '.html': 'text/html', '.css': 'text/css', '.js': 'application/javascript', '.svg': 'image/svg+xml' };
const server = http.createServer(async (request, response) => {
  const name = request.url === '/' ? 'index.html' : request.url.slice(1);
  try {
    if (!/^[a-z]+\.(html|js|css|svg)$/.test(name)) throw new Error();
    response.setHeader('Content-Type', mime[path.extname(name)] + '; charset=utf-8');
    response.end(await fs.readFile(path.join(assets, name)));
  } catch { response.writeHead(404).end(); }
});

async function run() {
  const trialPage = process.env.WARDROBE_TRIAL_PAGE;
  if (!trialPage) await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const browser = await chromium.launch({ executablePath: process.env.BROWSER_PATH });
  try {
    const page = await browser.newPage({ viewport: { width: 393, height: 852 }, isMobile: true, deviceScaleFactor: 1, hasTouch: true });
    const errors = [];
    page.on('pageerror', error => errors.push(String(error)));
    page.on('dialog', nativeDialog => nativeDialog.accept());
    await page.goto(trialPage ? pathToFileURL(trialPage).href : 'http://127.0.0.1:' + server.address().port);
    const image = await page.evaluate(() => {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 16;
      const context = canvas.getContext('2d');
      context.fillStyle = '#aed18a';
      context.fillRect(0, 0, 16, 16);
      return canvas.toDataURL().split(',')[1];
    });
    const png = Buffer.from(image, 'base64');
    const action = (name, value) => page.locator((name === 'tab' ? '#nav ' : '') + '[data-action="' + name + '"]' +
      (value === undefined ? '' : '[data-value="' + value + '"]'));
    const currentDialog = page.locator('dialog[open]');
    const addItem = page.locator('#nav [data-action="add"]');
    const itemForm = currentDialog.locator('form[data-form="item"]');
    const field = name => currentDialog.locator('[name="' + name + '"]');
    const save = async () => {
      await currentDialog.getByRole('button', { name: '保存', exact: true }).click();
      await currentDialog.waitFor({ state: 'hidden' });
    };
    if (trialPage) {
      assert.equal(await page.locator('#header [data-action="add"]').count(), 0);
      await page.getByRole('heading', { name: /Today/ }).waitFor({ timeout: 5000 });
      await page.getByText('白色牛津衬衫').waitFor();
      assert.equal(await page.locator('.outfit-stage .look-piece').count(), 3);
      const demoPhotos = page.locator('.outfit-stage .demo-photo img');
      assert.equal(await demoPhotos.count(), 3);
      await page.waitForFunction(() => [...document.querySelectorAll('.outfit-stage img')]
        .every(image => image.complete && image.naturalWidth > 0));
      const topLayout = await page.evaluate(() => {
        const swap = document.querySelector('.outfit-controls button').getBoundingClientRect();
        const nav = document.querySelector('#nav').getBoundingClientRect();
        const camera = document.querySelector('.nav-capture').getBoundingClientRect();
        const steps = [...document.querySelectorAll('#nav button')];
        return { separation: nav.top - swap.bottom, offset: nav.x + nav.width / 2 - camera.x - camera.width / 2,
          entries: steps.length, cameraIndex: steps.indexOf(document.querySelector('.nav-capture')) };
      });
      assert.ok(topLayout.separation > 0);
      assert.ok(Math.abs(topLayout.offset) <= 2);
      assert.equal(topLayout.entries, 5);
      assert.equal(topLayout.cameraIndex, 2);
      assert.equal(await addItem.getAttribute('aria-label'), '添加衣物');
      await action('save-look').click();
      await field('name').fill('周一通勤');
      await save();
      assert.equal(await action('save-look').isDisabled(), true);
      await page.reload();
      await action('tab', 'saved').click();
      await page.getByRole('heading', { name: '我的搭配' }).waitFor();
      const saved = action('view-look').filter({ hasText: '周一通勤' });
      await saved.click();
      assert.equal(await currentDialog.locator('[data-action="detail"]').count(), 3);
      await action('rename-look').click();
      await field('name').fill('常用通勤套装');
      await save();
      await page.reload();
      await action('tab', 'saved').click();
      await page.getByText('常用通勤套装').waitFor();
      if (process.env.WARDROBE_SAVED_SCREENSHOT) {
        await page.screenshot({ path: process.env.WARDROBE_SAVED_SCREENSHOT });
      }
      await action('view-look').filter({ hasText: '常用通勤套装' }).click();
      await action('delete-look').click();
      await currentDialog.waitFor({ state: 'hidden' });
      await page.getByText('还没有保存的搭配').waitFor();
      await page.emulateMedia({ reducedMotion: 'no-preference' });
      await page.evaluate(() => {
        window.wardrobeTestAnimations = [];
        document.addEventListener('animationstart', event => window.wardrobeTestAnimations.push(event.animationName));
      });
      const waitForMotion = name => page.waitForFunction(animation => window.wardrobeTestAnimations.includes(animation), name, { timeout: 4000 });
      await action('tab', 'outfits').click();
      await waitForMotion('page-arrive');
      const before = await action('detail').evaluateAll(items => items.map(item => item.dataset.value));
      await action('shuffle').click();
      await waitForMotion('piece-arrive');
      const after = await action('detail').evaluateAll(items => items.map(item => item.dataset.value));
      assert.notDeepEqual(after, before);
      await addItem.click();
      await itemForm.waitFor();
      await waitForMotion('sheet-arrive');
      await currentDialog.getByRole('button', { name: '关闭' }).click();

      await page.emulateMedia({ reducedMotion: 'reduce' });
      await action('shuffle').click();
      const reduced = await action('detail').evaluateAll(items => items.map(item => item.dataset.value));
      assert.notDeepEqual(reduced, after);
      const pieceAnimations = await page.locator('.look-piece .thumb')
        .evaluateAll(pieces => pieces.map(piece => getComputedStyle(piece).animationName));
      assert.ok(pieceAnimations.length > 0 && pieceAnimations.every(name => name === 'none'), pieceAnimations.join(', '));
      await addItem.click();
      await itemForm.waitFor();
      const reducedSheet = await currentDialog.evaluate(dialog => {
        const rect = dialog.getBoundingClientRect();
        return { animation: getComputedStyle(dialog).animationName,
          fitsViewport: rect.top >= 0 && rect.bottom <= window.innerHeight && rect.right <= window.innerWidth,
          fitsPage: document.documentElement.scrollWidth === window.innerWidth };
      });
      assert.deepEqual(reducedSheet, { animation: 'none', fitsViewport: true, fitsPage: true });
      await currentDialog.getByRole('button', { name: '关闭' }).click();
      await page.emulateMedia({ reducedMotion: 'no-preference' });

      await action('add-scene').click();
      await field('name').fill('周末看展');
      await field('preset').selectOption('休闲');
      await save();
      assert.equal(await action('scene', '周末看展').getAttribute('aria-pressed'), 'true');
      await page.reload();
      await action('scene', '周末看展').waitFor();
      if (process.env.WARDROBE_TODAY_SCREENSHOT) {
        await page.screenshot({ path: process.env.WARDROBE_TODAY_SCREENSHOT });
      }
      await action('tab', 'closet').click();
      const sidebar = page.locator('.wardrobe-sidebar');
      const gallery = page.locator('.wardrobe-gallery');
      const assetSummary = page.locator('.wardrobe-assets');
      const demoTotal = assetSummary.getByText('¥1,497.42', { exact: true });
      await demoTotal.waitFor();
      const summary = await assetSummary.innerText();
      assert.match(summary, /衣橱资产/);
      assert.match(summary, /实付合计/);
      assert.match(summary, /3\s*件已录价/);
      assert.match(summary, /5\s*件未录价/);
      const unpriced = gallery.getByRole('button', { name: /白色牛津衬衫/ });
      await unpriced.getByText('未填价格', { exact: true }).waitFor();
      await sidebar.waitFor();
      await action('toggle-categories').click();
      await sidebar.waitFor({ state: 'hidden' });
      assert.equal(await gallery.evaluate(element => getComputedStyle(element).display), 'grid');
      await demoTotal.waitFor();
      await action('toggle-categories').click();
      await sidebar.waitFor();
      await action('category', 'shoes').click();
      assert.equal(await action('category', 'shoes').getAttribute('aria-label'), '鞋子 3 件');
      await action('subcategory', '皮鞋').click();
      const loafer = action('detail').filter({ hasText: '棕色乐福鞋' });
      assert.equal(await action('detail').count(), 1);
      const loaferPrice = loafer.locator('.item-price');
      assert.match(await loaferPrice.innerText(), /¥168\.42(?!\d)/);
      assert.match([await loaferPrice.getAttribute('title'), await loafer.innerText()].join(' '), /实付价/);
      assert.match(await loafer.innerText(), /6 次.*28\.07/s);
      await loafer.click();
      await action('record-wear').click();
      await currentDialog.getByText('7 次', { exact: true }).waitFor();
      assert.match(await currentDialog.innerText(), /24\.06/);
      await currentDialog.getByRole('button', { name: '关闭' }).click();
      await action('subcategory', '').click();
      await page.locator('#season-filter').selectOption('夏季');
      assert.match(await action('detail').innerText(), /细带凉鞋/);
      await page.locator('#season-filter').selectOption('');
      await page.locator('#color-filter').selectOption('棕色');
      assert.match(await action('detail').innerText(), /棕色乐福鞋/);
      await page.locator('#color-filter').selectOption('');
      await page.locator('#wear-filter').selectOption('unworn');
      assert.match(await action('detail').innerText(), /白色运动鞋/);
      await page.locator('#wear-filter').selectOption('high');
      assert.match(await action('detail').innerText(), /细带凉鞋/);
      await demoTotal.waitFor();
      if (process.env.WARDROBE_CATEGORY_SCREENSHOT) {
        await page.locator('#wear-filter').selectOption('');
        await page.screenshot({ path: process.env.WARDROBE_CATEGORY_SCREENSHOT });
      }
      await page.reload();
      await action('tab', 'closet').click();
      assert.match(await loafer.innerText(), /7 次/);
      await addItem.click();
      await itemForm.waitFor();
      assert.ok(await currentDialog.getByRole('button', { name: '从相册选择', exact: true }).isVisible());
      assert.ok(await currentDialog.getByRole('button', { name: '拍照', exact: true }).isVisible());
      await field('name').fill('手动添加的绿背心');
      await field('season').selectOption('夏季');
      await field('color').selectOption('绿色');
      await field('spot').fill('书房衣柜');
      await save();
      const manual = action('detail').filter({ hasText: '手动添加的绿背心' });
      await manual.waitFor();
      assert.equal(await manual.locator('img:not([hidden])').count(), 0);
      await manual.click();
      await currentDialog.getByText('夏季', { exact: true }).waitFor();
      await currentDialog.getByText('绿色', { exact: true }).waitFor();
      await currentDialog.getByRole('button', { name: '关闭' }).click();
    } else {
      await action('demo').click();
    }
    await page.getByText('白色牛津衬衫').waitFor();
    await page.locator('#search').fill('羽绒 次卧顶层');
    assert.equal(await action('detail').count(), 0);
    await page.locator('#search').fill('羽绒 次卧');
    await page.getByText('黑色长款羽绒服').waitFor();
    assert.equal(await currentDialog.locator('[data-action="edit"]').count(), 0);
    await page.getByText('黑色长款羽绒服').click();
    assert.match(await currentDialog.innerText(), /次卧衣柜顶层/);
    await currentDialog.getByRole('button', { name: '关闭' }).click();

    if (trialPage) {
      await addItem.click();
      await itemForm.waitFor();
      const picker = page.waitForEvent('filechooser');
      await currentDialog.locator('[data-action="photo"]').click();
      await (await picker).setFiles(path.join(__dirname, '../web/demo/shirt.jpg'));
    } else {
      await page.locator('#header').getByRole('button', { name: '添加衣物' }).click();
    }
    await field('name').fill('实测半身裙');
    await field('category').selectOption('bottom');
    if (trialPage) {
      await field('subcategory').selectOption('半身裙');
      await field('price').fill('399.00');
      await field('wearCount').fill('20');
    }
    await field('season').selectOption('秋季');
    await field('bought').fill('2024-02-29');
    await field('link').fill('https://example.com/skirt?order=123');
    if (!trialPage) await currentDialog.locator('#photo').setInputFiles({ name: 'sample.png', mimeType: 'image/png', buffer: png });
    await currentDialog.locator('#photo-preview:not([hidden])').waitFor();
    if (trialPage) {
      await currentDialog.locator('#photo-preview.cutout-preview').waitFor({ timeout: 20000 });
      const alpha = await currentDialog.locator('#photo-preview').evaluate(async image => {
        await image.decode();
        const canvas = document.createElement('canvas');
        canvas.width = image.naturalWidth;
        canvas.height = image.naturalHeight;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(image, 0, 0);
        const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
        let transparent = 0;
        let opaque = 0;
        for (let i = 3; i < pixels.length; i += 4) {
          transparent += Number(pixels[i] === 0);
          opaque += Number(pixels[i] > 240);
        }
        return { transparent, opaque };
      });
      assert.ok(alpha.transparent > 100 && alpha.opaque > 100, JSON.stringify(alpha));
      await action('photo-original').click();
      assert.equal(await action('photo-original').getAttribute('aria-pressed'), 'true');
      await action('photo-cutout').click();
      assert.equal(await action('photo-cutout').getAttribute('aria-pressed'), 'true');
      if (process.env.WARDROBE_CUTOUT_SCREENSHOT) {
        await page.screenshot({ path: process.env.WARDROBE_CUTOUT_SCREENSHOT });
      }
    }
    await save();
    await page.reload();
    if (trialPage) {
      await action('tab', 'closet').click();
      await page.locator('.wardrobe-assets').getByText('¥1,896.42', { exact: true }).waitFor();
    }
    const added = action('detail').filter({ hasText: '实测半身裙' });
    await added.locator('img:not([hidden])').waitFor();
    await added.click();
    assert.match(await currentDialog.innerText(), /2024-02-29/);
    assert.equal(await currentDialog.getByRole('link').getAttribute('href'), 'https://example.com/skirt?order=123');
    if (trialPage) assert.match(await currentDialog.innerText(), /半身裙.*20 次.*19\.95/s);
    await currentDialog.getByRole('button', { name: '关闭' }).click();

    await action('tab', 'organize').click();
    await page.locator('#main').getByText('实测半身裙').click();
    await action('tab', 'closet').click();
    await added.click();
    await action('edit').click();
    await field('spot').fill('主卧衣柜 挂杆');
    await save();
    await action('tab', 'organize').click();
    await page.getByText('米色针织衫').click();
    assert.equal((await action('move').innerText()).trim(), '移动所选 (1)');
    await action('move').click();
    const boxes = await field('boxId').locator('option').all();
    await field('boxId').selectOption(await boxes[1].getAttribute('value'));
    await save();
    assert.match(await page.locator('main').innerText(), /没有待归位的衣物/);
    await action('tab', 'closet').click();
    assert.match(await added.innerText(), /主卧衣柜 挂杆/);
    assert.match(await page.getByRole('button', { name: /米色针织衫/ }).innerText(), /冬衣箱/);
    if (process.env.WARDROBE_SCREENSHOT) await page.screenshot({ path: process.env.WARDROBE_SCREENSHOT });
    await action('tab', 'outfits').click();
    await action('scene', '保暖').click();
    if (trialPage) {
      await page.getByRole('button', { name: '黑色长款羽绒服', exact: true }).waitFor();
    } else {
      await page.getByText('黑色长款羽绒服').waitFor();
    }
    await action('shuffle').click();
    assert.ok(await action('detail').count() >= 3);
    await page.setViewportSize({ width: 320, height: 720 });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 320);
    await page.setViewportSize({ width: 1024, height: 768 });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 1024);
    if (trialPage) {
      await action('tab', 'closet').click();
      const layout = await page.evaluate(() => {
        const bounds = selector => document.querySelector(selector).getBoundingClientRect();
        return {
          width: bounds('.shell').width,
          shellBottom: bounds('.shell').bottom,
          navBottom: bounds('#nav').bottom,
          columns: getComputedStyle(document.querySelector('.wardrobe-gallery')).gridTemplateColumns.split(' ').length
        };
      });
      assert.equal(layout.width, 414);
      assert.ok(layout.shellBottom - layout.navBottom >= 8 && layout.shellBottom - layout.navBottom <= 20);
      assert.equal(layout.columns, 2);
      await addItem.click();
      await currentDialog.evaluate(dialog => Promise.all(dialog.getAnimations().map(animation => animation.finished)));
      const sheet = await currentDialog.boundingBox();
      assert.ok(Math.abs(layout.shellBottom - (sheet.y + sheet.height)) <= 2);
      if (process.env.WARDROBE_DESKTOP_SCREENSHOT) {
        await page.screenshot({ path: process.env.WARDROBE_DESKTOP_SCREENSHOT });
      }
      await currentDialog.getByRole('button', { name: '关闭' }).click();
      await action('tab', 'outfits').click();
      await action('save-look').click();
      await field('name').fill('需要备份的常用搭配');
      await save();
      await action('tab', 'organize').click();
      await action('backup').click();
      const exported = page.waitForEvent('download');
      await action('export-backup').click();
      const download = await exported;
      assert.match(download.suggestedFilename(), /随身衣橱备份.*\.json$/);
      const buffer = await fs.readFile(await download.path());
      const content = JSON.parse(buffer);
      const item = content.state.items.find(entry => entry.name === '实测半身裙');
      assert.ok(item);
      const images = content.photos.find(photo => photo.id === item.id);
      assert.equal(images.original.type, 'image/jpeg');
      assert.equal(images.cutout.type, 'image/png');
      assert.ok(content.state.savedLooks.some(look => look.name === '需要备份的常用搭配'));
      assert.ok(content.state.outfitScenes.some(scene => scene.name === '周末看展'));

      const restored = await browser.newPage({ viewport: { width: 393, height: 852 } });
      await restored.addInitScript(() => {
        if (location.protocol === 'file:') localStorage.setItem('pocket-wardrobe-example-loaded', 'yes');
      });
      await restored.goto(pathToFileURL(trialPage).href);
      const restoreTab = name => restored.locator('#nav [data-value="' + name + '"]');
      await restoreTab('organize').click();
      await restored.getByRole('button', { name: '数据备份' }).click();
      const input = restored.locator('#backup-file');
      const upload = { name: '备份.json', mimeType: 'application/json', buffer };
      await input.setInputFiles(upload);
      await restored.getByText(/已导入 \d+ 件衣物/).waitFor();
      await input.setInputFiles(upload);
      await restored.getByText(/已导入 0 件衣物/).waitFor();
      await restored.reload();
      await restoreTab('closet').click();
      await restored.locator('.wardrobe-assets').getByText('¥1,896.42', { exact: true }).waitFor();
      await restored.locator('[data-action="detail"]').filter({ hasText: '实测半身裙' }).locator('img:not([hidden])').waitFor();
      await restoreTab('saved').click();
      await restored.getByText('需要备份的常用搭配').waitFor();
      await restored.close();
    }
    assert.deepEqual(errors, []);
    console.log('通过：照片、日期、链接、重开、按位置搜索、批量移动、搭配及移动/桌面宽度');
  } finally {
    await browser.close();
  }
}

run().catch(error => {
  console.error(error);
  process.exitCode = 1;
}).finally(() => server.close());
