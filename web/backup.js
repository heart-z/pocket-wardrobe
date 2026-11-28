(() => {
  const format = 'pocket-wardrobe';
  const version = 1;
  const presets = ['通勤', '休闲', '保暖'];
  const { garment, categories } = window.Wardrobe;
  const storage = window.WardrobeStorage;
  const sceneKey = name => name.toLocaleLowerCase();

  function invalid(details) {
    return new Error('备份格式无效：' + details);
  }

  function string(value, label, limit, required = false) {
    if (value === undefined && !required) return '';
    if (typeof value !== 'string' || value.length > limit || (required && !value.trim())) throw invalid(label);
    return value;
  }

  function rows(value, label) {
    if (!Array.isArray(value) || value.some(row => !row || typeof row !== 'object' || Array.isArray(row))) throw invalid(label);
    return value;
  }

  function unique(records, key, label) {
    if (new Set(records.map(key)).size !== records.length) throw invalid(label + '有重复记录');
    return records;
  }

  function validateState(state) {
    if (!state || typeof state !== 'object' || Array.isArray(state)) throw invalid('缺少衣橱记录');
    const boxes = unique(rows(state.boxes, '收纳位置').map(box => ({
      id: string(box.id, '收纳位置编号', 128, true), name: string(box.name, '收纳位置名称', 60, true),
      place: string(box.place, '收纳地点', 100, true)
    })), box => box.id, '收纳位置');
    const items = unique(rows(state.items, '衣物').map(item => {
      const category = string(item.category, '衣物品类', 32, true);
      if (!Object.hasOwn(categories, category)) throw invalid('衣物品类');
      for (const value of [item.priceCents, item.wearCount]) {
        if (value != null && (!Number.isSafeInteger(value) || value < 0)) throw invalid('衣物价格或穿着次数');
      }
      if (item.updated !== undefined && (!Number.isSafeInteger(item.updated) || item.updated <= 0 || item.updated > 8640000000000000)) {
        throw invalid('衣物更新时间');
      }
      const fields = {
        id: string(item.id, '衣物编号', 128, true), name: string(item.name, '衣物名称', 80, true), category,
        subcategory: string(item.subcategory, '衣物二级品类', 32), color: string(item.color, '衣物颜色', 32),
        season: string(item.season, '衣物季节', 16), boxId: string(item.boxId, '衣物收纳位置', 128),
        spot: string(item.spot, '衣物具体位置', 100), bought: string(item.bought, '购买日期', 10),
        link: string(item.link, '商品链接', 8192), priceCents: item.priceCents, wearCount: item.wearCount, updated: item.updated
      };
      const example = string(item.examplePhoto, '示例照片', 32);
      if (example && !/^[a-z]+$/.test(example)) throw invalid('示例照片');
      try {
        const record = garment(fields);
        if (example) record.examplePhoto = example;
        return record;
      } catch (error) {
        throw invalid(error.message);
      }
    }), item => item.id, '衣物');
    const outfitScenes = unique(rows(state.outfitScenes ?? [], '搭配场景').map(scene => {
      if (!presets.includes(scene.preset)) throw invalid('搭配场景偏好');
      return { name: string(scene.name, '搭配场景名称', 16, true).trim(), preset: scene.preset };
    }), scene => sceneKey(scene.name), '搭配场景');
    const savedLooks = unique(rows(state.savedLooks ?? [], '已存搭配').map(look => {
      if (!Array.isArray(look.itemIds) || !look.itemIds.length) throw invalid('已存搭配的衣物清单');
      const itemIds = unique(look.itemIds.map(id => string(id, '搭配衣物编号', 128, true)), id => id, '搭配衣物');
      return { id: string(look.id, '搭配编号', 128, true), name: string(look.name, '搭配名称', 32, true),
        scene: string(look.scene, '搭配所属场景', 16, true), itemIds };
    }), look => look.id, '已存搭配');
    return { items, boxes, outfitScenes, savedLooks };
  }

  function imageType(type) {
    return type === 'image/jpg' ? 'image/jpeg' : type;
  }

  function decodePicture(value) {
    const type = imageType(value?.type);
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(type) || typeof value.data !== 'string') throw invalid('照片类型');
    let binary;
    try { binary = atob(value.data); } catch { throw invalid('照片编码'); }
    const signature = type === 'image/png' ? binary.startsWith('\x89PNG\r\n\x1a\n') :
      type === 'image/jpeg' ? binary.startsWith('\xff\xd8\xff') :
        binary.startsWith('RIFF') && binary.slice(8, 12) === 'WEBP';
    if (!signature) throw invalid('照片内容与类型不符');
    return new Blob([Uint8Array.from(binary, byte => byte.charCodeAt(0))], { type });
  }

  function decodePhotos(value, items) {
    const itemIds = new Set(items.map(item => item.id));
    const records = unique(rows(value, '照片').map(photo => {
      const id = string(photo.id, '照片关联衣物编号', 128, true);
      if (!itemIds.has(id) || typeof photo.useCutout !== 'boolean' || (photo.useCutout && !photo.cutout)) {
        throw invalid('照片关联记录');
      }
      return { id, original: decodePicture(photo.original), cutout: photo.cutout == null ? null : decodePicture(photo.cutout),
        useCutout: photo.useCutout };
    }), photo => photo.id, '照片');
    return new Map(records.map(({ id, ...photo }) => [id, photo]));
  }

  async function encodePicture(blob) {
    const bytes = new Uint8Array(await blob.arrayBuffer());
    let binary = '';
    for (let offset = 0; offset < bytes.length; offset += 32768) {
      binary += String.fromCharCode(...bytes.subarray(offset, offset + 32768));
    }
    return { type: imageType(blob.type), data: btoa(binary) };
  }

  async function exportFile() {
    const { state, photos } = await storage.snapshot();
    const encoded = [];
    for (const [id, value] of photos) {
      const photo = value instanceof Blob ? { original: value, cutout: null, useCutout: false } : value;
      encoded.push({ id, original: await encodePicture(photo.original),
        cutout: photo.cutout ? await encodePicture(photo.cutout) : null, useCutout: Boolean(photo.useCutout && photo.cutout) });
    }
    const { items, boxes, outfitScenes = [], savedLooks = [] } = state;
    const backup = { format, version, state: { items, boxes, outfitScenes, savedLooks }, photos: encoded };
    return new Blob([JSON.stringify(backup)], { type: 'application/json' });
  }

  function mergeById(current, incoming) {
    const used = new Set(current.map(record => record.id));
    return [...current, ...incoming.filter(record => !used.has(record.id))];
  }

  async function importFile(file) {
    let backup;
    try { backup = JSON.parse(await file.text()); } catch { throw invalid('无法解析 JSON'); }
    if (backup?.format !== format || backup.version !== version) throw invalid('不支持此文件或版本');
    const incoming = validateState(backup.state);
    const photos = decodePhotos(backup.photos, incoming.items);
    const { state, imported, skipped } = await storage.mergeBackup(local => {
      const existing = new Set(local.items.map(item => item.id));
      const boxes = mergeById(local.boxes, incoming.boxes);
      const boxIds = new Set(boxes.map(box => box.id));
      const items = incoming.items.filter(item => !existing.has(item.id)).map(item => ({
        ...item, boxId: boxIds.has(item.boxId) ? item.boxId : '', hasPhoto: photos.has(item.id)
      }));
      const outfitScenes = [...(local.outfitScenes ?? [])];
      const sceneNames = new Map([...presets, ...outfitScenes.map(scene => scene.name)].map(name => [sceneKey(name), name]));
      for (const scene of incoming.outfitScenes) {
        const key = sceneKey(scene.name);
        if (sceneNames.has(key)) continue;
        outfitScenes.push(scene);
        sceneNames.set(key, scene.name);
      }
      const looks = incoming.savedLooks.map(look => ({ ...look, scene: sceneNames.get(sceneKey(look.scene)) ?? look.scene }));
      return { state: { ...local, items: [...local.items, ...items], boxes, outfitScenes,
        savedLooks: mergeById(local.savedLooks ?? [], looks) },
        photos: items.filter(item => item.hasPhoto).map(item => [item.id, photos.get(item.id)]),
        imported: items.length, skipped: incoming.items.length - items.length };
    });
    return { state, imported, skipped };
  }

  window.wardrobeBackup = { exportFile, importFile };
})();
