(() => {
  const categories = {
    top: { label: '上衣', symbol: 'shirt' }, bottom: { label: '下装', symbol: 'pants' },
    outer: { label: '外套', symbol: 'shirt' }, dress: { label: '连衣裙', symbol: 'dress' },
    suit: { label: '套装', symbol: 'layers' }, shoes: { label: '鞋子', symbol: 'footprints' },
    bag: { label: '包包', symbol: 'archive' }, jewelry: { label: '首饰', symbol: 'tag' },
    other: { label: '配饰', symbol: 'tag' }
  };
  const subcategories = {
    top: ['T恤', '衬衫', '背心', '针织衫', '卫衣', '毛衣', '其他'],
    bottom: ['牛仔裤', '休闲裤', '西裤', '运动裤', '短裤', '半身裙', '其他'],
    outer: ['夹克', '西装外套', '风衣', '大衣', '羽绒服', '棉服', '其他'],
    dress: ['休闲连衣裙', '衬衫裙', '针织连衣裙', '礼服裙', '其他'],
    suit: ['西装套装', '休闲套装', '运动套装', '裙装套装', '其他'],
    shoes: ['运动鞋', '休闲鞋', '皮鞋', '凉鞋', '拖鞋', '靴子', '其他'],
    bag: ['手提包', '单肩包', '斜挎包', '双肩包', '托特包', '其他'],
    jewelry: ['项链', '耳饰', '戒指', '手链', '胸针', '其他'],
    other: ['帽子', '围巾', '腰带', '手表', '眼镜', '袜子', '其他']
  };
  const wearGroups = { unknown: '未记录', unworn: '0 次', low: '1–5 次', medium: '6–20 次', high: '21 次及以上' };
  const seasons = ['春季', '夏季', '秋季', '冬季', '四季'];
  const colors = {
    黑色: '#2b3031', 白色: '#fcfbf3', 灰色: '#a6a8a7', 米色: '#dfcfb3', 棕色: '#a67b60',
    蓝色: '#819ac2', 藏蓝: '#303e66', 绿色: '#83a18a', 红色: '#bd6460', 粉色: '#e2b5c2',
    黄色: '#e7cc7a', 紫色: '#a18cb4', 其他: '#cbccc9'
  };
  const text = value => String(value ?? '').trim();
  const maxPriceCents = 99999999;

  function optionalInteger(value, max, errorMessage) {
    const input = text(value);
    if (!input) return null;
    const integer = Number(input);
    if (!/^\d+$/.test(input) || integer > max) throw new Error(errorMessage);
    return integer;
  }

  function garmentPrice(price, priceCents) {
    const errorMessage = '价格须为 0 到 999999.99 元之间、最多两位小数的金额';
    if (price === undefined) return optionalInteger(priceCents, maxPriceCents, errorMessage);
    const input = text(price);
    if (!input) return null;
    if (!/^(?:\d+(?:\.\d{0,2})?|\.\d{1,2})$/.test(input)) throw new Error(errorMessage);
    const [yuan, fraction = ''] = input.split('.');
    const cents = Number(yuan) * 100 + Number(fraction.padEnd(2, '0'));
    if (cents > maxPriceCents) throw new Error(errorMessage);
    return cents;
  }

  function garment(fields) {
    const name = text(fields.name);
    const bought = text(fields.bought);
    let link = text(fields.link);
    if (!name) throw new Error('请输入衣物名称');
    if (bought) {
      const parsed = new Date(bought);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(bought) || !bought.slice(0, 4).match(/[1-9]/) ||
          Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== bought) {
        throw new Error('请输入有效的购买日期');
      }
    }
    if (link) {
      try {
        const parsed = new URL(link);
        if (!['https:', 'http:'].includes(parsed.protocol) || parsed.username || parsed.password) throw new Error();
        link = parsed.href;
      } catch {
        throw new Error('商品链接需以 http:// 或 https:// 开头');
      }
    }
    const category = Object.hasOwn(categories, fields.category) ? fields.category : 'other';
    const subcategory = text(fields.subcategory);
    return { id: fields.id || crypto.randomUUID(), name, category,
      subcategory: subcategories[category].includes(subcategory) ? subcategory : '',
      color: Object.hasOwn(colors, fields.color) ? fields.color : '',
      season: seasons.includes(fields.season) ? fields.season : '',
      boxId: text(fields.boxId), spot: text(fields.spot), bought, link,
      priceCents: garmentPrice(fields.price, fields.priceCents),
      wearCount: optionalInteger(fields.wearCount, 999999, '穿着次数须为 0 到 999999 之间的整数'),
      updated: fields.updated || Date.now() };
  }

  function wearMatches(item, key) {
    if (!key) return true;
    const { wearCount } = item;
    if (!Number.isSafeInteger(wearCount) || wearCount < 0) return key === 'unknown';
    if (wearCount === 0) return key === 'unworn';
    if (wearCount <= 5) return key === 'low';
    if (wearCount <= 20) return key === 'medium';
    return key === 'high';
  }

  function wearCostCents(item) {
    const { priceCents, wearCount } = item;
    if (!Number.isSafeInteger(priceCents) || priceCents < 0 || !Number.isSafeInteger(wearCount) || wearCount <= 0) return null;
    return Math.round(priceCents / wearCount);
  }

  function wardrobeAssets(items) {
    let totalCents = 0;
    let priced = 0;
    for (const { priceCents } of items) {
      if (Number.isSafeInteger(priceCents) && priceCents >= 0) {
        totalCents += priceCents;
        priced += 1;
      }
    }
    return { totalCents, priced };
  }

  function location(item, boxes) {
    const box = boxes.find(entry => entry.id === item.boxId);
    return [box?.place, box?.name, item.spot].filter(Boolean).join(' · ');
  }

  function matches(item, boxes, query, category, subcategory) {
    if (category && item.category !== category) return false;
    if (subcategory && item.subcategory !== subcategory) return false;
    const haystack = [item.name, item.color, item.season, categories[item.category]?.label, item.subcategory, location(item, boxes)]
      .join(' ').toLocaleLowerCase();
    return text(query).toLocaleLowerCase().split(/\s+/).every(word => haystack.includes(word));
  }

  function move(items, ids, boxId, spot, boxes) {
    if (boxId && !boxes.some(box => box.id === boxId)) throw new Error('这个收纳位置已经不存在');
    const selected = new Set(ids);
    return items.map(item => selected.has(item.id) ? { ...item, boxId, spot: text(spot), updated: Date.now() } : item);
  }

  function removeLocation(items, boxId) {
    return items.map(item => item.boxId === boxId ? { ...item, boxId: '', spot: '', updated: Date.now() } : item);
  }

  function seasonItems(items, boxes, filter) {
    if (filter === '未归位') return items.filter(item => !location(item, boxes));
    return items.filter(item => item.season === filter);
  }

  const neutral = new Set(['白色', '黑色', '灰色', '米色', '棕色', '藏蓝']);
  function outfit(items, scene, index = 0) {
    const available = scene === '保暖' ? items.filter(item => item.season !== '夏季') : items;
    const groups = Object.fromEntries(Object.keys(categories).map(category =>
      [category, available.filter(item => item.category === category)]));
    const bases = [...groups.dress, ...groups.suit].map(item => [item]);
    const tops = groups.top.length ? groups.top : scene === '保暖' ? [] : groups.outer;
    for (const top of tops) {
      for (const bottom of groups.bottom) bases.push([top, bottom]);
    }
    if (!bases.length) return null;
    const compatible = (first, second) => Boolean(first && second &&
      (first === second || neutral.has(first) || neutral.has(second)));
    const rank = base => Number(base.length === 2 && compatible(base[0].color, base[1].color)) +
      Number(scene === '通勤' && base.some(item => /衬衫|西裤|西装|乐福/.test(item.name)));
    bases.sort((first, second) => rank(second) - rank(first));
    const base = bases[index % bases.length];
    const extra = category => {
      const candidates = groups[category].filter(item => !base.includes(item));
      return candidates.find(item => base.some(piece => compatible(piece.color, item.color))) || candidates[0];
    };
    const outer = scene === '保暖' ? extra('outer') : undefined;
    const shoes = extra('shoes');
    const isSuit = base[0].category === 'suit';
    let reason;
    if (scene === '保暖') {
      const layering = outer ? '加一层外套，进到室内也方便穿脱。' : '衣橱里暂时缺少适合叠穿的外套。';
      reason = (isSuit ? '以一身套装为主。' : outer ? '' : '先搭一身内搭。') + layering;
    } else if (base.length === 1) {
      reason = isSuit ? '以一身套装为主，搭配简单的鞋履。' : '以一件裙装为主，搭配简单的鞋履。';
    } else {
      reason = compatible(base[0].color, base[1].color)
        ? '用相近色或中性色衔接，上下装更容易搭在一起。'
        : '上下装各保留一个颜色，可以搭一双中性色鞋来收住整体。';
    }
    return { items: [...base, outer, shoes].filter(Boolean), reason, alternatives: bases.length };
  }

  const api = {
    categories, subcategories, seasons, colors, wearGroups, wearMatches, wearCostCents, wardrobeAssets,
    garment, location, matches, move, removeLocation, outfit, seasonItems
  };
  if (typeof module === 'object') module.exports = api;
  else window.Wardrobe = api;
})();
