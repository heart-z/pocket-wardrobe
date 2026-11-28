const test = require('node:test');
const assert = require('node:assert/strict');
const { categories, subcategories, wearGroups, wearMatches, wearCostCents, wardrobeAssets, garment, location, matches, move, removeLocation, outfit, seasonItems } =
  require('../app/assets/model.js');

test('衣橱实付总额按分累加，区分零元和未录入价格', () => {
  const items = [{ priceCents: 16842 }, { priceCents: 0 }, {}, { priceCents: null }, { priceCents: 39900 }];
  assert.deepEqual(wardrobeAssets(items), { totalCents: 56742, priced: 3 });
  assert.deepEqual(wardrobeAssets([{ priceCents: 0 }]), { totalCents: 0, priced: 1 });
  assert.deepEqual(wardrobeAssets([{ priceCents: null }, {}]), { totalCents: 0, priced: 0 });
});

test('保留购买日期、商品链接和自由输入的存放位置', () => {
  const item = garment({ name: '  黑色羽绒服 ', category: 'outer', color: '黑色',
    season: '冬季', bought: '2024-02-29', link: 'https://example.com/coats?id=2', spot: ' 顶层 ' });
  assert.equal(item.name, '黑色羽绒服');
  assert.equal(item.bought, '2024-02-29');
  assert.equal(item.link, 'https://example.com/coats?id=2');
  assert.equal(location(item, []), '顶层');
  assert.throws(() => garment({ name: '冬衣', bought: '2025-02-29' }), /日期/);
  assert.throws(() => garment({ name: '冬衣', link: 'javascript:alert(1)' }), /链接/);
});

test('搜索衣名、位置和箱名，并遵循品类筛选', () => {
  const boxes = [{ id: '1', name: '冬衣箱', place: '次卧顶层' }];
  const item = garment({ name: '羽绒服', category: 'outer', color: '黑色', boxId: '1', spot: '左边' });
  assert.equal(location(item, boxes), '次卧顶层 · 冬衣箱 · 左边');
  assert.ok(matches(item, boxes, '羽绒 顶层 冬衣箱', 'outer'));
  assert.equal(matches(item, boxes, '羽绒', 'shoes'), false);
  assert.equal(matches(item, boxes, '羽绒 地下室'), false);
  assert.equal(categories.outer.label, '外套');
});

test('批量归位只移动选中的衣物，取消收纳位置后保留衣物档案', () => {
  const first = garment({ id: 'a', name: '上衣', spot: '床上', bought: '2024-01-03' });
  const second = garment({ id: 'b', name: '裤子', spot: '抽屉' });
  const boxes = [{ id: '1', name: '冬衣箱', place: '次卧顶层' }];
  const updated = move([first, second], ['a'], '1', '靠门', boxes);
  assert.equal(location(updated[0], boxes), '次卧顶层 · 冬衣箱 · 靠门');
  assert.equal(updated[0].bought, first.bought);
  assert.equal(updated[1], second);
  assert.throws(() => move(updated, ['a'], 'missing', '', boxes), /收纳位置/);
  assert.equal(location(removeLocation(updated, '1')[0], []), '');
});

test('按季节整理只筛出该季衣服或漏填位置的衣服', () => {
  const summer = garment({ id: 'a', name: '短袖', season: '夏季', spot: '衣柜' });
  const winter = garment({ id: 'b', name: '羽绒服', season: '冬季' });
  assert.deepEqual(seasonItems([summer, winter], [], '未归位'), [winter]);
  assert.deepEqual(seasonItems([summer, winter], [], '夏季'), [summer]);
});

test('搭配使用衣橱里真实存在的互补品类，可换一组并识别衣物不足', () => {
  const items = [
    garment({ id: 'a', name: '白衬衫', category: 'top', color: '白色' }),
    garment({ id: 'b', name: '黑衬衫', category: 'top', color: '黑色' }),
    garment({ id: 'c', name: '西裤', category: 'bottom', color: '灰色' }),
    garment({ id: 'd', name: '外套', category: 'outer', color: '黑色', season: '冬季' }),
    garment({ id: 'e', name: '凉鞋', category: 'shoes', season: '夏季' }),
  ];
  const first = outfit(items, '保暖');
  assert.deepEqual(first.items.map(item => item.category), ['top', 'bottom', 'outer']);
  assert.notEqual(outfit(items, '保暖', 1).items[0].id, first.items[0].id);
  assert.equal(outfit(items.slice(0, 2), '通勤'), null);
  assert.equal(outfit([garment({ name: '连衣裙', category: 'dress' })], '休闲').items[0].category, 'dress');
});

