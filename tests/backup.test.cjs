const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const test = require('node:test');
const { runInNewContext } = require('node:vm');
const path = require('node:path');
const Wardrobe = require('../app/assets/model.js');

const script = path.join(__dirname, '../web/backup.js');
const pngData = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/akUAAAAASUVORK5CYII=';
const picture = { type: 'image/png', data: pngData };
const item = (id, extra) => Wardrobe.garment({ id, name: id, category: 'top', ...extra });
const file = (state, photos = []) => new Blob([JSON.stringify({ format: 'pocket-wardrobe', version: 1, state, photos })]);

function setup(state, photos = new Map()) {
  const storage = {
    snapshot: async () => ({ state, photos }),
    mergeBackup: async merge => {
      const result = merge(state);
      state = result.state;
      for (const [id, photo] of result.photos) photos.set(id, photo);
      return result;
    }
  };
  const window = { Wardrobe, WardrobeStorage: storage };
  runInNewContext(readFileSync(script, 'utf8'), { window, Blob, atob, btoa });
  return { backup: window.wardrobeBackup, storage };
}

test('导出旧照片并导入双版本照片，保留收纳和搭配引用', async () => {
  const state = {
    items: [item('旧上衣', { boxId: 'box', priceCents: 123 }), item('新上衣', { boxId: 'box', priceCents: 0 })],
    boxes: [{ id: 'box', name: '衣柜', place: '主卧' }],
    outfitScenes: [{ name: '看展', preset: '休闲' }],
    savedLooks: [{ id: 'look', name: '周末', scene: '看展', itemIds: ['旧上衣', '新上衣'] }]
  };
  const blob = new Blob([Buffer.from(pngData, 'base64')], { type: 'image/png' });
  const source = setup(state, new Map([['旧上衣', blob], ['新上衣', { original: blob, cutout: blob, useCutout: true }]]));
  const exported = await source.backup.exportFile();
  assert.equal(exported.type, 'application/json');
  assert.equal(JSON.parse(await exported.text()).photos[0].original.data, pngData);

  const target = setup({ items: [item('旧上衣', { name: '本地已改名' })], boxes: [] });
  const result = await target.backup.importFile(exported);
  assert.equal(result.imported, 1);
  assert.equal(result.skipped, 1);
  assert.equal(result.state.items.find(entry => entry.id === '旧上衣').name, '本地已改名');
  const imported = result.state.items.find(entry => entry.id === '新上衣');
  assert.equal(imported.boxId, 'box');
  assert.equal(imported.priceCents, 0);
  assert.equal(JSON.stringify(result.state.savedLooks), JSON.stringify(state.savedLooks));
  assert.equal(JSON.stringify(result.state.outfitScenes), JSON.stringify(state.outfitScenes));
  const savedPhotos = (await target.storage.snapshot()).photos;
  assert.equal(savedPhotos.has('旧上衣'), false);
  assert.equal(savedPhotos.get('新上衣').useCutout, true);
  assert.equal(savedPhotos.get('新上衣').cutout.type, 'image/png');
  const duplicate = await target.backup.importFile(exported);
  assert.equal(duplicate.imported, 0);
  assert.equal(duplicate.skipped, 2);
  assert.equal(duplicate.state.boxes.length, 1);
  assert.equal(duplicate.state.savedLooks.length, 1);
});

test('非法照片和重复记录会在写入前拒绝文件', async () => {
  const { backup, storage } = setup({ items: [], boxes: [] });
  const photos = [{ id: '新上衣', original: { ...picture, type: 'image/webp' }, cutout: null, useCutout: false }];
  await assert.rejects(backup.importFile(file({ items: [item('新上衣')], boxes: [] }, photos)), /照片/);
  await assert.rejects(backup.importFile(file({ items: [item('新上衣'), item('新上衣')], boxes: [] })), /重复/);
  await assert.rejects(backup.importFile(new Blob(['{'])), /JSON/);
  assert.equal((await storage.snapshot()).state.items.length, 0);
});
