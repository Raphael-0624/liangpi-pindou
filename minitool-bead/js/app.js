/* 单页拼豆图纸编辑器：上传、即时调整、颜色筛选、橡皮、描边、镜像和存相册。 */
(function () {
  'use strict';
  const B = window.Bead;
  const $ = function (id) { return document.getElementById(id); };
  const BOARD_SIZES = [32, 52, 64, 78, 104, 144];
  const COLOR_COUNTS = [12, 20, 30, 40];
  const DETAIL_LABELS = ['极简', '柔和', '自然', '标准', '清晰', '精细', '极致'];
  const ADJUST_DEFAULTS = { detail: 3 };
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
    adjust: { detail: ADJUST_DEFAULTS.detail },
    adjustApplied: { detail: ADJUST_DEFAULTS.detail },
    adjustDirty: false,
    adjustPending: false,
    previewCells: null,
    baseCells: null,
    paletteIndexes: null,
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
  const preparedAlbum = { pattern: null, preview: null, author: null };
  const preparingAlbum = { pattern: null, preview: null, author: null };
  const albumVersion = { pattern: 0, preview: 0, author: 0 };
  let patternAlbumTimer = 0;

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
      // 格内高方差时用 2-means 主导色采样，避免面积平均把边缘糊成灰过渡。
      detailSampling: 'auto',
      detailStrength: 0.7,
      // 根据原图聚类选择最多 N 个色卡色，避免先铺满再按面积删色。
      adaptivePalette: true,
      autoContrast: true,
      // 自动对比度与饱和度作为固定画质基线，滑杆只对最终豆色做后处理。
      autoContrastStrength: 0.65,
      saturationBoost: 1.06,
      postDetailLevel: S.adjust.detail,
      sharpen: false,
      spatial: true,
      spatialIterations: S.width * S.height > 12000 ? 2 : S.width * S.height > 6000 ? 3 : 4,
      smoothness: 0.35,
      edgeSigma: 0.12,
      // 描边由工具栏的增量操作完成，重新量化时不覆盖用户已有编辑。
      outlineOn: false,
      outlineW: 1,
      outlineIdx: S.outlineColor,
      denoise: true,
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
      let adjustAtBuild = null;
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
        if (adjustAtBuild) S.adjustApplied = adjustAtBuild;
        S.cells = result.cells;
        S.baseCells = result.baseCells || result.cells.slice();
        S.source = result.src || null;
        S.width = result.w;
        S.height = result.h;
        S.paletteIndexes = result.paletteIndexes || null;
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
        S.adjustPending = false;
        if (S.adjustDirty) applyAdjustPreview();
        else clearAdjustPreview(true);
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
        S.adjustPending = false;
        if (!S.adjustDirty) clearAdjustPreview(true);
        setBusy(false);
      };
      try {
        const options = rebuildOptions();
        adjustAtBuild = {
          detail: S.adjust.detail
        };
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

  function albumAvailable() {
    return !!(B.platform && B.platform.available && B.platform.available()
      && typeof B.platform.prepareAlbum === 'function');
  }

  function invalidateAlbum(type) {
    albumVersion[type]++;
    preparedAlbum[type] = null;
    preparingAlbum[type] = null;
    if (type === 'pattern' && patternAlbumTimer) {
      clearTimeout(patternAlbumTimer);
      patternAlbumTimer = 0;
    }
  }

  function prepareAlbumFor(type, dataUrl) {
    const version = albumVersion[type];
    if (!dataUrl || !B.platform || typeof B.platform.prepareAlbum !== 'function') {
      const unavailable = { ok: false, reason: '当前环境不支持保存到相册' };
      preparedAlbum[type] = unavailable;
      return Promise.resolve(unavailable);
    }
    let pending;
    try {
      pending = B.platform.prepareAlbum(dataUrl);
    } catch (error) {
      pending = Promise.reject(error);
    }
    const preparedPending = Promise.resolve(pending).then(function (result) {
      const prepared = result && result.ok
        ? result
        : { ok: false, reason: (result && result.reason) || '保存失败，请稍后重试' };
      if (version === albumVersion[type]) {
        preparedAlbum[type] = prepared;
        preparingAlbum[type] = null;
      }
      return prepared;
    }, function () {
      const failed = { ok: false, reason: '保存失败，请稍后重试' };
      if (version === albumVersion[type]) {
        preparedAlbum[type] = failed;
        preparingAlbum[type] = null;
      }
      return failed;
    });
    preparingAlbum[type] = preparedPending;
    return preparedPending;
  }

  function patternDataUrl() {
    return B.exporter.pattern({
      cells: S.cells,
      w: S.width,
      h: S.height,
      palette: scaledPalette(),
      name: '凉皮拼豆',
      sourceImage: S.img,
      authorAvatar: S.authorAvatar && S.authorAvatar.complete ? S.authorAvatar : null,
      board: { w: S.width, h: S.height, show: false }
    }, S.display);
  }

  function preparePatternAlbum() {
    return prepareAlbumFor('pattern', patternDataUrl());
  }

  function schedulePatternAlbum() {
    invalidateAlbum('pattern');
    if (!S.cells || !albumAvailable()) return;
    const version = albumVersion.pattern;
    patternAlbumTimer = setTimeout(function () {
      patternAlbumTimer = 0;
      if (version !== albumVersion.pattern || !S.cells || S.busy) return;
      try {
        preparePatternAlbum();
      } catch (error) {
        /* 用户点击保存时会重新准备。 */
      }
    }, 900);
  }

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
      R.setData(S.previewCells || S.cells, S.width, S.height, scaledPalette());
      R.resize();
      if (!preserveView) R.fit();
    }
    schedulePatternAlbum();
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
    if (S.adjustDirty || S.adjustPending) {
      toast('正在生成调整后的图纸，请稍候');
      return false;
    }
    invalidateAlbum('preview');
    ironingPreview.setData(S.cells, S.width, S.height, scaledPalette(), S.img);
    const opened = ironingPreview.open();
    if (opened) {
      requestAnimationFrame(function () {
        requestAnimationFrame(preparePreviewAlbum);
      });
    }
    return opened;
  }

  function preparePreviewAlbum() {
    const button = $('btnSaveIronPreview');
    if (!ironingPreview || !ironingPreview.isOpen() || !albumAvailable()) {
      if (button) {
        button.disabled = false;
        button.textContent = '保存';
      }
      return;
    }
    let exported;
    try {
      exported = ironingPreview.exportJpg();
    } catch (error) {
      exported = null;
    }
    if (!exported || !exported.dataUrl) {
      button.disabled = false;
      button.textContent = '保存';
      toast('没有可保存的预览内容');
      return;
    }
    const version = albumVersion.preview;
    button.disabled = true;
    button.textContent = '准备中…';
    prepareAlbumFor('preview', exported.dataUrl).then(function (result) {
      if (version !== albumVersion.preview || !ironingPreview.isOpen()) return;
      button.disabled = false;
      button.textContent = '保存';
      if (!result.ok) toast(result.reason || '保存失败，请稍后重试');
    });
  }

  function saveIroningPreview() {
    if (!ironingPreview || !ironingPreview.isOpen()) {
      toast('请先打开预览');
      return;
    }
    if (!albumAvailable()) {
      toast('请在小红书小工具内保存到相册');
      return;
    }
    const button = $('btnSaveIronPreview');
    const prepared = preparedAlbum.preview;
    if (!prepared) {
      if (preparingAlbum.preview) {
        toast('图片正在准备，请稍候再点保存');
      } else {
        toast('正在准备图片，请稍候');
        preparePreviewAlbum();
      }
      return;
    }
    if (!prepared.ok || !prepared.api || !prepared.filePath) {
      toast(prepared.reason || '保存失败，请稍后重试');
      return;
    }
    button.disabled = true;
    button.textContent = '保存中…';
    const done = function () {
      button.disabled = false;
      button.textContent = '保存';
    };
    Promise.resolve(prepared.api.saveImageToPhotosAlbum({
      filePath: prepared.filePath
    })).then(function () {
      toast('保存预览图成功');
      done();
    }, function (error) {
      toast((error && (error.errMsg || error.message)) || '保存失败，请稍后重试');
      done();
    });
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
      baseCells: S.baseCells ? S.baseCells.slice() : null,
      paletteIndexes: S.paletteIndexes ? S.paletteIndexes.slice() : null,
      detail: S.adjust.detail,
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
    S.baseCells = snapshot.baseCells ? snapshot.baseCells.slice() : null;
    S.paletteIndexes = snapshot.paletteIndexes || null;
    if (typeof snapshot.detail === 'number') S.adjust.detail = snapshot.detail;
    S.adjustApplied.detail = S.adjust.detail;
    S.adjustDirty = false;
    S.previewCells = null;
    S.width = snapshot.w;
    S.height = snapshot.h;
    S.removeBg = !!snapshot.removeBg;
    S.diagnostics = snapshot.diagnostics || null;
    syncRemoveBgButton();
    if (S.sheetType === 'adjust') renderAdjustSheet();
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
    if (S.baseCells && S.baseCells.length === S.cells.length) {
      S.baseCells[y * S.width + x] = -1;
    }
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
    if (S.baseCells) {
      const baseResult = B.autoCropSquare(S.baseCells, S.width, S.height);
      S.baseCells = baseResult && baseResult.canCrop ? baseResult.cells : null;
    }
    S.width = result.w;
    S.height = result.h;
    renderAll(false);
    buildColorList();
    toast('已自动裁切');
  }

  function mirrorHorizontal() {
    if (!S.cells) return;
    pushHistory();
    const next = S.cells.slice();
    const nextBase = S.baseCells && S.baseCells.length === S.cells.length
      ? S.baseCells.slice()
      : null;
    for (let y = 0; y < S.height; y++) {
      for (let x = 0; x < S.width; x++) {
        next[y * S.width + (S.width - 1 - x)] = S.cells[y * S.width + x];
        if (nextBase) {
          nextBase[y * S.width + (S.width - 1 - x)] = S.baseCells[y * S.width + x];
        }
      }
    }
    S.cells = next;
    if (nextBase) S.baseCells = nextBase;
    renderAll(true);
    buildColorList();
    toast('已水平镜像');
  }

  function expandOutline(cells, width, height, target) {
    let minX = width;
    let minY = height;
    let maxX = -1;
    let maxY = -1;
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        if (cells[y * width + x] < 0) continue;
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
    }
    if (maxX < minX || maxY < minY) return null;

    const contentW = maxX - minX + 1;
    const contentH = maxY - minY + 1;
    let nextW = width;
    let nextH = height;
    if (width === height) {
      const side = Math.max(width, contentW + 2, contentH + 2);
      nextW = side;
      nextH = side;
    } else {
      nextW = Math.max(width, contentW + 2);
      nextH = Math.max(height, contentH + 2);
    }

    const offsetX = Math.floor((nextW - contentW) / 2) - minX;
    const offsetY = Math.floor((nextH - contentH) / 2) - minY;
    const base = new Int16Array(nextW * nextH);
    base.fill(-1);
    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        const value = cells[y * width + x];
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
    return {
      cells: next,
      width: nextW,
      height: nextH,
      changed: changed
    };
  }

  function applyOutline() {
    if (!S.cells) return;
    const pal = currentPalette();
    const target = outlineWhiteIndex(pal);
    if (target < 0) {
      toast('当前色卡没有白色，无法描边');
      return;
    }
    S.outlineColor = target;
    $('outlineSwatch').style.background = pal.colors[target].hex;
    const sheetSwatch = document.querySelector('.outline-choice-swatch');
    if (sheetSwatch) sheetSwatch.style.background = pal.colors[target].hex;

    const expanded = expandOutline(S.cells, S.width, S.height, target);
    if (!expanded) {
      toast('没有可描边的内容');
      return;
    }
    if (expanded.width > 200 || expanded.height > 200) {
      toast('豆板尺寸已达到上限，无法继续向外描边');
      return;
    }
    if (!expanded.changed) {
      toast('没有空余像素，无法继续描边');
      return;
    }
    const baseExpanded = S.baseCells && S.baseCells.length === S.cells.length
      ? expandOutline(S.baseCells, S.width, S.height, target)
      : null;
    pushHistory();
    S.width = expanded.width;
    S.height = expanded.height;
    S.cells = expanded.cells;
    S.baseCells = baseExpanded &&
      baseExpanded.width === expanded.width &&
      baseExpanded.height === expanded.height
      ? baseExpanded.cells
      : null;
    renderAll(true);
    buildColorList();
    toast('已添加描边');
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
    const viewportHeight = window.visualViewport && window.visualViewport.height
      ? window.visualViewport.height
      : window.innerHeight;
    const bottomGap = parseFloat(window.getComputedStyle(sheet).bottom) || 0;
    const available = viewportHeight - bottomGap -
      canvasCard.getBoundingClientRect().bottom - 8;
    if (sheet.classList.contains('sheet-info')) {
      sheet.style.height = 'auto';
      const naturalHeight = sheet.offsetHeight;
      const limit = Math.max(140, Math.min(460, viewportHeight - bottomGap - 16));
      sheet.style.height = Math.max(120, Math.min(naturalHeight, limit)) + 'px';
      return;
    }
    if (sheet.classList.contains('sheet-adjust')) {
      sheet.style.height = Math.max(150, Math.min(330, Math.floor(available))) + 'px';
      return;
    }
    sheet.style.height = Math.max(1, Math.min(300, Math.floor(available))) + 'px';
  }

  function openSheet(type) {
    if (S.sheetType === 'adjust' && type !== 'adjust') {
      if (S.adjustDirty) commitAdjust();
      else if (!S.adjustPending) clearAdjustPreview();
    }
    S.sheetType = type;
    if (type === 'adjust') renderAdjustSheet();
    else if (type === 'outline') renderOutlineSheet();
    else if (type === 'info') renderInfoSheet();
    $('sheet').classList.toggle('sheet-adjust', type === 'adjust');
    $('sheet').classList.toggle('sheet-info', type === 'info');
    fitSheetToCanvas();
    $('sheet').classList.add('open');
    $('sheet').setAttribute('aria-hidden', 'false');
    document.body.classList.add('drawer-open');
    refreshView();
  }

  function closeSheet() {
    if (S.sheetType === 'adjust') {
      if (S.adjustDirty) commitAdjust();
      else if (!S.adjustPending) clearAdjustPreview();
    }
    S.sheetType = '';
    $('sheet').classList.remove('sheet-adjust');
    $('sheet').classList.remove('sheet-info');
    $('sheet').classList.remove('open');
    $('sheet').setAttribute('aria-hidden', 'true');
    document.body.classList.remove('drawer-open');
    refreshView();
  }

  function adjustInputId(key) {
    return 'adjust' + key.charAt(0).toUpperCase() + key.slice(1);
  }

  function updateAdjustControl(key) {
    const id = adjustInputId(key);
    const input = $(id);
    let value;
    let max;
    let text = '';
    if (key === 'detail') {
      value = S.adjust.detail;
      max = 6;
      text = DETAIL_LABELS[value];
    } else if (key === 'color') {
      const index = Math.max(0, COLOR_COUNTS.indexOf(S.colorCount));
      value = index;
      max = COLOR_COUNTS.length - 1;
      text = COLOR_COUNTS[index] + ' 色';
    } else {
      let index = BOARD_SIZES.indexOf(S.width);
      if (index < 0) index = 1;
      value = index;
      max = BOARD_SIZES.length - 1;
      text = S.width + ' × ' + S.height;
    }
    if (input) {
      input.value = value;
      const percent = max ? value / max * 100 : 0;
      input.style.setProperty('--fill', percent + '%');
      input.setAttribute('aria-valuetext', text);
    }
    const label = $(id + 'Value');
    if (label) label.textContent = text;
    const tickRoot = $(id + 'Ticks');
    if (tickRoot) {
      const items = tickRoot.querySelectorAll('[data-tick]');
      for (let i = 0; i < items.length; i++) {
        items[i].classList.toggle('on', Number(items[i].getAttribute('data-tick')) === value);
      }
    }
    const stopRoot = $(id + 'Stops');
    if (stopRoot) {
      const stops = stopRoot.querySelectorAll('[data-stop]');
      for (let i = 0; i < stops.length; i++) {
        stops[i].classList.toggle('on', Number(stops[i].getAttribute('data-stop')) === value);
      }
    }
  }

  function applyAdjustPreview() {
    if (!S.baseCells || S.baseCells.length !== S.width * S.height || !R) return;
    const adjusted = B.engine.applyFinalAdjustments(
      S.baseCells,
      scaledPalette(),
      S.width,
      S.height,
      S.adjust.detail,
      S.paletteIndexes
    );
    S.previewCells = adjusted === S.baseCells ? S.baseCells.slice() : adjusted;
    R.setData(S.previewCells, S.width, S.height, scaledPalette());
    requestDraw();
  }

  function clearAdjustPreview(redraw) {
    if (S.adjustDirty) return;
    S.previewCells = null;
    if (redraw !== false && S.cells && R) {
      R.setData(S.cells, S.width, S.height, scaledPalette());
      requestDraw();
    }
  }

  function commitAdjust() {
    if (!S.adjustDirty) return;
    S.adjustDirty = false;
    if (S.adjustPending || S.busy) {
      S.adjustPending = true;
      scheduleRebuild();
      return;
    }
    if (S.previewCells) {
      S.cells = S.previewCells;
      S.previewCells = null;
    }
    S.adjustApplied.detail = S.adjust.detail;
    renderAll(true);
    buildColorList();
  }

  function adjustTicks(id, values, current, detail) {
    let html = '<div class="adjust-ticks' + (detail ? ' detail-ticks' : '') + '" id="' + id + 'Ticks">';
    values.forEach(function (value, index) {
      html += '<span data-tick="' + index + '"' + (index === current ? ' class="on"' : '') + '>' +
        value + '</span>';
    });
    return html + '</div>';
  }

  function adjustStops(id, values, current) {
    let html = '<div class="adjust-stops" id="' + id + 'Stops" aria-hidden="true">';
    values.forEach(function (value, index) {
      const percent = values.length > 1 ? index / (values.length - 1) * 100 : 0;
      html += '<i data-stop="' + index + '"' + (index === current ? ' class="on"' : '') +
        ' style="left:' + percent + '%"></i>';
    });
    return html + '</div>';
  }

  function renderAdjustSheet() {
    const colorIndex = Math.max(0, COLOR_COUNTS.indexOf(S.colorCount));
    let sizeIndex = BOARD_SIZES.indexOf(S.width);
    if (sizeIndex < 0) sizeIndex = 1;
    $('sheetTitle').textContent = '图像调整';
    let html = '<div class="adjust-row"><div class="adjust-label"><span>细节</span>' +
      '<b id="adjustDetailValue">' + DETAIL_LABELS[S.adjust.detail] + '</b></div>' +
      '<div class="adjust-slider">' +
      adjustStops('adjustDetail', DETAIL_LABELS, S.adjust.detail) +
      '<input class="adjust-range" id="adjustDetail" type="range" min="0" max="6" step="1" value="' +
      S.adjust.detail + '" aria-label="细节">' +
      '</div>' +
      adjustTicks('adjustDetail', DETAIL_LABELS, S.adjust.detail, true) + '</div>';
    html += '<div class="adjust-row"><div class="adjust-label"><span>颜色</span>' +
      '<b id="adjustColorValue">' + COLOR_COUNTS[colorIndex] + ' 色</b></div>' +
      '<div class="adjust-slider">' +
      adjustStops('adjustColor', COLOR_COUNTS, colorIndex) +
      '<input class="adjust-range" id="adjustColor" type="range" min="0" max="' +
      (COLOR_COUNTS.length - 1) + '" step="1" value="' + colorIndex + '" aria-label="颜色数量">' +
      '</div>' +
      adjustTicks('adjustColor', COLOR_COUNTS, colorIndex, false) + '</div>';
    html += '<div class="adjust-row"><div class="adjust-label"><span>尺寸</span>' +
      '<b id="adjustSizeValue">' + S.width + ' × ' + S.height + '</b></div>' +
      '<div class="adjust-slider">' +
      adjustStops('adjustSize', BOARD_SIZES, sizeIndex) +
      '<input class="adjust-range" id="adjustSize" type="range" min="0" max="' +
      (BOARD_SIZES.length - 1) + '" step="1" value="' + sizeIndex + '" aria-label="尺寸">' +
      '</div>' +
      adjustTicks('adjustSize', BOARD_SIZES, sizeIndex, false) + '</div>';
    html += '<div class="adjust-foot">' +
      '<button type="button" class="adjust-reset" id="adjustReset">恢复默认</button></div>';
    $('sheetBody').innerHTML = html;
    updateAdjustControl('detail');
    updateAdjustControl('color');
    updateAdjustControl('size');
    const detailInput = $('adjustDetail');
    detailInput.addEventListener('input', function () {
      S.adjust.detail = Number(this.value);
      updateAdjustControl('detail');
      applyAdjustPreview();
      S.adjustDirty = true;
    });
    detailInput.addEventListener('change', commitAdjust);
    detailInput.addEventListener('pointerup', commitAdjust);
    detailInput.addEventListener('pointercancel', commitAdjust);
    detailInput.addEventListener('touchend', commitAdjust);
    const colorInput = $('adjustColor');
    colorInput.addEventListener('input', function () {
      const index = Number(this.value);
      S.colorCount = COLOR_COUNTS[index];
      updateAdjustControl('color');
      S.adjustDirty = false;
      S.previewCells = null;
      S.adjustPending = true;
      scheduleRebuild();
    });
    const sizeInput = $('adjustSize');
    sizeInput.addEventListener('input', function () {
      const index = Number(this.value);
      S.width = BOARD_SIZES[index];
      S.height = BOARD_SIZES[index];
      updateAdjustControl('size');
      S.adjustDirty = false;
      S.previewCells = null;
      S.adjustPending = true;
      scheduleRebuild();
    });
    $('adjustReset').addEventListener('click', function () {
      if (S.adjust.detail === ADJUST_DEFAULTS.detail &&
          S.colorCount === 30 && S.width === 52 && S.height === 52) {
        return;
      }
      S.adjust.detail = ADJUST_DEFAULTS.detail;
      S.colorCount = 30;
      S.width = 52;
      S.height = 52;
      updateAdjustControl('detail');
      updateAdjustControl('color');
      updateAdjustControl('size');
      S.adjustDirty = false;
      S.previewCells = null;
      S.adjustPending = true;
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
    const miniW = S.width * 2.6 / 10;
    const miniH = S.height * 2.6 / 10;
    const standardW = S.width * 5 / 10;
    const standardH = S.height * 5 / 10;
    let html = '<div class="info-grid">';
    html += '<div class="info-stat"><span>豆板尺寸</span><b>' + S.width + '×' + S.height + '</b></div>';
    html += '<div class="info-stat"><span>迷你豆 2.6mm</span><b>' + miniW.toFixed(1) + '×' + miniH.toFixed(1) + ' cm</b></div>';
    html += '<div class="info-stat"><span>标准豆 5mm</span><b>' + standardW.toFixed(1) + '×' + standardH.toFixed(1) + ' cm</b></div>';
    html += '<div class="info-stat"><span>已用豆豆数</span><b>' + used + ' 颗</b></div>';
    html += '<div class="info-stat"><span>使用颜色</span><b>' + usage.length + ' 色</b></div>';
    html += '<div class="info-stat"><span>空余格数</span><b>' + Math.max(0, total - used) + '</b></div>';
    html += '</div><p class="sheet-note" style="margin-top:12px">迷你豆按 2.6mm、标准豆按 5mm 估算，成品会受排版间距和熨烫程度影响。</p>';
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

  function saveToAlbum() {
    if (!S.cells) {
      toast('先上传一张图片');
      return;
    }
    if (S.adjustDirty || S.adjustPending) {
      toast('正在生成调整后的图纸，请稍候');
      return;
    }
    if (!albumAvailable()) {
      toast('请在小红书小工具内保存到相册');
      return;
    }
    const prepared = preparedAlbum.pattern;
    if (!prepared) {
      if (preparingAlbum.pattern) {
        toast('图片正在准备，请稍候再点保存');
        preparingAlbum.pattern.then(function (result) {
          toast(result.ok ? '图片已准备好，请再点一次“存相册”' : (result.reason || '准备保存图片失败'));
        });
      } else {
        toast('正在准备图片，请稍候');
        let pending;
        try {
          pending = preparePatternAlbum();
        } catch (error) {
          toast('保存失败，请稍后重试');
          return;
        }
        pending.then(function (result) {
          toast(result.ok ? '图片已准备好，请再点一次“存相册”' : (result.reason || '准备保存图片失败'));
        });
      }
      return;
    }
    if (!prepared.ok || !prepared.api || !prepared.filePath) {
      toast(prepared.reason || '保存失败，请稍后重试');
      return;
    }
    const button = $('btnSave');
    button.disabled = true;
    button.textContent = '保存中…';
    const done = function () {
      button.disabled = false;
      button.textContent = '存相册';
    };
    Promise.resolve(prepared.api.saveImageToPhotosAlbum({
      filePath: prepared.filePath
    })).then(function () {
      toast('保存成功');
      done();
    }, function (error) {
      toast((error && (error.errMsg || error.message)) || '保存失败，请稍后重试');
      done();
    });
  }

  function openAuthorCard() {
    invalidateAlbum('author');
    $('authorModal').classList.add('open');
    $('authorModal').setAttribute('aria-hidden', 'false');
    prepareAuthorAlbum();
  }

  function closeAuthorCard() {
    invalidateAlbum('author');
    $('authorModal').classList.remove('open');
    $('authorModal').setAttribute('aria-hidden', 'true');
  }

  function prepareAuthorAlbum() {
    const button = $('btnSaveAuthorCard');
    const image = $('authorCard');
    if (!albumAvailable() || !image.complete || !image.naturalWidth) {
      button.disabled = false;
      button.textContent = '保存';
      return;
    }
    const version = albumVersion.author;
    let dataUrl;
    try {
      const canvas = document.createElement('canvas');
      canvas.width = image.naturalWidth;
      canvas.height = image.naturalHeight;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(image, 0, 0);
      dataUrl = canvas.toDataURL('image/jpeg', .92);
    } catch (error) {
      button.disabled = false;
      button.textContent = '保存';
      return;
    }
    button.disabled = true;
    button.textContent = '准备中…';
    prepareAlbumFor('author', dataUrl).then(function (result) {
      if (version !== albumVersion.author) return;
      button.disabled = false;
      button.textContent = '保存';
      if (!result.ok) toast(result.reason || '保存失败，请稍后重试');
    });
  }

  function saveAuthorCard() {
    const button = $('btnSaveAuthorCard');
    if (!albumAvailable()) {
      toast('请在小红书小工具内保存到相册');
      return;
    }
    const prepared = preparedAlbum.author;
    if (!prepared) {
      if (preparingAlbum.author) {
        toast('图片正在准备，请稍候再点保存');
      } else {
        toast('正在准备图片，请稍候');
        prepareAuthorAlbum();
      }
      return;
    }
    if (!prepared.ok || !prepared.api || !prepared.filePath) {
      toast(prepared.reason || '保存失败，请稍后重试');
      return;
    }
    button.disabled = true;
    button.textContent = '保存中…';
    const done = function () {
      button.disabled = false;
      button.textContent = '保存';
    };
    Promise.resolve(prepared.api.saveImageToPhotosAlbum({
      filePath: prepared.filePath
    })).then(function () {
      toast('作者信息已保存到相册');
      done();
    }, function (error) {
      toast((error && (error.errMsg || error.message)) || '保存失败，请稍后重试');
      done();
    });
  }

  function bindEvents() {
    $('btnStartUpload').addEventListener('click', chooseImage);
    $('btnChangeImage').addEventListener('click', chooseImage);
    $('imageInput').addEventListener('change', function () {
      if (this.files && this.files[0]) loadFile(this.files[0]);
    });
    $('btnSave').addEventListener('click', saveToAlbum);
    tapAction($('btnAdjust'), function () {
      if (!S.img) return;
      openSheet('adjust');
    });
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
    const tools = document.querySelectorAll('[data-tool]');
    for (let i = 0; i < tools.length; i++) {
      tools[i].addEventListener('click', function () {
        setTool(this.getAttribute('data-tool'));
      });
    }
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
        bgCanvas: $('ironPreviewBg'),
        baseCanvas: $('ironPreviewBase'),
        textureCanvas: $('ironPreviewTexture'),
        nameEl: $('ironPresetName'),
        hintEl: $('ironPresetHint'),
        onClose: function () {
          invalidateAlbum('preview');
          const button = $('btnSaveIronPreview');
          button.disabled = false;
          button.textContent = '保存';
        }
      });
      B.openIroningPreview = openIroningPreview;
      B.setIroningPreset = function (presetId) {
        return ironingPreview ? ironingPreview.setPreset(presetId) : false;
      };
      B.exportIroningPreview = function () {
        return ironingPreview ? ironingPreview.exportJpg() : null;
      };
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