test('一级品类各自保留有效的二级品类，旧记录可以留空', () => {
  assert.equal(categories.shoes.label, '鞋子');
  assert.equal(categories.other.label, '配饰');
  for (const label of ['运动鞋', '休闲鞋', '皮鞋', '凉鞋', '拖鞋', '靴子', '其他']) {
    assert.ok(subcategories.shoes.includes(label));
  }
  for (const [category, subcategory] of [['top', '衬衫'], ['bottom', '牛仔裤'],
    ['suit', '西装套装'], ['bag', '手提包'], ['jewelry', '项链']]) {
    const item = garment({ name: '单品', category, subcategory });
    assert.equal(item.category, category);
    assert.equal(item.subcategory, subcategory);
  }
  assert.equal(garment({ name: '旧衣物', category: 'top' }).subcategory, '');
  assert.equal(garment({ name: '单品', category: 'top', subcategory: '靴子' }).subcategory, '');
});

test('衣橱搜索和筛选可以匹配二级品类', () => {
  const item = { name: '春天买的', category: 'top', subcategory: '衬衫', color: '蓝色' };
  assert.ok(matches(item, [], '衬衫 蓝色', 'top', '衬衫'));
  assert.equal(matches(item, [], '', 'top', 'T恤'), false);
  assert.equal(matches(item, [], '', 'bottom', '衬衫'), false);
  assert.ok(matches({ name: '旧衣物', category: 'top' }, [], '', 'top', ''));
});

test('价格按整数分存储并区分未录入与零元', () => {
  assert.equal(garment({ name: '单品', price: ' 19.09 ' }).priceCents, 1909);
  assert.equal(garment({ name: '单品', price: '0' }).priceCents, 0);
  assert.equal(garment({ name: '单品', price: '999999.99' }).priceCents, 99999999);
  assert.equal(garment({ name: '单品' }).priceCents, null);
  assert.equal(garment({ name: '单品', priceCents: 150 }).priceCents, 150);
  assert.equal(garment({ name: '单品', price: '', priceCents: 150 }).priceCents, null);
  for (const price of ['-1', '1.001', '1e2', '1000000']) {
    assert.throws(() => garment({ name: '单品', price }), /价格/);
  }
  assert.throws(() => garment({ name: '单品', priceCents: 0.5 }), /价格/);
});

test('穿着次数允许从零到上限的整数，并区分未记录', () => {
  assert.equal(garment({ name: '单品', wearCount: ' 0 ' }).wearCount, 0);
  assert.equal(garment({ name: '单品', wearCount: 999999 }).wearCount, 999999);
  assert.equal(garment({ name: '单品' }).wearCount, null);
  assert.equal(garment({ name: '单品', wearCount: '' }).wearCount, null);
  for (const wearCount of ['-1', '1.5', '1e2', '1000000']) {
    assert.throws(() => garment({ name: '单品', wearCount }), /穿着次数/);
  }
});

test('按穿着次数筛选时，旧记录、零次和各区间边界各自归组', () => {
  assert.deepEqual(Object.keys(wearGroups), ['unknown', 'unworn', 'low', 'medium', 'high']);
  for (const [wearCount, expected] of [[undefined, 'unknown'], [null, 'unknown'], [0, 'unworn'],
    [1, 'low'], [5, 'low'], [6, 'medium'], [20, 'medium'], [21, 'high']]) {
    const item = { wearCount };
    assert.deepEqual(Object.keys(wearGroups).filter(group => wearMatches(item, group)), [expected]);
    assert.ok(wearMatches(item, ''));
  }
});

test('单次成本四舍五入到分，缺少价格或有效次数时无结果', () => {
  assert.equal(wearCostCents({ priceCents: 100, wearCount: 3 }), 33);
  assert.equal(wearCostCents({ priceCents: 201, wearCount: 2 }), 101);
  assert.equal(wearCostCents({ priceCents: 0, wearCount: 1 }), 0);
  assert.equal(wearCostCents({ priceCents: 100, wearCount: 0 }), null);
  assert.equal(wearCostCents({ priceCents: 100 }), null);
  assert.equal(wearCostCents({ wearCount: 1 }), null);
  assert.equal(wearCostCents({ priceCents: null, wearCount: 1 }), null);
});

test('套装可单独作为搭配主体，并给出对应理由', () => {
  const suit = garment({ id: 'set', name: '深蓝西装', category: 'suit', subcategory: '西装套装' });
  const shoe = garment({ id: 'shoe', name: '黑色皮鞋', category: 'shoes' });
  const suggestion = outfit([suit, shoe], '通勤');
  assert.deepEqual(suggestion?.items.map(item => item.id), ['set', 'shoe']);
  assert.match(suggestion.reason, /套装/);
});
