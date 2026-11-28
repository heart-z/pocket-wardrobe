(() => {
  if (!window.wardrobeReady) return;
  const { categories, subcategories, seasons, colors, garment, location, matches,
    wearGroups, wearMatches, wearCostCents, wardrobeAssets, move, removeLocation, outfit, seasonItems } = Wardrobe;
  const storage = WardrobeStorage;
  const header = document.querySelector('#header');
  const main = document.querySelector('#main');
  const nav = document.querySelector('#nav');
  const dialog = document.querySelector('#dialog');
  const toast = document.querySelector('#toast');
  const webTrial = document.body.classList.contains('web-trial');
  const tabs = webTrial
    ? { outfits: ['Today', 'layers'], closet: ['衣橱', 'shirt'], saved: ['搭配', 'tag'], organize: ['整理', 'archive'] }
    : { closet: ['衣橱', 'shirt'], outfits: ['搭配', 'layers'], organize: ['整理', 'archive'] };
  const scenePresets = ['通勤', '休闲', '保暖'];
  const surfaces = { 黑色: '#dedfdc', 白色: '#eeede2', 灰色: '#e7e9e7', 蓝色: '#e2e9f2', 藏蓝: '#e0e5f0',
    米色: '#f0e8d8', 棕色: '#ecdcd0', 绿色: '#e1eadb', 红色: '#f2dfde', 粉色: '#f1e3e7',
    黄色: '#f5efce', 紫色: '#eee5f0' };
  const selected = new Set();
  let state = { items: [], boxes: [] };
  let tab = webTrial ? 'outfits' : 'closet';
  let query = '';
  let category = '';
  let subcategory = '';
  let wearGroup = '';
  let closetSeason = '';
  let closetColor = '';
  let closetView = 'gallery';
  let categoriesOpen = true;
  let scene = '通勤';
  let outfitIndex = 0;
  let aiConfigured = false;
  let aiRequest = null;
  let aiReason = '';
  let filter = '未归位';
  let timer;
  let saving = false;
  let active = false;
  let mediaStream;
  let cameraRequest = 0;
  let photoJob = 0;

  const esc = value => String(value ?? '').replace(/[&<>"']/g, character =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]);
  const icon = (name, size = '') => '<svg class="icon ' + size + '" aria-hidden="true"><use href="icons.svg#' + name + '"></use></svg>';
  const action = (name, label, opts = {}) => '<button type="button" class="' + (opts.className || 'button') +
    '" data-action="' + name + '"' + (opts.value === undefined ? '' : ' data-value="' + esc(opts.value) + '"') +
    (opts.pressed === undefined ? '' : ' aria-pressed="' + opts.pressed + '"') + (opts.disabled ? ' disabled' : '') +
    (opts.label ? ' aria-label="' + esc(opts.label) + '" title="' + esc(opts.label) + '"' : '') + '>' +
    (opts.icon ? icon(opts.icon) : '') + esc(label) + '</button>';
  const options = (entries, current) => entries.map(([value, label]) => '<option value="' + esc(value) + '"' +
    (current === value ? ' selected' : '') + '>' + esc(label) + '</option>').join('');
  const boxOptions = value => options([['', '不选收纳位置'], ...state.boxes.map(box => [box.id, box.name + ' · ' + box.place])], value);
  const paired = values => values.map(value => [value, value]);
  const marked = item => location(item, state.boxes) || '未标位置';
  const date = value => new Intl.DateTimeFormat('zh-CN').format(value);
  const money = new Intl.NumberFormat('zh-CN', { style: 'currency', currency: 'CNY' });
  const wearLabel = item => Number.isInteger(item.wearCount) ? item.wearCount + ' 次' : '未记录';
  const today = new Intl.DateTimeFormat('zh-CN', { month: 'long', day: 'numeric', weekday: 'short' });
  const customScenes = () => state.outfitScenes || [];
  const savedLooks = () => state.savedLooks || [];
  const sceneNames = () => [...scenePresets, ...customScenes().map(entry => entry.name)];
  const currentOutfit = (index = outfitIndex) => outfit(state.items,
    customScenes().find(entry => entry.name === scene)?.preset || scene, index);
  const demoKeys = {
    白色牛津衬衫: 'shirt', 炭灰直筒西裤: 'trousers', 棕色乐福鞋: 'loafer', 蓝色牛仔裤: 'jeans',
    米色针织衫: 'knit', 黑色细带凉鞋: 'sandal', 白色运动鞋: 'sneaker', 黑色长款羽绒服: 'coat'
  };
  const legacyDemo = new Set();

  function showToast(message) {
    clearTimeout(timer);
    toast.textContent = message;
    toast.hidden = false;
    timer = setTimeout(() => { toast.hidden = true; }, 2400);
  }

  function imageMarkup(item, extraClass = '') {
    const example = item.examplePhoto || (legacyDemo.has(item.id) ? demoKeys[item.name] : '');
    const source = webTrial && !item.hasPhoto ? window.wardrobeDemoPhotos?.[example] : null;
    return '<div class="thumb ' + extraClass + (source ? ' demo-photo' : '') +
      '" style="--surface:' + (surfaces[item.color] || '#e5eddf') + '">' +
      (source ? '<img alt="" src="' + esc(source) + '">' : icon(categories[item.category]?.symbol || 'tag') +
        (item.hasPhoto ? '<img hidden alt="" data-photo="' + esc(item.id) + '">' : '')) + '</div>';
  }

  async function paintPhotos(root) {
    for (const image of root.querySelectorAll('img[data-photo]')) {
      const id = image.dataset.photo;
      storage.photo(id).then(blob => {
        if (!blob || !image.isConnected || image.dataset.photo !== id) return;
        const url = URL.createObjectURL(blob);
        const clear = () => URL.revokeObjectURL(url);
        image.addEventListener('load', () => {
          clear();
          if (!image.isConnected || image.dataset.photo !== id) return;
          image.hidden = false;
          if (image.parentElement.classList.contains('thumb')) image.parentElement.querySelector('svg')?.remove();
        }, { once: true });
        image.addEventListener('error', clear, { once: true });
        image.src = url;
      }).catch(() => {});
    }
  }

  function tile(item) {
    const cost = webTrial && tab === 'closet' ? wearCostCents(item) : null;
    const price = Number.isInteger(item.priceCents)
      ? '<span class="item-price" title="实付价">' + money.format(item.priceCents / 100) + '</span>'
      : '<span class="item-price unpriced">未填价格</span>';
    const stats = webTrial && tab === 'closet' ? '<span class="item-stats"><span>' +
      esc(wearLabel(item)) + '</span>' + (cost === null ? '' : '<span>' + money.format(cost / 100) + '/次</span>') + '</span>' : '';
    return '<button type="button" class="item" data-action="detail" data-value="' + esc(item.id) + '">' +
      imageMarkup(item) + '<span class="caption"><strong>' + esc(item.name) + '</strong>' +
      (webTrial && tab === 'closet' ? price : '') + '<small>' +
      icon('map-pin', 'small') + '<span>' + esc(marked(item)) + '</span></small>' + stats + '</span></button>';
  }

  function wardrobeRow(item) {
    const cost = wearCostCents(item);
    const metric = (name, value, kind = '') => '<span class="wardrobe-metric ' + kind +
      '"><span>' + name + '</span><strong>' + esc(value) + '</strong></span>';
    return '<button type="button" class="wardrobe-row" data-action="detail" data-value="' + esc(item.id) + '">' +
      imageMarkup(item, 'wardrobe-thumb') + '<span class="wardrobe-copy"><strong class="wardrobe-name">' +
      esc(item.name) + '</strong><span class="wardrobe-spot">' + icon('map-pin', 'small') +
      '<span>' + esc(marked(item)) + '</span></span><span class="wardrobe-metrics">' +
      metric('穿着次数', wearLabel(item)) +
      (cost === null ? '' : metric('单次成本', money.format(cost / 100) + '/次', 'wear-cost')) +
      (Number.isInteger(item.priceCents) ? metric('实付价', money.format(item.priceCents / 100)) : '') +
      '</span></span></button>';
  }

  function outfitBoard(suggestion) {
    const positions = { top: 'upper', bottom: 'lower', outer: 'layer', dress: 'full', suit: 'full', shoes: 'footwear' };
    const pieces = suggestion.items;
    const layout = pieces.some(piece => ['dress', 'suit'].includes(piece.category)) ? 'full' :
      pieces.some(piece => piece.category === 'top') ?
        (pieces.some(piece => piece.category === 'outer') ? 'layered' : 'paired') : 'outer-base';
    const saved = savedLooks().some(look => look.itemIds.length === pieces.length &&
      pieces.every(piece => look.itemIds.includes(piece.id)));
    const tones = pieces.map(piece => '<span style="background:' + (colors[piece.color] || '#eeece8') + '"></span>').join('');
    const items = pieces.map(item => '<button type="button" class="look-piece ' + (positions[item.category] || '') +
      '" data-action="detail" data-value="' + esc(item.id) + '" aria-label="' + esc(item.name) + '" title="' +
      esc(item.name) + '">' + imageMarkup(item) + '</button>').join('');
    const ai = aiConfigured ? action('ai-outfit', aiRequest ? '挑选中…' : 'AI 挑一套',
      { icon: 'layers', disabled: Boolean(aiRequest) || suggestion.alternatives < 2 }) : '';
    return '<section class="today-look"><div class="look-heading"><h2>' + esc(scene) + '搭配</h2><p>' +
      pieces.slice(0, 2).map(piece => esc(piece.name)).join(' × ') + '</p></div><div class="outfit-board">' +
      '<div class="outfit-tones" aria-hidden="true">' + tones + '</div><div class="outfit-stage" data-layout="' +
      layout + '">' + items + '</div><div class="outfit-controls">' +
      action('shuffle', '换一换', { icon: 'shuffle', disabled: suggestion.alternatives < 2 }) +
      action('save-look', saved ? '已保存' : '保存搭配', { icon: saved ? 'check' : 'plus', className: 'button primary', disabled: saved }) +
      '</div></div><div class="outfit-footer"><p class="outfit-note">' + esc(aiReason || suggestion.reason) +
      '</p>' + ai + '</div></section>';
  }

  function itemsInLook(look) {
    return look.itemIds.map(id => state.items.find(item => item.id === id)).filter(Boolean);
  }

  function savedPage() {
    const looks = savedLooks();
    if (!looks.length) {
      return intro('我的搭配') + empty('layers', '还没有保存的搭配', '',
        action('tab', '查看今日搭配', { value: 'outfits', icon: 'layers' }));
    }
    return intro('我的搭配', '<span class="count">' + looks.length + ' 套</span>') +
      '<div class="saved-list">' + looks.map(look => {
        const pieces = itemsInLook(look);
        const missing = look.itemIds.length - pieces.length;
        return '<button type="button" class="saved-look" data-action="view-look" data-value="' + esc(look.id) + '">' +
          '<span class="saved-preview">' + (pieces.slice(0, 3).map(item => imageMarkup(item)).join('') ||
            icon('layers')) + '</span><span class="saved-caption"><strong>' + esc(look.name) + '</strong><small>' +
          esc(look.scene) + ' · ' + pieces.length + ' 件' + (missing ? ' · ' + missing + ' 件已移出' : '') +
          '</small></span></button>';
      }).join('') + '</div>';
  }

  function empty(symbol, title, description = '', buttons = '') {
    return '<section class="empty">' + icon(symbol, 'large') + '<h2>' + esc(title) + '</h2>' +
      (description ? '<p>' + esc(description) + '</p>' : '') + (buttons ? '<div class="empty-actions">' + buttons + '</div>' : '') + '</section>';
  }

  function intro(title, side) {
    return '<div class="intro"><h1>' + title + '</h1>' + (side || '') + '</div>';
  }

  function assetsSummary() {
    const { totalCents, priced } = wardrobeAssets(state.items);
    const total = priced ? money.format(totalCents / 100) : '未录入价格';
    return '<section class="wardrobe-assets" aria-labelledby="wardrobe-assets-title">' +
      '<div class="assets-label"><h2 id="wardrobe-assets-title">衣橱资产</h2><span>实付合计</span></div>' +
      '<div class="assets-values"><strong>' + total + '</strong><small>' + priced + ' 件已录价 · ' +
      (state.items.length - priced) + ' 件未录价</small></div></section>';
  }

  function closet() {
    const categoryNames = [['', { label: '全部', symbol: 'layers' }], ...Object.entries(categories)];
    const search = '<label class="search">' + icon('search') + '<input id="search" type="search" maxlength="100" placeholder="搜索衣物、颜色或位置" aria-label="搜索衣物、颜色或位置" value="' + esc(query) + '"></label>';
    if (!webTrial) {
      return intro('我的衣橱') + search + '<div class="rail category-rail" aria-label="衣物分类">' +
        categoryNames.map(([key, item]) => action('category', item.label,
          { value: key, pressed: key === category, className: 'filter' })).join('') + '</div><section id="results"></section>';
    }
    const side = '<aside id="wardrobe-sidebar" class="wardrobe-sidebar" aria-label="衣物分类"' +
      (categoriesOpen ? '' : ' hidden') + '>' + categoryNames.map(([key, item]) => {
        const count = key ? state.items.filter(clothing => clothing.category === key).length : state.items.length;
        return '<button type="button" class="sidebar-category" data-action="category" data-value="' + esc(key) +
          '" aria-pressed="' + (key === category) + '" aria-label="' + item.label + ' ' + count + ' 件">' +
          icon(item.symbol) + '<span>' + item.label + '</span><small>' + count + '</small></button>';
      }).join('') + '</aside>';
    const picker = (id, label, values, current) => '<label class="filter-pill">' +
      '<select id="' + id + '" aria-label="' + label + '">' +
      options([['', label], ...values], current) + '</select>' + icon('chevron-right', 'small') + '</label>';
    const toolbar = '<div class="wardrobe-toolbar">' +
      '<button type="button" class="icon-button category-toggle" data-action="toggle-categories" aria-label="' +
      (categoriesOpen ? '收起分类' : '展开分类') + '" title="' + (categoriesOpen ? '收起分类' : '展开分类') +
      '" aria-controls="wardrobe-sidebar" aria-expanded="' + categoriesOpen + '">' + icon('chevron-right') + '</button>' +
      search + action('wardrobe-view', '', { icon: closetView === 'gallery' ? 'layers' : 'image',
        className: 'icon-button', value: closetView === 'gallery' ? 'list' : 'gallery',
        label: closetView === 'gallery' ? '切换列表视图' : '切换图片视图' }) + '</div>';
    const filters = '<div class="wardrobe-filters">' + picker('season-filter', '季节', paired(seasons), closetSeason) +
      picker('color-filter', '颜色', paired(Object.keys(colors)), closetColor) +
      picker('wear-filter', '穿着次数', Object.entries(wearGroups), wearGroup) + '</div>';
    const types = subcategories[category] || [];
    const subtype = types.length ? '<div class="rail subtype-rail" aria-label="细分类">' +
        [['', '全部' + categories[category].label], ...paired(types)].map(([key, label]) =>
          action('subcategory', label, { value: key, pressed: key === subcategory, className: 'filter' })).join('') + '</div>' : '';
    return '<div class="wardrobe-heading">' + intro('我的衣橱') + assetsSummary() + '</div>' + toolbar + '<div class="wardrobe-layout' +
      (categoriesOpen ? '' : ' sidebar-collapsed') + '">' + side +
      '<div class="wardrobe-content">' + filters + subtype + '<section id="results"></section></div></div>';
  }

  function renderClosetResults(animate) {
    const results = main.querySelector('#results');
    if (!results) return;
    const items = state.items.filter(item => matches(item, state.boxes, query, category, subcategory) &&
      wearMatches(item, wearGroup) && (!closetSeason || item.season === closetSeason) && (!closetColor || item.color === closetColor));
    const add = action('add', '添加衣物', { icon: 'plus', className: 'button primary' });
    const collection = webTrial
      ? closetView === 'gallery' ? 'grid wardrobe-gallery' : 'wardrobe-list'
      : 'grid';
    const card = webTrial && closetView === 'list' ? wardrobeRow : tile;
    results.innerHTML = state.items.length
      ? '<div class="section-head wardrobe-results"><div><h2>' +
        (query ? '搜索结果' : esc(subcategory || categories[category]?.label || '全部衣物')) +
        '</h2><span class="count">' + items.length + ' 件</span></div></div>' +
        (items.length ? '<div class="' + collection + '">' + items.map(card).join('') + '</div>' :
        empty('search', '没有符合的衣物', '', action('clear', '清除筛选', { icon: 'x' })))
      : empty('shirt', '衣橱还是空的', '', add + action('demo', '载入示例', { icon: 'layers' }));
    results.classList.toggle('filter-arrive', Boolean(animate));
    paintPhotos(results);
  }

  function outfits() {
    const suggestion = currentOutfit();
    const add = action('add', '添加衣物', { icon: 'plus' });
    const title = webTrial
      ? intro('今日推荐 <span>Today</span>', '<time class="count today-date">' + esc(today.format(new Date())) + '</time>')
      : intro('今日搭配');
    const chips = (webTrial ? sceneNames() : scenePresets).map(value =>
      action('scene', value, { value, pressed: scene === value, className: 'filter' })).join('');
    const scenes = webTrial ? '<div class="scene-picker"><div class="segmented today-scenes" aria-label="搭配场景">' +
      chips + '</div>' + action('add-scene', '', { icon: 'plus', className: 'icon-button', label: '添加场景' }) + '</div>' :
      '<div class="segmented" aria-label="搭配场景">' + chips + '</div>';
    return title + scenes +
      (suggestion ? webTrial ? outfitBoard(suggestion) : '<div class="section-head"><h2>' + esc(scene) + '搭配</h2>' +
        action('shuffle', '换一套', { icon: 'shuffle', disabled: suggestion.alternatives < 2 }) + '</div>' +
        '<p class="outfit-intro">' + esc(suggestion.reason) + '</p><div class="grid">' +
        suggestion.items.map(tile).join('') + '</div>' :
        empty('layers', '衣物还不够搭一套', '添加一件裙装，或添加上衣和下装。',
          add + (webTrial && !state.items.length ? action('demo', '载入示例', { icon: 'layers' }) : '')));
  }

  function organize() {
    const shown = seasonItems(state.items, state.boxes, filter);
    const backup = webTrial ? action('backup', '数据备份', { icon: 'archive' }) : '';
    return intro('收纳整理', backup) + '<div class="section-head"><h2>收纳位置</h2>' + action('box', '新建位置', { icon: 'plus' }) + '</div>' +
      (state.boxes.length ? '<div class="box-list">' + state.boxes.map(box => '<button type="button" class="box-line" data-action="box-view" data-value="' +
        esc(box.id) + '">' + icon('archive') + '<span class="box-copy"><strong>' + esc(box.name) + '</strong><span>' + esc(box.place) +
        '</span></span><span class="count">' + state.items.filter(item => item.boxId === box.id).length + ' 件</span>' + icon('chevron-right') + '</button>').join('') + '</div>' :
        empty('archive', '还没有收纳位置')) + '<div class="section-head spaced"><h2>整理清单</h2></div>' +
      '<div class="segmented" aria-label="整理筛选">' + ['未归位', ...seasons].map(value =>
        action('organize-filter', value, { value, pressed: filter === value, className: 'filter' })).join('') + '</div>' +
      (shown.length ? '<div class="section-head"><span class="count">共 ' + shown.length + ' 件</span>' +
        action('move', '移动所选' + (selected.size ? ' (' + selected.size + ')' : ''), { icon: 'move-right', disabled: !selected.size }) + '</div>' +
        shown.map(item => '<label class="check-row"><input type="checkbox" data-select="' + esc(item.id) +
          '"' + (selected.has(item.id) ? ' checked' : '') + '><span class="box-copy"><strong>' + esc(item.name) +
          '</strong><span>' + esc(marked(item)) + '</span></span></label>').join('') :
        empty('check-circle-2', filter === '未归位' ? '没有待归位的衣物' : '这一季还没有衣物'));
  }

  function render(motion) {
    const focused = document.activeElement;
    const focusRoot = webTrial && (nav.contains(focused) ? nav :
      (motion === 'outfit' || tab === 'closet') && main.contains(focused) ? main : null);
    header.hidden = webTrial;
    if (!webTrial) {
      header.innerHTML = '<div class="brand"><span class="brand-mark">' + icon('shirt') + '</span><span>随身衣橱</span></div>' +
        action('add', '添加衣物', { icon: 'plus', className: 'button primary' });
    }
    const navTabs = Object.entries(tabs).map(([key, [label, symbol]]) =>
      '<button type="button" data-action="tab" data-value="' + key + '"' + (tab === key ? ' aria-current="page"' : '') +
      '><span class="nav-icon">' + icon(symbol) + '</span>' + label + '</button>');
    if (webTrial) {
      navTabs.splice(2, 0, '<button type="button" class="nav-capture" data-action="add" aria-label="添加衣物" title="添加衣物">' +
        '<span class="nav-icon">' + icon('plus') + '</span></button>');
    }
    nav.innerHTML = navTabs.join('');
    main.innerHTML = tab === 'closet' ? closet() : tab === 'outfits' ? outfits() : tab === 'saved' ? savedPage() : organize();
    if (webTrial && tab === 'organize' && window.wardrobeDemoCredits) {
      main.insertAdjacentHTML('beforeend', '<details class="photo-credits"><summary>示例图片来源</summary><pre>' +
        esc(window.wardrobeDemoCredits.trim()) + '</pre></details>');
    }
    if (webTrial) {
      const activeIndex = Array.from(nav.children).findIndex(button => button.hasAttribute('aria-current'));
      nav.style.setProperty('--active-tab', String(activeIndex));
      main.classList.toggle('page-enter', motion === 'page');
      main.classList.toggle('outfit-enter', motion === 'outfit');
      for (const rail of main.querySelectorAll('.category-rail, .subtype-rail, .today-scenes')) {
        const active = rail.querySelector('[aria-pressed="true"]');
        const offset = active.getBoundingClientRect().right - rail.getBoundingClientRect().right;
        if (offset > 0) rail.scrollLeft = offset + 4;
      }
      const sidebar = main.querySelector('.wardrobe-sidebar:not([hidden])');
      const current = sidebar?.querySelector('[aria-pressed="true"]');
      if (current) {
        const offset = current.getBoundingClientRect().bottom - sidebar.getBoundingClientRect().bottom;
        if (offset > 0) sidebar.scrollTop = offset + 4;
      }
    }
    renderClosetResults();
    if (tab !== 'closet') paintPhotos(main);
    if (focusRoot && focused.dataset.action) {
      const replacement = Array.from(focusRoot.querySelectorAll('button')).find(button => button.dataset.action === focused.dataset.action &&
        (button.dataset.value === focused.dataset.value || focused.dataset.action === 'wardrobe-view'));
      replacement?.focus({ preventScroll: true });
    }
  }

  function openDialog(title, content) {
    stopCamera();
    clearPhotoPreview();
    dialog.innerHTML = '<header class="dialog-head"><h2 id="dialog-title">' + esc(title) + '</h2>' +
      action('close', '', { icon: 'x', label: '关闭', className: 'icon-button' }) +
      '</header><div class="dialog-body">' + content + '</div>';
    if (!dialog.open) dialog.showModal();
    paintPhotos(dialog);
  }

  function showBackup() {
    openDialog('数据备份', '<div class="backup-actions">' +
      action('export-backup', '导出备份', { icon: 'archive', className: 'button primary' }) +
      action('import-backup', '导入备份', { icon: 'plus' }) +
      '</div><input id="backup-file" type="file" accept=".json,application/json" hidden>' +
      '<p class="backup-status" role="status" hidden></p>');
  }

  function backupStatus(message) {
    const status = dialog.querySelector('.backup-status');
    if (status) {
      status.textContent = message;
      status.hidden = !message;
    }
  }

  async function exportBackup() {
    await withSave(async () => {
      backupStatus('正在生成备份…');
      try {
        const backup = await window.wardrobeBackup.exportFile();
        const url = URL.createObjectURL(backup);
        const link = document.createElement('a');
        link.href = url;
        const date = new Intl.DateTimeFormat('sv-SE').format(new Date());
        link.download = '随身衣橱备份-' + date + '.json';
        document.body.appendChild(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        backupStatus('已生成备份文件。');
      } catch {
        backupStatus('无法导出备份，请重试。');
      }
    });
  }

  async function importBackup(file) {
    await withSave(async () => {
      backupStatus('正在读取备份…');
      try {
        const { state: restored, imported, skipped } = await window.wardrobeBackup.importFile(file);
        state = restored;
        outfitIndex = 0;
        render();
        backupStatus('已导入 ' + imported + ' 件衣物。' + (skipped ? '已有的 ' + skipped + ' 件保留原记录。' : ''));
      } catch (error) {
        backupStatus(error.message || '无法导入这份备份。');
      }
    });
  }

  function form(name, fields, id = '') {
    return '<form data-form="' + name + '" data-id="' + esc(id) + '"><div class="fields">' + fields +
      '</div><p class="form-message" role="alert" hidden></p><div class="form-actions">' + action('close', '取消') +
      '<button class="button primary" type="submit">' + icon('check') + '保存</button></div></form>';
  }

  function field(label, input, wide = false) {
    return '<label class="field' + (wide ? ' span' : '') + '">' + esc(label) + input + '</label>';
  }

  function editItem(item = {}) {
    const input = (name, value, extra = '') => '<input name="' + name + '" value="' + esc(value) + '" ' + extra + '>';
    const select = (name, entries, val) => '<select name="' + name + '">' + options(entries, val) + '</select>';
    const type = item.category || 'top';
    const extraFields = webTrial
      ? field('实付价（元）', input('price', Number.isInteger(item.priceCents) ? (item.priceCents / 100).toFixed(2) : '',
        'type="number" min="0" max="999999.99" step="0.01" inputmode="decimal"')) +
        field('穿着次数', input('wearCount', item.wearCount, 'type="number" min="0" max="999999" step="1" inputmode="numeric"'))
      : '';
    const nameField = field('衣物名称', input('name', item.name, 'required maxlength="80" placeholder="例如 黑色羽绒服"'), true);
    const fields = field('品类', select('category', Object.entries(categories).map(([key, value]) =>
        [key, key === 'bottom' ? '下装（含半身裙）' : value.label]), type)) +
      (webTrial ? field('细类', select('subcategory', [['', '未设置'], ...paired(subcategories[type] || [])], item.subcategory || '')) : '') +
      field('颜色', select('color', [['', '未设置'], ...paired(Object.keys(colors))], item.color || '')) +
      field('季节', select('season', [['', '未设置'], ...paired(seasons)], item.season || '')) +
      field('购买日期', input('bought', item.bought, 'type="date"')) +
      extraFields +
      field('收纳位置', '<select name="boxId">' + boxOptions(item.boxId || '') + '</select>', true) +
      field('具体位置', input('spot', item.spot, 'maxlength="100" placeholder="例如 次卧衣柜上层"'), true) +
      field('商品链接', input('link', item.link, 'inputmode="url" maxlength="2048" placeholder="https://…"'), true);
    const photoSource = webTrial ? '从相册选择' : '选图';
    const photos = '<div class="photo-picker"><img id="photo-preview" alt="衣物照片"' +
        (!webTrial && item.hasPhoto ? ' data-photo="' + esc(item.id) + '"' : '') + ' hidden>' +
        '<input id="camera" type="file" accept="image/*" capture="environment" tabindex="-1">' +
        '<input id="photo" type="file" accept="image/*" tabindex="-1">' +
        action('camera', '拍照', { icon: 'camera' }) + action('photo', photoSource, { icon: 'image' }) +
        '<span id="photo-remove"' + (item.hasPhoto ? '' : ' hidden') + '>' + action('remove-photo', '', {
          icon: 'trash-2', className: 'icon-button danger', label: '移除照片' }) + '</span>' +
        (webTrial ? '<div class="photo-modes" id="photo-modes" hidden>' + action('photo-original', '原图') +
          action('photo-cutout', '抠图') + '</div><p class="photo-status" id="photo-status" role="status" hidden></p>' +
          '<div class="camera-panel" hidden><video class="camera-view" autoplay muted playsinline></video>' +
          '<div class="camera-actions">' + action('cancel-camera', '取消拍照') +
          action('take-photo', '拍摄', { icon: 'camera', className: 'button primary', disabled: true }) +
          '</div></div>' : '') + '</div>';
    const photoField = '<fieldset class="photo-field span"><legend>衣物图片 <span>选填</span></legend>' + photos + '</fieldset>';
    openDialog(item.id ? '编辑衣物' : '添加衣物', webTrial
      ? form('item', nameField + photoField + fields, item.id)
      : photos + form('item', nameField + fields, item.id));
    dialog.photoUpdate = undefined;
    dialog.photoOriginal = undefined;
    if (webTrial && item.hasPhoto) {
      const preview = dialog.querySelector('#photo-preview');
      storage.photoRecord(item.id).then(photo => {
        if (!photo || !preview.isConnected || dialog.photoUpdate !== undefined) return;
        dialog.photoOriginal = photo;
        paintPhotoEditor(photo);
      }).catch(() => photoStatus('无法读取原照片。'));
    }
  }

  function stopCamera() {
    cameraRequest += 1;
    mediaStream?.getTracks().forEach(track => track.stop());
    mediaStream = undefined;
    const panel = dialog.querySelector('.camera-panel');
    if (panel) {
      panel.hidden = true;
      panel.querySelector('video').srcObject = null;
    }
  }

  function cameraInput() {
    if (!webTrial || window.matchMedia('(hover: none) and (pointer: coarse)').matches) {
      dialog.querySelector('#camera').click();
    } else {
      openCamera();
    }
  }

  async function openCamera() {
    const panel = dialog.querySelector('.camera-panel');
    if (!panel || !panel.hidden) return;
    const request = ++cameraRequest;
    const video = panel.querySelector('video');
    const capture = panel.querySelector('[data-action="take-photo"]');
    const current = () => dialog.open && video.isConnected && request === cameraRequest;
    panel.hidden = false;
    capture.disabled = true;
    photoStatus('正在打开相机…');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false });
      if (!current()) {
        stream.getTracks().forEach(track => track.stop());
        return;
      }
      mediaStream = stream;
      video.srcObject = stream;
      await video.play();
      if (!current()) return;
      capture.disabled = false;
      photoStatus('');
    } catch {
      if (!current()) return;
      stopCamera();
      photoStatus('无法打开相机。请检查相机权限，或从相册选择。');
    }
  }

  async function takePhoto(button) {
    const video = dialog.querySelector('video');
    if (!video?.videoWidth) return;
    const request = cameraRequest;
    button.disabled = true;
    const frame = document.createElement('canvas');
    frame.width = video.videoWidth;
    frame.height = video.videoHeight;
    frame.getContext('2d').drawImage(video, 0, 0);
    const photo = await canvasBlob(frame, 'image/jpeg', .92);
    if (!video.isConnected || request !== cameraRequest || !dialog.open) return;
    if (!photo) {
      button.disabled = false;
      photoStatus('无法拍摄，请重试。');
      return;
    }
    stopCamera();
    await preparePhoto(photo);
  }

  function canvasBlob(canvas, type, quality) {
    return new Promise(resolve => canvas.toBlob(resolve, type, quality));
  }

  function photoStatus(message) {
    const status = dialog.querySelector('#photo-status');
    if (!status) return;
    status.hidden = !message;
    status.textContent = message;
  }

  function clearPhotoPreview() {
    const image = dialog.querySelector('#photo-preview');
    if (image?.previewUrl) URL.revokeObjectURL(image.previewUrl);
  }

  function paintPhotoEditor(photo) {
    const preview = dialog.querySelector('#photo-preview');
    if (!preview) return;
    const blob = photo instanceof Blob ? photo : photo.useCutout ? photo.cutout : photo.original;
    clearPhotoPreview();
    preview.removeAttribute('data-photo');
    preview.previewUrl = URL.createObjectURL(blob);
    preview.src = preview.previewUrl;
    preview.hidden = false;
    preview.classList.toggle('cutout-preview', Boolean(photo.useCutout));
    dialog.querySelector('#photo-remove').hidden = false;
    const modes = dialog.querySelector('#photo-modes');
    if (modes) {
      modes.hidden = false;
      modes.querySelector('[data-action="photo-original"]').setAttribute('aria-pressed', String(!photo.useCutout));
      modes.querySelector('[data-action="photo-cutout"]').setAttribute('aria-pressed', String(Boolean(photo.useCutout)));
    }
  }

  async function applyCutout(photo, formElement, job) {
    if (!window.wardrobeCutout) {
      photoStatus('本地抠图不可用，已保留原图。');
      return;
    }
    dialog.cutoutJob = job;
    photoStatus('正在本机抠图…');
    const isCurrent = () => formElement.isConnected && dialog.open && photoJob === job;
    let bitmap;
    try {
      bitmap = await createImageBitmap(photo.original);
      const canvas = await window.wardrobeCutout.remove(bitmap);
      const cutout = await canvasBlob(canvas, 'image/png');
      if (!cutout) throw new Error('Empty cutout');
      if (!isCurrent()) return;
      dialog.photoUpdate = { original: photo.original, cutout, useCutout: !dialog.preferOriginal };
      paintPhotoEditor(dialog.photoUpdate);
      photoStatus('');
    } catch {
      if (isCurrent()) photoStatus('这张照片未能完成抠图，已保留原图。');
    } finally {
      bitmap?.close();
      if (dialog.cutoutJob === job) dialog.cutoutJob = undefined;
    }
  }

  async function choosePhotoVersion(useCutout) {
    const photo = dialog.photoUpdate === undefined ? dialog.photoOriginal : dialog.photoUpdate;
    if (!photo) return;
    dialog.preferOriginal = !useCutout;
    if (useCutout && !photo.cutout) {
      if (dialog.cutoutJob !== photoJob) await applyCutout(photo, dialog.querySelector('form'), ++photoJob);
      return;
    }
    dialog.photoUpdate = { ...photo, useCutout };
    paintPhotoEditor(dialog.photoUpdate);
  }

  async function preparePhoto(file) {
    const formElement = dialog.querySelector('form');
    const submit = formElement.querySelector('[type="submit"]');
    const job = ++photoJob;
    const isCurrent = () => formElement.isConnected && dialog.open && photoJob === job;
    submit.disabled = true;
    let bitmap;
    let original;
    try {
      bitmap = await createImageBitmap(file);
      const canvas = document.createElement('canvas');
      const scale = Math.min(1, 1200 / Math.max(bitmap.width, bitmap.height));
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      const context = canvas.getContext('2d', { alpha: false });
      context.fillStyle = '#ffffff';
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      original = await canvasBlob(canvas, 'image/jpeg', .88);
      if (!original) throw new Error('Empty image');
    } catch {
      if (isCurrent()) showToast('无法读取此照片，请尝试其他照片');
      return;
    } finally {
      bitmap?.close();
      if (isCurrent()) submit.disabled = false;
    }
    if (!isCurrent()) return;
    const photo = webTrial ? { original, cutout: null, useCutout: false } : original;
    dialog.photoUpdate = photo;
    dialog.preferOriginal = false;
    paintPhotoEditor(photo);
    if (webTrial) await applyCutout(photo, formElement, job);
  }

  function detail(item) {
    const cost = wearCostCents(item);
    const wearDetails = webTrial ? [
      ['穿着次数', wearLabel(item)],
      ['实付价', Number.isInteger(item.priceCents) ? money.format(item.priceCents / 100) : ''],
      ['单次穿着成本', cost === null ? '' : money.format(cost / 100) + '/次']
    ] : [];
    const data = [['存放位置', esc(marked(item))], ['品类', esc([categories[item.category].label, item.subcategory].filter(Boolean).join(' · '))],
      ['颜色', item.color ? '<span aria-hidden="true" class="swatch" style="--swatch:' + colors[item.color] +
        '"></span>' + esc(item.color) : ''], ['季节', esc(item.season)], ['购买日期', esc(item.bought)],
      ['商品链接', item.link ? '<a href="' + esc(item.link) + '" rel="noopener noreferrer">打开商品链接 ' + icon('external-link', 'small') + '</a>' : ''],
      ...wearDetails, ['最后更新', esc(date(item.updated))]];
    openDialog(item.name, imageMarkup(item) + '<dl class="details">' + data.filter(([, val]) => val).map(([key, val]) =>
      '<div><dt>' + key + '</dt><dd>' + val + '</dd></div>').join('') + '</dl><div class="form-actions">' +
      action('delete-item', '', { value: item.id, icon: 'trash-2', label: '删除衣物', className: 'icon-button danger' }) +
      (webTrial ? action('record-wear', '记一次穿着', { value: item.id, icon: 'plus', disabled: item.wearCount >= 999999 }) : '') +
      action('edit', '编辑衣物', { value: item.id, icon: 'pencil', className: 'button primary' }) + '</div>');
  }

  function editBox(box = {}) {
    openDialog(box.id ? '编辑收纳位置' : '新建收纳位置', form('box',
      field('名称', '<input name="name" required maxlength="60" placeholder="例如 冬衣箱" value="' + esc(box.name) + '">', true) +
      field('放在哪里', '<input name="place" required maxlength="100" placeholder="例如 次卧衣柜顶层" value="' + esc(box.place) + '">', true), box.id));
  }

  function viewBox(box) {
    const items = state.items.filter(item => item.boxId === box.id);
    openDialog(box.name, '<div class="section-head"><span class="count">' + esc(box.place) + '</span><span class="count">' + items.length +
      ' 件</span></div>' + (items.length ? '<div class="grid">' + items.map(tile).join('') + '</div>' : empty('archive', '这里还没有衣物')) +
      '<div class="form-actions">' + action('delete-box', '', { value: box.id, icon: 'trash-2', className: 'icon-button danger', label: '删除收纳位置' }) +
      action('box', '编辑位置', { value: box.id, icon: 'pencil' }) + action('add', '添加衣物', { value: box.id, icon: 'plus', className: 'button primary' }) + '</div>');
  }

  function moveDialog() {
    openDialog('移动 ' + selected.size + ' 件衣物', form('move',
      field('移到', '<select name="boxId">' + boxOptions('') + '</select>', true) +
      field('具体位置', '<input name="spot" maxlength="100" placeholder="例如 衣柜上层">', true)));
  }

  function addScene() {
    openDialog('添加场景', form('scene',
      field('场景名称', '<input name="name" required maxlength="16" placeholder="例如 周末看展">', true) +
      field('搭配偏好', '<select name="preset">' + options(paired(scenePresets), '休闲') + '</select>', true)));
  }

  function editLook(look) {
    const suggestion = look ? null : currentOutfit();
    if (!look && !suggestion) return;
    const name = look?.name || scene + '搭配';
    openDialog(look ? '重命名搭配' : '保存到我的搭配', form('look',
      field('搭配名称', '<input name="name" required maxlength="32" value="' + esc(name) + '">', true), look?.id));
    dialog.pendingLook = suggestion && { scene, itemIds: suggestion.items.map(item => item.id) };
  }

  function viewLook(look) {
    const pieces = itemsInLook(look);
    const missing = look.itemIds.length - pieces.length;
    const content = pieces.length ? '<div class="grid">' + pieces.map(tile).join('') + '</div>' :
      empty('layers', '原衣物已移出衣橱');
    openDialog(look.name, (missing && pieces.length ? '<p class="look-missing">' + missing + ' 件衣物已移出衣橱</p>' : '') +
      content + '<div class="form-actions">' +
      action('delete-look', '', { value: look.id, icon: 'trash-2', label: '删除搭配', className: 'icon-button danger' }) +
      action('rename-look', '重命名', { value: look.id, icon: 'pencil' }) + '</div>');
  }

  async function saveState(next, photoUpdate) {
    await storage.save(next, photoUpdate);
    state = next;
  }

  function resetAi() {
    aiRequest?.abort();
    aiRequest = null;
    aiReason = '';
  }

  async function chooseWithAi() {
    if (!aiConfigured || aiRequest) return;
    const count = currentOutfit()?.alternatives || 0;
    if (count < 2) return;
    const request = new AbortController();
    const source = state;
    aiRequest = request;
    const candidates = Array.from({ length: Math.min(6, count) }, (_, index) => {
      const id = String(Math.floor(index * count / Math.min(6, count)));
      return { id, pieces: currentOutfit(Number(id)).items.map(({ category, color, season }) => ({ category, color, season })) };
    });
    render();
    let motion;
    try {
      const response = await fetch('/api/wardrobe-ai', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ scene, candidates }), signal: request.signal
      });
      const result = await response.json();
      if (!response.ok || !candidates.some(candidate => candidate.id === result.candidateId) ||
          typeof result.reason !== 'string' || !result.reason.trim()) throw new Error('Invalid AI response');
      if (aiRequest !== request || state !== source) return;
      outfitIndex = Number(result.candidateId);
      aiReason = result.reason.trim().slice(0, 120);
      motion = 'outfit';
    } catch {
      if (aiRequest === request) showToast('AI 暂时不可用，可以继续用「换一换」。');
    } finally {
      if (aiRequest === request) {
        aiRequest = null;
        render(motion);
      }
    }
  }

  async function detectAi() {
    if (!webTrial || !['http:', 'https:'].includes(window.location.protocol)) return;
    try {
      const response = await fetch('/api/wardrobe-ai/status', { signal: AbortSignal.timeout(2500) });
      if (response.ok && (await response.json()).configured === true) {
        aiConfigured = true;
        if (active && !dialog.open && tab === 'outfits') render();
      }
    } catch { /* The local rules still provide outfits. */ }
  }

  function changeTab(next) {
    if (next === tab) return;
    resetAi();
    selected.clear();
    tab = next;
    render('page');
    window.scrollTo(0, 0);
  }

  async function withSave(task) {
    if (saving) return;
    saving = true;
    try { await task(); }
    finally { saving = false; }
  }

  async function demo() {
    if (state.items.length) return;
    const box = { id: crypto.randomUUID(), name: '冬衣箱', place: '次卧衣柜顶层' };
    const samples = [
      { name: '白色牛津衬衫', category: 'top', color: '白色', season: '春季', spot: '主卧衣柜 · 挂杆', bought: '2025-09-12' },
      { name: '炭灰直筒西裤', category: 'bottom', color: '灰色', season: '四季', spot: '主卧衣柜 · 第二层' },
      { name: '黑色长款羽绒服', category: 'outer', color: '黑色', season: '冬季', boxId: box.id },
      { name: '蓝色牛仔裤', category: 'bottom', color: '蓝色', season: '秋季', spot: '换季前待整理' },
      { name: '米色针织衫', category: 'top', color: '米色', season: '秋季' },
      { name: '棕色乐福鞋', category: 'shoes', subcategory: '皮鞋', color: '棕色', season: '四季', spot: '玄关鞋柜',
        ...(webTrial ? { price: '168.42', wearCount: 6 } : {}) },
      ...(webTrial ? [
        { name: '黑色细带凉鞋', category: 'shoes', subcategory: '凉鞋', color: '黑色', season: '夏季', spot: '玄关鞋柜', price: '1000', wearCount: 60 },
        { name: '白色运动鞋', category: 'shoes', subcategory: '运动鞋', color: '白色', season: '四季', spot: '玄关鞋柜', price: '329', wearCount: 0 }
      ] : [])
    ].map(fields => ({ ...garment(fields), ...(webTrial ? { examplePhoto: demoKeys[fields.name] } : {}) }));
    await saveState({ ...state, items: samples, boxes: [...state.boxes, box] });
    query = '';
    category = '';
    subcategory = '';
    wearGroup = '';
    render();
    showToast('已添加 ' + samples.length + ' 件示例衣物');
  }

  document.addEventListener('click', async event => {
    const button = event.target.closest('[data-action]');
    if (!button || !active || saving) return;
    const { action: command, value } = button.dataset;
    const item = state.items.find(entry => entry.id === value);
    const box = state.boxes.find(entry => entry.id === value);
    const look = webTrial && savedLooks().find(entry => entry.id === value);
    try {
      switch (command) {
        case 'tab': changeTab(value); break;
        case 'category': category = value; subcategory = ''; render(); break;
        case 'subcategory': subcategory = value; render(); break;
        case 'clear':
          query = category = subcategory = wearGroup = closetSeason = closetColor = '';
          render();
          break;
        case 'toggle-categories': categoriesOpen = !categoriesOpen; render(); break;
        case 'wardrobe-view': closetView = value; render(); break;
        case 'add': editItem(value ? { boxId: value } : undefined); break;
        case 'backup': showBackup(); break;
        case 'export-backup': await exportBackup(); break;
        case 'import-backup': dialog.querySelector('#backup-file').click(); break;
        case 'take-photo': await takePhoto(button); break;
        case 'cancel-camera':
          stopCamera();
          photoStatus('');
          dialog.querySelector('[data-action="camera"]')?.focus();
          break;
        case 'edit': if (item) editItem(item); break;
        case 'detail': if (item) detail(item); break;
        case 'record-wear':
          if (item && (item.wearCount ?? 0) < 999999) await withSave(async () => {
            const updated = { ...item, wearCount: (item.wearCount ?? 0) + 1, updated: Date.now() };
            await saveState({ ...state, items: state.items.map(entry => entry.id === value ? updated : entry) });
            render();
            detail(updated);
          });
          break;
        case 'close': dialog.close(); break;
        case 'scene':
          if (scene !== value) {
            resetAi();
            scene = value;
            outfitIndex = 0;
            render('outfit');
          }
          break;
        case 'shuffle': {
          const count = currentOutfit()?.alternatives || 0;
          if (count < 2) break;
          resetAi();
          outfitIndex = (outfitIndex + 1 + (webTrial ? Math.floor(Math.random() * (count - 1)) : 0)) % count;
          render('outfit');
          break;
        }
        case 'ai-outfit': await chooseWithAi(); break;
        case 'add-scene': addScene(); break;
        case 'save-look': editLook(); break;
        case 'rename-look': if (look) editLook(look); break;
        case 'view-look': if (look) viewLook(look); break;
        case 'delete-look':
          if (look && window.confirm('删除搭配「' + look.name + '」？')) await withSave(async () => {
            await saveState({ ...state, savedLooks: savedLooks().filter(entry => entry.id !== look.id) });
            dialog.close();
            render();
          });
          break;
        case 'organize-filter': filter = value; selected.clear(); render(); break;
        case 'move': if (selected.size) moveDialog(); break;
        case 'box': editBox(box); break;
        case 'box-view': if (box) viewBox(box); break;
        case 'camera': cameraInput(); break;
        case 'photo':
          if (webTrial && !dialog.querySelector('.camera-panel').hidden) {
            stopCamera();
            photoStatus('');
          }
          dialog.querySelector('#photo').click();
          break;
        case 'photo-original': await choosePhotoVersion(false); break;
        case 'photo-cutout': await choosePhotoVersion(true); break;
        case 'remove-photo':
          photoJob += 1;
          dialog.photoUpdate = null;
          clearPhotoPreview();
          dialog.querySelector('#photo-preview').removeAttribute('data-photo');
          dialog.querySelector('#photo-preview').hidden = true;
          dialog.querySelector('#photo-remove').hidden = true;
          if (webTrial) {
            dialog.querySelector('#photo-modes').hidden = true;
            photoStatus('');
          }
          break;
        case 'demo': await withSave(demo); break;
        case 'delete-item':
          if (item && window.confirm('删除「' + item.name + '」？')) await withSave(async () => {
            await saveState({ ...state, items: state.items.filter(entry => entry.id !== value) }, { id: value });
            selected.delete(value);
            dialog.close();
            render();
            showToast('已删除衣物');
          });
          break;
        case 'delete-box':
          if (box && window.confirm('删除「' + box.name + '」？箱内衣物会移到未归位。')) await withSave(async () => {
            await saveState({ ...state, boxes: state.boxes.filter(entry => entry.id !== value), items: removeLocation(state.items, value) });
            outfitIndex = 0;
            selected.clear();
            dialog.close();
            render();
            showToast('已删除收纳位置');
          });
          break;
      }
    } catch { showToast('操作未能保存，请重试'); }
  });

  document.addEventListener('input', event => {
    if (event.target.id === 'search') {
      query = event.target.value;
      renderClosetResults();
    }
  });

  document.addEventListener('change', async event => {
    const input = event.target;
    if (input.id === 'backup-file') {
      const file = input.files[0];
      input.value = '';
      if (file) await importBackup(file);
      return;
    }
    if (input.id === 'wear-filter') {
      wearGroup = input.value;
      renderClosetResults(true);
      return;
    }
    if (input.id === 'season-filter' || input.id === 'color-filter') {
      if (input.id === 'season-filter') closetSeason = input.value;
      else closetColor = input.value;
      renderClosetResults(true);
      return;
    }
    if (webTrial && input.name === 'category' && input.form?.dataset.form === 'item') {
      const types = input.form.elements.subcategory;
      types.innerHTML = options([['', '未设置'], ...paired(subcategories[input.value] || [])], '');
      return;
    }
    if (input.dataset.select) {
      if (input.checked) selected.add(input.dataset.select);
      else selected.delete(input.dataset.select);
      const button = main.querySelector('[data-action="move"]');
      button.disabled = !selected.size;
      button.innerHTML = icon('move-right') + '移动所选' + (selected.size ? ' (' + selected.size + ')' : '');
      return;
    }
    if (!['photo', 'camera'].includes(input.id) || !input.files[0]) return;
    const file = input.files[0];
    input.value = '';
    await preparePhoto(file);
  });

  document.addEventListener('submit', event => {
    event.preventDefault();
    const formElement = event.target;
    const { form: kind, id } = formElement.dataset;
    const message = formElement.querySelector('.form-message');
    const submit = formElement.querySelector('[type="submit"]');
    if (!kind || !active || submit.disabled) return;
    const fields = Object.fromEntries(new FormData(formElement));
    withSave(async () => {
      submit.disabled = true;
      const current = state.items.find(item => item.id === id);
      try {
        if (kind === 'item') {
          const item = garment({ ...fields, id });
          if (current?.examplePhoto) item.examplePhoto = current.examplePhoto;
          const pending = dialog.photoUpdate;
          item.hasPhoto = pending === undefined ? Boolean(current?.hasPhoto) : Boolean(pending);
          const items = current ? state.items.map(entry => entry.id === id ? item : entry) : [item, ...state.items];
          await saveState({ ...state, items }, pending === undefined ? undefined : { id: item.id, blob: pending });
          outfitIndex = 0;
          if (!current) {
            query = '';
            category = '';
            subcategory = '';
            wearGroup = '';
            closetSeason = '';
            closetColor = '';
            tab = 'closet';
          }
        } else if (kind === 'box') {
          const name = fields.name.trim();
          const place = fields.place.trim();
          if (!name || !place) throw new Error('请填写名称和存放位置');
          const box = { id: id || crypto.randomUUID(), name, place };
          const boxes = id ? state.boxes.map(entry => entry.id === id ? box : entry) : [...state.boxes, box];
          await saveState({ ...state, boxes });
        } else if (kind === 'move') {
          const items = move(state.items, selected, fields.boxId, fields.spot, state.boxes);
          await saveState({ ...state, items });
          selected.clear();
        } else if (kind === 'scene') {
          const name = fields.name.trim();
          if (!name || name.length > 16) throw new Error('请输入 1 至 16 个字符的名称');
          if (sceneNames().some(entry => entry.toLocaleLowerCase() === name.toLocaleLowerCase())) {
            throw new Error('这个场景已经存在');
          }
          if (!scenePresets.includes(fields.preset)) throw new Error('请选择搭配偏好');
          await saveState({ ...state, outfitScenes: [...customScenes(), { name, preset: fields.preset }] });
          scene = name;
          outfitIndex = 0;
        } else if (kind === 'look') {
          const name = fields.name.trim();
          if (!name || name.length > 32) throw new Error('请输入 1 至 32 个字符的名称');
          const pending = dialog.pendingLook;
          const old = savedLooks();
          if (!id && !pending) throw new Error('这套搭配已变更，请重新选择');
          const looks = id ? old.map(entry => entry.id === id ? { ...entry, name } : entry) :
            [{ ...pending, id: crypto.randomUUID(), name }, ...old];
          await saveState({ ...state, savedLooks: looks });
        }
        if (formElement.isConnected && dialog.open) dialog.close();
        render();
        showToast(kind === 'move' ? '已更新存放位置' : kind === 'look' && !id ? '已保存到我的搭配' : '已保存');
      } catch (error) {
        message.textContent = error instanceof DOMException ? '保存失败，请检查设备存储空间' : error.message;
        message.hidden = false;
      } finally { submit.disabled = false; }
    });
  });

  dialog.addEventListener('cancel', event => {
    if (saving) event.preventDefault();
  });
  dialog.addEventListener('close', () => {
    if (dialog.open) return;
    stopCamera();
    clearPhotoPreview();
  });
  window.closeWardrobeDialog = () => {
    if (!dialog.open) return false;
    if (!saving) dialog.close();
    return true;
  };
  storage.load().then(data => {
    state = data;
    if (webTrial) {
      const anchor = state.items.some(item => item.name === '白色牛津衬衫' && item.bought === '2025-09-12' &&
        item.spot === '主卧衣柜 · 挂杆') && state.boxes.some(box => box.name === '冬衣箱' && box.place === '次卧衣柜顶层');
      if (anchor) {
        for (const item of state.items) {
          if (Object.hasOwn(demoKeys, item.name)) legacyDemo.add(item.id);
        }
      }
    }
    active = true;
    render();
    detectAi();
  }).catch(() => {
    main.innerHTML = empty('archive', '无法打开本地衣橱', '请关掉应用后重新打开。');
  });
})();
