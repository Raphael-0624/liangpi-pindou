/* 单页拼豆图纸编辑器：上传、即时调整、颜色筛选、橡皮、描边、镜像和存相册。 */
(function () {
  'use strict';
  const B = window.Bead;
  const $ = function (id) { return document.getElementById(id); };
  const BOARD_SIZES = [32, 52, 64, 96, 144];
  const COLOR_COUNTS = [12, 20, 30, 40];
  const DISPLAY_MODES = ['full', 'major', 'coords', 'plain'];
  const DISPLAY_ICONS = {
    full: './assets/icons/state-1.svg',
    major: './assets/icons/state-2.svg',
    coords: './assets/icons/state-3.svg',
    plain: './assets/icons/state-4.svg'
  };

  const S = {
    img: null,
    authorAvatar: null,
    source: null,
    cells: null,
    width: 52,
    height: 52,
    paletteId: 'mardMini',
    palette: null,
    beadMm: 2.6,
    colorCount: 30,
    denoise: true,
    removeBg: false,
    backgroundFeedback: '',
    display: 'full',
    tool: 'pan',
    selectedColor: -1,
    outlineColor: 0,
    history: [],
    redo: [],
    busy: false,
    diagnostics: null,
    renderFrame: 0,
    colorFrame: 0,
    pipeToken: 0,
    pointers: {},
    gesture: null,
    dragging: false,
    dragLast: null,
    erasing: false,
    eraseLast: null,
    sheetType: '',
    toastTimer: 0
  };

  let R = null;
  let scheduleRebuild = null;
  let ironingPreview = null;

  function toast(message) {
    const el = $('toast');
    el.textContent = message;
    el.classList.add('show');
    clearTimeout(S.toastTimer);
    S.toastTimer = setTimeout(function () { el.classList.remove('show'); }, 2200);
  }

  function tapAction(element, handler) {
    let lastTouchAt = 0;
    element.addEventListener('touchend', function (event) {
      if (!event.changedTouches || event.changedTouches.length !== 1) return;
      event.preventDefault();
      lastTouchAt = Date.now();
      handler.call(element, event);
    }, { passive: false });
    element.addEventListener('click', function (event) {
      if (Date.now() - lastTouchAt < 500) {
        event.preventDefault();
        return;
      }
      handler.call(element, event);
    });
  }

  function setBusy(value, text) {
    S.busy = !!value;
    $('canvasLoading').classList.toggle('show', S.busy);
    $('loadingText').textContent = text || '正在生成图纸…';
    syncRemoveBgButton();
    updateAutoCropButton();
  }

  function setAppHeight() {
    const height = window.visualViewport && window.visualViewport.height
      ? window.visualViewport.height
      : window.innerHeight;
    document.documentElement.style.setProperty('--app-height', Math.max(320, height) + 'px');
  }

  function currentPalette() {
    const all = B.allPalettes();
    return all[S.paletteId] || all.mardMini;
  }

  function scaledPalette() {
    const pal = currentPalette();
    return {
      id: pal.id,
      name: pal.name,
      note: pal.note,
      boards: pal.boards,
      cellMm: S.beadMm,
      colors: pal.colors
    };
  }

  function requestDraw() {
    if (!R || S.renderFrame) return;
    S.renderFrame = requestAnimationFrame(function () {
      S.renderFrame = 0;
      R.draw();
    });
  }

  function colorUsage() {
    if (!S.cells) return [];
    const pal = currentPalette();
    const counts = new Array(pal.colors.length).fill(0);
    for (let i = 0; i < S.cells.length; i++) {
      if (S.cells[i] >= 0) counts[S.cells[i]]++;
    }
    const list = [];
    for (let i = 0; i < counts.length; i++) {
      if (counts[i] > 0) {
        list.push({
          index: i,
          code: pal.colors[i].code,
          zh: pal.colors[i].zh,
          hex: pal.colors[i].hex,
          count: counts[i]
        });
      }
    }
    list.sort(function (a, b) { return b.count - a.count; });
    return list;
  }

  function buildColorList() {
    const usage = colorUsage();
    const list = $('colorList');
    if (!usage.length) {
      list.innerHTML = '';
      return;
    }
    let html = '';
    usage.forEach(function (item) {
      html += '<button type="button" class="color-item' + (S.selectedColor === item.index ? ' on' : '') +
        '" data-color="' + item.index + '">' +
        '<span class="color-ball" style="background:' + item.hex + '"></span>' +
        '<b>' + escapeHtml(item.code) + '</b><span>' + item.count + '</span></button>';
    });
    list.innerHTML = html;
    const buttons = list.querySelectorAll('[data-color]');
    for (let i = 0; i < buttons.length; i++) {
      buttons[i].addEventListener('click', function () {
        const index = Number(this.getAttribute('data-color'));
        S.selectedColor = S.selectedColor === index ? -1 : index;
        R.opts.solo = S.selectedColor;
        buildColorList();
        requestDraw();
      });
    }
  }

  function requestColorList() {
    if (S.colorFrame) return;
    S.colorFrame = requestAnimationFrame(function () {
      S.colorFrame = 0;
      buildColorList();
    });
  }

  function escapeHtml(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (char) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char];
    });
  }

  function rebuildOptions() {
    return {
      w: S.width,
      h: S.height,
      palette: scaledPalette(),
      k: S.colorCount,
      dither: 'none',
      sampling: 'smooth',
      brightness: 100,
      contrast: 100,
      saturation: 100,
      // 默认铺满画布；只有用户主动开启“去背景”时才移除连通背景。
      bgMode: S.removeBg ? 'flood' : 'none',
      backgroundTolerance: 12,
      maxSourceSide: 960,
      maxColors: S.colorCount,
      topK: S.colorCount <= 20 ? 5 : 6,
      spatial: true,
      spatialIterations: S.width * S.height > 12000 ? 2 : S.width * S.height > 6000 ? 3 : 4,
      smoothness: 0.35,
      edgeSigma: 0.12,
      // 描边由工具栏的增量操作完成，重新量化时不覆盖用户已有编辑。
      outlineOn: false,
      outlineW: 1,
      outlineIdx: S.outlineColor,
      denoise: S.denoise,
      // 非正方形图片等比完整放入正方形豆板，不裁切、不拉伸。
      cropToSubject: false,
      fitMode: 'contain',
      // 去背景只清除像素，不改变原图的豆板范围和构图。
      preserveFraming: S.removeBg
    };
  }

  function rebuild(action) {
    if (!S.img) return;
    const actionType = action && action.type ? action.type : '';
    const beforeAction = action && action.before ? action.before : null;
    const token = ++S.pipeToken;
    setBusy(true);
    setTimeout(function () {
      if (token !== S.pipeToken) return;
      const succeed = function (result) {
        if (token !== S.pipeToken) return;
        const backgroundRemoved = !!(
          result.diagnostics && result.diagnostics.backgroundRemoved > 0
        );
        if (actionType === 'removeBackground' && (!beforeAction || !backgroundRemoved)) {
          if (beforeAction) restoreSnapshot(beforeAction);
          S.backgroundFeedback = '';
          toast('未识别到可安全去除的背景');
          setBusy(false);
          return;
        }
        S.cells = result.cells;
        S.source = result.src || null;
        S.width = result.w;
        S.height = result.h;
        S.diagnostics = result.diagnostics || null;
        S.selectedColor = -1;
        S.backgroundFeedback = '';
        if (actionType === 'removeBackground') {
          S.removeBg = true;
          pushHistorySnapshot(beforeAction);
          toast('已去除背景');
        } else {
          S.history.length = 0;
          S.redo.length = 0;
        }
        syncRemoveBgButton();
        renderAll();
        buildColorList();
        setBusy(false);
      };
      const fail = function () {
        if (token !== S.pipeToken) return;
        S.backgroundFeedback = '';
        if (actionType === 'removeBackground' && beforeAction) {
          restoreSnapshot(beforeAction);
          toast('去除背景失败，请稍后重试');
        } else {
          toast('生成失败，请换一张图片试试');
        }
        setBusy(false);
      };
      try {
        const options = rebuildOptions();
        const pending = B.processImageAsync
          ? B.processImageAsync(S.img, options)
          : null;
        if (pending && typeof pending.then === 'function') {
          pending.then(succeed).catch(fail);
        } else {
          succeed(B.processImage(S.img, options));
        }
      } catch (error) {
        fail();
      }
    }, 35);
  }

  scheduleRebuild = B.debounce(rebuild, 110);

  function renderAll(preserveView) {
    updateAutoCropButton();
    if (!R) return;
    R.opts.mode = S.display;
    R.opts.grid = S.display === 'full';
    R.opts.majorGrid = S.display === 'full' || S.display === 'major';
    R.opts.codes = S.display !== 'plain';
    R.opts.ruler = true;
    R.opts.solo = S.selectedColor;
    R.opts.board = { w: S.width, h: S.height, show: false };
    if (S.cells) {
      R.setData(S.cells, S.width, S.height, scaledPalette());
      R.resize();
      if (!preserveView) R.fit();
    }
    requestDraw();
  }

  function showEditor() {
    $('landing').classList.add('hidden');
    $('workspace').classList.remove('hidden');
    document.body.classList.add('has-image');
  }

  function openIroningPreview() {
    if (!ironingPreview || !S.cells) {
      toast('请先生成图纸');
      return false;
    }
    ironingPreview.setData(S.cells, S.width, S.height, scaledPalette());
    return ironingPreview.open();
  }

  async function saveIroningPreview() {
    if (!ironingPreview || !ironingPreview.isOpen()) {
      toast('请先打开预览');
      return;
    }
    const button = $('btnSaveIronPreview');
    const originalText = button.textContent;
    button.disabled = true;
    button.textContent = '保存中…';
    try {
      const exported = ironingPreview.exportPng();
      if (!exported || !exported.dataUrl) {
        toast('没有可保存的预览内容');
        return;
      }
      const result = await B.platform.saveAlbum(exported.dataUrl);
      toast(result.ok ? '保存预览图成功' : (result.reason || '保存失败'));
    } catch (error) {
      toast('保存失败，请稍后重试');
    } finally {
      button.disabled = false;
      button.textContent = originalText;
    }
  }

  function loadFile(file) {
    if (!file || !/^image\//.test(file.type || '')) {
      toast('请选择图片文件');
      return;
    }
    const reader = new FileReader();
    reader.onload = function () {
      const image = new Image();
      image.onload = function () {
        S.img = image;
        S.source = null;
        S.removeBg = false;
        S.backgroundFeedback = '';
        syncRemoveBgButton();
        showEditor();
        rebuild();
      };
      image.onerror = function () { toast('图片读取失败，请换一张'); };
      image.src = String(reader.result || '');
    };
    reader.onerror = function () { toast('图片读取失败，请重试'); };
    reader.readAsDataURL(file);
  }

  function chooseImage() {
    $('imageInput').click();
    setTimeout(function () { $('imageInput').value = ''; }, 250);
  }

  function setTool(tool) {
    S.tool = tool;
    const buttons = document.querySelectorAll('[data-tool]');
    for (let i = 0; i < buttons.length; i++) {
      buttons[i].classList.toggle('on', buttons[i].getAttribute('data-tool') === tool);
    }
  }

  function syncRemoveBgButton() {
    const button = $('btnRemoveBg');
    if (!button) return;
    button.classList.remove('on');
    button.removeAttribute('aria-pressed');
    button.disabled = !S.img || S.busy || S.removeBg;
    button.setAttribute('aria-label', S.removeBg
      ? '背景已去除，可通过上一步恢复'
      : '去背景');
  }

  function removeBackgroundOnce() {
    if (!S.img || !S.cells || S.busy || S.removeBg) return;
    const before = captureSnapshot();
    if (!before) return;
    S.removeBg = true;
    S.backgroundFeedback = 'remove';
    syncRemoveBgButton();
    rebuild({ type: 'removeBackground', before: before });
  }

  function captureSnapshot() {
    if (!S.cells) return null;
    return {
      cells: S.cells.slice(),
      w: S.width,
      h: S.height,
      removeBg: !!S.removeBg,
      diagnostics: S.diagnostics
    };
  }

  function restoreSnapshot(snapshot) {
    if (!snapshot || !snapshot.cells) return;
    const dimensionsChanged = S.width !== snapshot.w || S.height !== snapshot.h;
    S.cells = snapshot.cells.slice();
    S.width = snapshot.w;
    S.height = snapshot.h;
    S.removeBg = !!snapshot.removeBg;
    S.diagnostics = snapshot.diagnostics || null;
    syncRemoveBgButton();
    updateSettingsSummary();
    renderAll(!dimensionsChanged);
    buildColorList();
  }

  function pushHistorySnapshot(snapshot, keepRedo) {
    if (!snapshot) return;
    S.history.push(snapshot);
    if (S.history.length > 60) S.history.shift();
    if (!keepRedo) S.redo.length = 0;
  }

  function pushHistory() {
    pushHistorySnapshot(captureSnapshot());
  }

  function undo() {
    if (!S.history.length || !S.cells) return;
    const current = captureSnapshot();
    if (!current) return;
    S.redo.push(current);
    const previous = S.history.pop();
    restoreSnapshot(previous);
  }

  function redo() {
    if (!S.redo.length || !S.cells) return;
    const current = captureSnapshot();
    if (!current) return;
    pushHistorySnapshot(current, true);
    const next = S.redo.pop();
    restoreSnapshot(next);
  }

  function eraseCell(x, y) {
    if (x < 0 || y < 0 || x >= S.width || y >= S.height) return;
    S.cells[y * S.width + x] = -1;
  }

  function lineCells(x0, y0, x1, y1, fn) {
    let dx = Math.abs(x1 - x0);
    let dy = Math.abs(y1 - y0);
    const sx = x0 < x1 ? 1 : -1;
    const sy = y0 < y1 ? 1 : -1;
    let error = dx - dy;
    while (true) {
      fn(x0, y0);
      if (x0 === x1 && y0 === y1) break;
      const doubled = 2 * error;
      if (doubled > -dy) { error -= dy; x0 += sx; }
      if (doubled < dx) { error += dx; y0 += sy; }
    }
  }

  function updateAutoCropButton() {
    const button = $('btnAutoCrop');
    if (!button) return;
    const result = S.cells && !S.busy && B.autoCropSquare
      ? B.autoCropSquare(S.cells, S.width, S.height)
      : null;
    const visible = !!(result && result.canCrop);
    button.hidden = !visible;
    button.disabled = !visible || S.busy;
  }

  function autoCrop() {
    if (!S.cells || S.busy || !B.autoCropSquare) return;
    const result = B.autoCropSquare(S.cells, S.width, S.height);
    if (!result || !result.canCrop) {
      updateAutoCropButton();
      toast('当前图纸已贴合内容');
      return;
    }
    pushHistory();
    S.cells = result.cells;
    S.width = result.w;
    S.height = result.h;
    updateSettingsSummary();
    renderAll(false);
    buildColorList();
    toast('已自动裁切');
  }

  function mirrorHorizontal() {
    if (!S.cells) return;
    pushHistory();
    const next = S.cells.slice();
    for (let y = 0; y < S.height; y++) {
      for (let x = 0; x < S.width; x++) {
        next[y * S.width + (S.width - 1 - x)] = S.cells[y * S.width + x];
      }
    }
    S.cells = next;
    renderAll(true);
    buildColorList();
    toast('已水平镜像');
  }

  function applyOutline() {
    if (!S.cells) return;
    const pal = currentPalette();
    let target = outlineWhiteIndex(pal);
    if (target < 0) {
      toast('当前色卡没有白色，无法描边');
      return;
    }
    S.outlineColor = target;
    $('outlineSwatch').style.background = pal.colors[target].hex;
    const sheetSwatch = document.querySelector('.outline-choice-swatch');
    if (sheetSwatch) sheetSwatch.style.background = pal.colors[target].hex;

    let minX = S.width;
    let minY = S.height;
    let maxX = -1;
    let maxY = -1;
    for (let y = 0; y < S.height; y++) {
      for (let x = 0; x < S.width; x++) {
        if (S.cells[y * S.width + x] < 0) continue;
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
    }
    if (maxX < minX || maxY < minY) {
      toast('没有可描边的内容');
      return;
    }

    const contentW = maxX - minX + 1;
    const contentH = maxY - minY + 1;
    let nextW = S.width;
    let nextH = S.height;
    if (S.width === S.height) {
      const side = Math.max(S.width, contentW + 2, contentH + 2);
      nextW = side;
      nextH = side;
    } else {
      nextW = Math.max(S.width, contentW + 2);
      nextH = Math.max(S.height, contentH + 2);
    }
    if (nextW > 200 || nextH > 200) {
      toast('豆板尺寸已达到上限，无法继续向外描边');
      return;
    }

    const offsetX = Math.floor((nextW - contentW) / 2) - minX;
    const offsetY = Math.floor((nextH - contentH) / 2) - minY;
    const base = new Int16Array(nextW * nextH);
    base.fill(-1);
    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        const value = S.cells[y * S.width + x];
        if (value < 0) continue;
        base[(y + offsetY) * nextW + x + offsetX] = value;
      }
    }

    let changed = false;
    const next = base.slice();
    for (let y = 0; y < nextH; y++) {
      for (let x = 0; x < nextW; x++) {
        const index = y * nextW + x;
        if (base[index] >= 0) continue;
        let near = false;
        for (let dy = -1; dy <= 1 && !near; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            const nx = x + dx;
            const ny = y + dy;
            if (nx < 0 || ny < 0 || nx >= nextW || ny >= nextH) continue;
            if (base[ny * nextW + nx] >= 0) {
              near = true;
              break;
            }
          }
        }
        if (near) {
          next[index] = target;
          changed = true;
        }
      }
    }
    if (!changed) {
      toast('没有空余像素，无法继续描边');
      return;
    }
    pushHistory();
    S.width = nextW;
    S.height = nextH;
    S.cells = next;
    updateSettingsSummary();
    renderAll(true);
    buildColorList();
    toast('已添加描边');
  }

  function setColorCount(count) {
    S.colorCount = count;
    const buttons = document.querySelectorAll('[data-color-count]');
    for (let i = 0; i < buttons.length; i++) {
      buttons[i].classList.toggle('on', Number(buttons[i].getAttribute('data-color-count')) === count);
    }
    updateSettingsSummary();
    scheduleRebuild();
  }

  function updateSettingsSummary() {
    $('settingColors').textContent = S.colorCount + '色';
    $('settingSize').textContent = S.width + '×' + S.height;
  }

  function refreshView() {
    requestAnimationFrame(function () {
      if (!R) return;
      R.resize();
      R.fit();
      requestDraw();
    });
  }

  function fitSheetToCanvas() {
    const sheet = $('sheet');
    const canvasCard = $('canvasCard');
    if (!sheet || !canvasCard) return;
    if (sheet.classList.contains('sheet-full')) {
      sheet.style.height = '';
      return;
    }
    const viewportHeight = window.visualViewport && window.visualViewport.height
      ? window.visualViewport.height
      : window.innerHeight;
    const bottomGap = parseFloat(window.getComputedStyle(sheet).bottom) || 0;
    const available = viewportHeight - bottomGap -
      canvasCard.getBoundingClientRect().bottom - 8;
    sheet.style.height = Math.max(1, Math.min(300, Math.floor(available))) + 'px';
  }

  function openSheet(type) {
    S.sheetType = type;
    if (type === 'settings') renderSettingsSheet();
    else if (type === 'outline') renderOutlineSheet();
    else if (type === 'info') renderInfoSheet();
    $('sheet').classList.toggle('sheet-full', type === 'settings' || type === 'info');
    fitSheetToCanvas();
    $('sheet').classList.add('open');
    $('sheet').setAttribute('aria-hidden', 'false');
    document.body.classList.add('drawer-open');
    refreshView();
  }

  function closeSheet() {
    S.sheetType = '';
    $('sheet').classList.remove('open');
    $('sheet').setAttribute('aria-hidden', 'true');
    document.body.classList.remove('drawer-open');
    refreshView();
  }

  function cmFor(size) {
    const cm = size * S.beadMm / 10;
    return cm < 10 ? cm.toFixed(1) : cm.toFixed(0);
  }

  function renderSettingsSheet() {
    $('sheetTitle').textContent = '图纸设置';
    let html = '<div class="sheet-section"><div class="sheet-section-title">颜色数量</div><div class="count-options">';
    COLOR_COUNTS.forEach(function (count) {
      html += '<button type="button" class="count-option' + (S.colorCount === count ? ' on' : '') +
        '" data-color-count="' + count + '">' + count + '色</button>';
    });
    html += '</div></div><div class="sheet-section"><div class="sheet-section-title">豆型与尺寸</div>';
    html += '<div class="bead-type-switch">' +
      '<button type="button" data-bead-mm="5" class="' + (S.beadMm === 5 ? 'on' : '') + '">5mm 标准豆</button>' +
      '<button type="button" data-bead-mm="2.6" class="' + (S.beadMm === 2.6 ? 'on' : '') + '">2.6mm 迷你豆</button>' +
      '</div><div class="size-options">';
    BOARD_SIZES.forEach(function (size) {
      html += '<button type="button" class="size-option' + (S.width === size && S.height === size ? ' on' : '') +
        '" data-board-size="' + size + '"><span class="radio"></span><span><b>' +
        size + '×' + size + '</b><span>约 ' + cmFor(size) + '×' + cmFor(size) + ' cm</span></span></button>';
    });
    html += '</div><div class="custom-size"><label>自定义</label>' +
      '<input id="customSize" type="number" min="8" max="200" inputmode="numeric" value="' +
      S.width + '"><span>×</span><span>' + S.height + '</span>' +
      '<button type="button" id="applyCustomSize">应用</button></div></div>';
    $('sheetBody').innerHTML = html;
    const countOptions = $('sheetBody').querySelectorAll('[data-color-count]');
    for (let i = 0; i < countOptions.length; i++) {
      countOptions[i].addEventListener('click', function () {
        setColorCount(Number(this.getAttribute('data-color-count')));
        const options = $('sheetBody').querySelectorAll('[data-color-count]');
        for (let j = 0; j < options.length; j++) {
          options[j].classList.toggle('on',
            Number(options[j].getAttribute('data-color-count')) === S.colorCount);
        }
      });
    }
    const types = $('sheetBody').querySelectorAll('[data-bead-mm]');
    for (let i = 0; i < types.length; i++) {
      types[i].addEventListener('click', function () {
        const beadMm = Number(this.getAttribute('data-bead-mm'));
        if (beadMm === S.beadMm) return;
        S.beadMm = beadMm;
        S.paletteId = beadMm === 2.6 ? 'mardMini' : 'mardStandard';
        S.palette = currentPalette();
        const white = outlineWhiteIndex(S.palette);
        S.outlineColor = white >= 0 ? white : 0;
        $('outlineSwatch').style.background = S.palette.colors[S.outlineColor].hex;
        renderSettingsSheet();
        scheduleRebuild();
      });
    }
    const options = $('sheetBody').querySelectorAll('[data-board-size]');
    for (let i = 0; i < options.length; i++) {
      options[i].addEventListener('click', function () {
        const size = Number(this.getAttribute('data-board-size'));
        S.width = size;
        S.height = size;
        updateSettingsSummary();
        renderSettingsSheet();
        scheduleRebuild();
      });
    }
    $('applyCustomSize').addEventListener('click', function () {
      const value = Math.max(8, Math.min(200, Number($('customSize').value) || 52));
      S.width = value;
      S.height = value;
      updateSettingsSummary();
      renderSettingsSheet();
      scheduleRebuild();
    });
  }

  function renderOutlineSheet() {
    $('sheetTitle').textContent = '描边颜色';
    const pal = currentPalette();
    const white = outlineWhiteIndex(pal);
    if (white < 0) {
      toast('当前色卡没有白色，无法描边');
      return;
    }
    let html = '<p class="sheet-note">描边使用 MARD H2 白色。点击“加一圈描边”会立即增加一圈；没有空余像素时不会修改图纸。</p>';
    html += '<div class="outline-choice"><span class="outline-choice-swatch" style="background:' +
      pal.colors[white].hex + '"></span><div><b>MARD ' + escapeHtml(pal.colors[white].code) +
      '</b><span>默认纯白</span></div></div>';
    html += '<button type="button" class="outline-apply" id="applyOutline">加一圈描边</button>';
    $('sheetBody').innerHTML = html;
    $('applyOutline').addEventListener('click', function () {
      applyOutline();
    });
  }

  function renderInfoSheet() {
    $('sheetTitle').textContent = '拼豆信息';
    const usage = colorUsage();
    const used = usage.reduce(function (sum, item) { return sum + item.count; }, 0);
    const total = S.width * S.height;
    const cmW = S.width * S.beadMm / 10;
    const cmH = S.height * S.beadMm / 10;
    let html = '<div class="info-grid">';
    html += '<div class="info-stat"><span>豆板尺寸</span><b>' + S.width + '×' + S.height + '</b></div>';
    html += '<div class="info-stat"><span>预估实际尺寸</span><b>' + cmW.toFixed(1) + '×' + cmH.toFixed(1) + ' cm</b></div>';
    html += '<div class="info-stat"><span>已用豆豆数</span><b>' + used + ' 颗</b></div>';
    html += '<div class="info-stat"><span>使用颜色</span><b>' + usage.length + ' 色</b></div>';
    html += '<div class="info-stat"><span>豆型</span><b>' + S.beadMm + ' mm</b></div>';
    html += '<div class="info-stat"><span>空余格数</span><b>' + Math.max(0, total - used) + '</b></div>';
    html += '</div><p class="sheet-note" style="margin-top:12px">实际尺寸按单颗豆直径估算，成品会受排版间距和熨烫程度影响。</p>';
    $('sheetBody').innerHTML = html;
  }

  function canvasPoint(event) {
    const rect = $('boardCanvas').getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  }

  function pointerDistance(a, b) {
    const dx = a.x - b.x;
    const dy = a.y - b.y;
    return Math.sqrt(dx * dx + dy * dy);
  }

  function pointerCenter(a, b) {
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  }

  function beginGesture() {
    const ids = Object.keys(S.pointers);
    if (ids.length < 2) return;
    const a = S.pointers[ids[0]];
    const b = S.pointers[ids[1]];
    S.gesture = {
      distance: Math.max(1, pointerDistance(a, b)),
      center: pointerCenter(a, b),
      scale: R.view.scale
    };
    S.erasing = false;
    S.dragging = false;
  }

  function bindCanvas() {
    const canvas = $('boardCanvas');
    canvas.addEventListener('pointerdown', function (event) {
      if (!S.cells || S.busy) return;
      event.preventDefault();
      const point = canvasPoint(event);
      S.pointers[event.pointerId] = point;
      try { canvas.setPointerCapture(event.pointerId); } catch (error) { }
      if (Object.keys(S.pointers).length >= 2) {
        beginGesture();
        return;
      }
      S.dragging = false;
      S.erasing = false;
      if (S.tool === 'eraser') {
        const hit = R.hit(point.x, point.y);
        if (hit) {
          pushHistory();
          S.erasing = true;
          S.eraseLast = { x: hit.x, y: hit.y };
          eraseCell(hit.x, hit.y);
          renderAll(true);
          requestColorList();
        }
      } else {
        S.dragging = true;
        S.dragLast = point;
      }
    });
    canvas.addEventListener('pointermove', function (event) {
      if (!S.cells) return;
      const point = canvasPoint(event);
      if (S.pointers[event.pointerId]) S.pointers[event.pointerId] = point;
      const ids = Object.keys(S.pointers);
      if (ids.length >= 2 && S.gesture) {
        event.preventDefault();
        const a = S.pointers[ids[0]];
        const b = S.pointers[ids[1]];
        const distance = Math.max(1, pointerDistance(a, b));
        const center = pointerCenter(a, b);
        const target = Math.max(1, Math.min(80, S.gesture.scale * distance / S.gesture.distance));
        const ratio = target / R.view.scale;
        R.view.ox = center.x - (S.gesture.center.x - R.view.ox) * ratio;
        R.view.oy = center.y - (S.gesture.center.y - R.view.oy) * ratio;
        R.view.scale = target;
        S.gesture.center = center;
        S.gesture.distance = distance;
        S.gesture.scale = target;
        requestDraw();
        return;
      }
      if (S.erasing && S.eraseLast) {
        event.preventDefault();
        const hit = R.hit(point.x, point.y);
        if (hit) {
          lineCells(S.eraseLast.x, S.eraseLast.y, hit.x, hit.y, eraseCell);
          S.eraseLast = { x: hit.x, y: hit.y };
          renderAll(true);
          requestColorList();
        }
        return;
      }
      if (S.dragging && S.dragLast) {
        event.preventDefault();
        R.view.ox += point.x - S.dragLast.x;
        R.view.oy += point.y - S.dragLast.y;
        S.dragLast = point;
        requestDraw();
      }
    });
    function pointerEnd(event) {
      delete S.pointers[event.pointerId];
      if (Object.keys(S.pointers).length < 2) S.gesture = null;
      if (S.erasing) {
        S.erasing = false;
        S.eraseLast = null;
        requestColorList();
      }
      S.dragging = false;
      S.dragLast = null;
    }
    canvas.addEventListener('pointerup', pointerEnd);
    canvas.addEventListener('pointercancel', pointerEnd);
    canvas.addEventListener('contextmenu', function (event) { event.preventDefault(); });
    canvas.addEventListener('wheel', function (event) {
      if (!S.cells) return;
      event.preventDefault();
      const point = canvasPoint(event);
      R.zoomAt(point.x, point.y, event.deltaY < 0 ? 1.14 : 1 / 1.14);
      requestDraw();
    }, { passive: false });
    canvas.addEventListener('dblclick', function () {
      if (!S.cells) return;
      R.fit();
      requestDraw();
    });
  }

  function cycleDisplay() {
    const index = DISPLAY_MODES.indexOf(S.display);
    S.display = DISPLAY_MODES[(index + 1) % DISPLAY_MODES.length];
    $('displayIcon').setAttribute('src', DISPLAY_ICONS[S.display]);
    renderAll();
    toast(S.display === 'full' ? '显示完整网格、坐标与编号' :
      S.display === 'major' ? '隐藏小格子灰线' :
        S.display === 'coords' ? '隐藏全部网格线' : '已隐藏格内编号');
  }

  function outlineWhiteIndex(pal) {
    for (let i = 0; i < pal.colors.length; i++) {
      if (pal.colors[i].code === 'H2') return i;
    }
    for (let i = 0; i < pal.colors.length; i++) {
      if (/^#ffffff$/i.test(pal.colors[i].hex)) return i;
    }
    return -1;
  }

  async function saveToAlbum() {
    if (!S.cells) {
      toast('先上传一张图片');
      return;
    }
    setBusy(true, '正在生成图片…');
    await new Promise(function (resolve) { setTimeout(resolve, 40); });
    try {
      const dataUrl = B.exporter.pattern({
        cells: S.cells,
        w: S.width,
        h: S.height,
        palette: scaledPalette(),
        name: '凉皮拼豆',
        authorAvatar: S.authorAvatar && S.authorAvatar.complete ? S.authorAvatar : null,
        board: { w: S.width, h: S.height, show: false }
      }, S.display);
      const result = await B.platform.saveAlbum(dataUrl);
      toast(result.ok ? '保存成功' : (result.reason || '保存失败'));
    } catch (error) {
      toast('保存失败，请稍后重试');
    }
    setBusy(false);
  }

  function openAuthorCard() {
    $('authorModal').classList.add('open');
    $('authorModal').setAttribute('aria-hidden', 'false');
  }

  function closeAuthorCard() {
    $('authorModal').classList.remove('open');
    $('authorModal').setAttribute('aria-hidden', 'true');
  }

  async function saveAuthorCard() {
    const button = $('btnSaveAuthorCard');
    const image = $('authorCard');
    if (!image.complete || !image.naturalWidth) {
      toast('作者图片尚未加载完成');
      return;
    }
    button.disabled = true;
    button.textContent = '保存中…';
    try {
      const canvas = document.createElement('canvas');
      canvas.width = image.naturalWidth;
      canvas.height = image.naturalHeight;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(image, 0, 0);
      const result = await B.platform.saveAlbum(canvas.toDataURL('image/jpeg', .92));
      toast(result.ok ? '作者信息已保存到相册' : (result.reason || '保存失败'));
    } catch (error) {
      toast('保存失败，请稍后重试');
    }
    button.disabled = false;
    button.textContent = '保存';
  }

  function bindEvents() {
    $('btnStartUpload').addEventListener('click', chooseImage);
    $('btnChangeImage').addEventListener('click', chooseImage);
    $('imageInput').addEventListener('change', function () {
      if (this.files && this.files[0]) loadFile(this.files[0]);
    });
    $('btnSave').addEventListener('click', saveToAlbum);
    $('btnPreview').addEventListener('click', openIroningPreview);
    $('ironPreviewClose').addEventListener('click', function () {
      if (ironingPreview) ironingPreview.close();
    });
    $('ironPreviewBackdrop').addEventListener('click', function () {
      if (ironingPreview) ironingPreview.close();
    });
    $('btnSaveIronPreview').addEventListener('click', saveIroningPreview);
    $('btnUndo').addEventListener('click', undo);
    $('btnRedo').addEventListener('click', redo);
    tapAction($('btnAutoCrop'), autoCrop);
    $('btnDisplay').addEventListener('click', cycleDisplay);
    $('btnMirror').addEventListener('click', mirrorHorizontal);
    $('btnRemoveBg').addEventListener('click', removeBackgroundOnce);
    tapAction($('btnOutline'), applyOutline);
    tapAction($('btnInfo'), function () { openSheet('info'); });
    $('btnDenoise').addEventListener('click', function () {
      S.denoise = !S.denoise;
      this.classList.toggle('on', S.denoise);
      scheduleRebuild();
    });
    const tools = document.querySelectorAll('[data-tool]');
    for (let i = 0; i < tools.length; i++) {
      tools[i].addEventListener('click', function () {
        setTool(this.getAttribute('data-tool'));
      });
    }
    tapAction($('btnSettings'), function () { openSheet('settings'); });
    $('sheetClose').addEventListener('click', closeSheet);
    $('btnAuthor').addEventListener('click', openAuthorCard);
    tapAction($('btnBrandAuthor'), openAuthorCard);
    $('authorBackdrop').addEventListener('click', closeAuthorCard);
    $('btnCloseAuthorCard').addEventListener('click', closeAuthorCard);
    $('btnSaveAuthorCard').addEventListener('click', saveAuthorCard);
    window.addEventListener('resize', function () {
      setAppHeight();
      if (R) { R.resize(); R.fit(); requestDraw(); }
      if (S.sheetType) fitSheetToCanvas();
      if (ironingPreview && ironingPreview.isOpen()) ironingPreview.resize();
    });
    if (window.visualViewport) {
      window.visualViewport.addEventListener('resize', function () {
        setAppHeight();
        if (R) { R.resize(); R.fit(); requestDraw(); }
        if (S.sheetType) fitSheetToCanvas();
        if (ironingPreview && ironingPreview.isOpen()) ironingPreview.resize();
      });
    }
  }

  function boot() {
    setAppHeight();
    S.palette = currentPalette();
    S.beadMm = S.palette.cellMm || 2.6;
    R = new B.Renderer($('boardCanvas'));
    R.opts.dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (B.IroningPreview) {
      ironingPreview = new B.IroningPreview({
        root: $('ironPreviewModal'),
        stage: $('ironPreviewStage'),
        baseCanvas: $('ironPreviewBase'),
        textureCanvas: $('ironPreviewTexture'),
        nameEl: $('ironPresetName'),
        hintEl: $('ironPresetHint')
      });
      B.openIroningPreview = openIroningPreview;
      B.setIroningPreset = function (presetId) {
        return ironingPreview ? ironingPreview.setPreset(presetId) : false;
      };
      B.exportIroningPreview = function () {
        return ironingPreview ? ironingPreview.exportPng() : null;
      };
      B.saveIroningPreview = saveIroningPreview;
      B.toggleIroningPreview = function (force) {
        if (!ironingPreview) return false;
        const shouldOpen = typeof force === 'boolean' ? force : !ironingPreview.isOpen();
        if (shouldOpen) openIroningPreview();
        else ironingPreview.close();
        return shouldOpen;
      };
    }
    S.authorAvatar = new Image();
    S.authorAvatar.src = './assets/author-avatar.png';
    bindCanvas();
    bindEvents();
    B.platform.applyWindowInsets();
    $('displayIcon').setAttribute('src', DISPLAY_ICONS[S.display]);
    syncRemoveBgButton();
    updateAutoCropButton();
    updateSettingsSummary();
    const white = outlineWhiteIndex(currentPalette());
    S.outlineColor = white >= 0 ? white : 0;
    $('outlineSwatch').style.background = currentPalette().colors[S.outlineColor].hex;
    R.resize();
    R.draw();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
