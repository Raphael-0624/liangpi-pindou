/* 闪粉预览：底层绘制硬边像素画，上层叠加亮片并支持内容区域 PNG 导出。 */
(function () {
  'use strict';

  const B = (window.Bead = window.Bead || {});
  const PRESET = {
    id: 'glitter',
    name: '闪粉',
    hint: '清晰方格上散布细小亮片与闪烁高光'
  };

  function makeRng(seed) {
    let state = seed >>> 0;
    return function () {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      return state / 4294967296;
    };
  }

  function makeCanvas(width, height) {
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, width);
    canvas.height = Math.max(1, height);
    return canvas;
  }

  function IroningPreview(options) {
    this.root = options.root;
    this.stage = options.stage;
    this.bgCanvas = options.bgCanvas;
    this.baseCanvas = options.baseCanvas;
    this.textureCanvas = options.textureCanvas;
    this.bgCtx = this.bgCanvas.getContext('2d');
    this.baseCtx = this.baseCanvas.getContext('2d');
    this.textureCtx = this.textureCanvas.getContext('2d');
    this.nameEl = options.nameEl;
    this.hintEl = options.hintEl;
    this.onClose = options.onClose || function () {};

    this.cells = null;
    this.width = 0;
    this.height = 0;
    this.palette = null;
    this.sourceImage = null;
    this.opened = false;
    this.geometry = null;
    this.blockCanvas = null;
    this.glitterCanvas = null;
    this.glitterPhase = 0;
    this.glitterTimer = 0;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);

    this.bind();
    this.emitPreset();
  }

  IroningPreview.prototype.bind = function () {
    const self = this;
    document.addEventListener('keydown', function (event) {
      if (event.key === 'Escape' && self.opened) self.close();
    });
    document.addEventListener('visibilitychange', function () {
      if (document.hidden) self.stopGlitter();
      else if (self.opened) self.startGlitter();
    });
  };

  IroningPreview.prototype.isOpen = function () {
    return this.opened;
  };

  IroningPreview.prototype.setData = function (cells, width, height, palette, sourceImage) {
    this.cells = cells;
    this.width = width;
    this.height = height;
    this.palette = palette;
    this.sourceImage = sourceImage || null;
    this.invalidateLayers();
    if (this.opened) this.resize();
  };

  IroningPreview.prototype.open = function () {
    if (!this.cells || !this.palette) return false;
    this.opened = true;
    this.root.classList.add('open');
    this.root.setAttribute('aria-hidden', 'false');
    const self = this;
    requestAnimationFrame(function () {
      if (self.opened) self.resize();
    });
    return true;
  };

  IroningPreview.prototype.close = function () {
    if (!this.opened) return;
    this.opened = false;
    this.stopGlitter();
    this.root.classList.remove('open');
    this.root.setAttribute('aria-hidden', 'true');
    this.onClose();
  };

  IroningPreview.prototype.setPreset = function (presetId) {
    if (presetId !== PRESET.id) return false;
    this.emitPreset();
    return PRESET.id;
  };

  IroningPreview.prototype.emitPreset = function () {
    if (this.nameEl) this.nameEl.textContent = PRESET.name;
    if (this.hintEl) this.hintEl.textContent = PRESET.hint;
  };

  IroningPreview.prototype.invalidateLayers = function () {
    this.blockCanvas = null;
    this.glitterCanvas = null;
  };

  IroningPreview.prototype.resize = function () {
    const rect = this.stage.getBoundingClientRect();
    if (rect.width < 2 || rect.height < 2 || !this.cells) return;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    const pixelWidth = Math.max(1, Math.round(rect.width * this.dpr));
    const pixelHeight = Math.max(1, Math.round(rect.height * this.dpr));
    this.baseCanvas.width = pixelWidth;
    this.baseCanvas.height = pixelHeight;
    this.textureCanvas.width = pixelWidth;
    this.textureCanvas.height = pixelHeight;
    this.bgCanvas.width = pixelWidth;
    this.bgCanvas.height = pixelHeight;
    this.drawBackground();

    const padding = Math.max(16, Math.round(26 * this.dpr));
    const availableWidth = Math.max(1, pixelWidth - padding * 2);
    const availableHeight = Math.max(1, pixelHeight - padding * 2);
    const bounds = this.contentCellBounds();
    if (!bounds) {
      this.geometry = null;
      this.invalidateLayers();
      this.drawBase();
      this.drawTexture();
      return;
    }
    const cell = Math.max(1, Math.floor(Math.min(
      availableWidth / bounds.width,
      availableHeight / bounds.height
    )));
    const contentWidth = cell * bounds.width;
    const contentHeight = cell * bounds.height;
    const contentX = Math.floor((pixelWidth - contentWidth) / 2);
    const contentY = Math.floor((pixelHeight - contentHeight) / 2);
    this.geometry = {
      cell: cell,
      x: contentX - bounds.minX * cell,
      y: contentY - bounds.minY * cell,
      width: cell * this.width,
      height: cell * this.height
    };

    this.invalidateLayers();
    this.drawBase();
    this.drawTexture();
    this.startGlitter();
  };

  IroningPreview.prototype.drawBackground = function () {
    if (!this.bgCtx) return;
    B.visual.drawBlurredCover(this.bgCtx, this.sourceImage, this.bgCanvas.width, this.bgCanvas.height, {
      scale: 2,
      blur: Math.max(18, Math.round(Math.min(this.bgCanvas.width, this.bgCanvas.height) * 0.028)),
      brightness: 0.76,
      saturation: 0.9,
      darkness: 0.28,
      fallback: '#17181b'
    });
  };

  IroningPreview.prototype.buildBlockLayer = function () {
    if (this.blockCanvas || !this.geometry) return this.blockCanvas;
    const canvas = makeCanvas(this.baseCanvas.width, this.baseCanvas.height);
    const ctx = canvas.getContext('2d');
    const geo = this.geometry;
    const cell = geo.cell;
    const colors = this.palette.colors;
    for (let y = 0; y < this.height; y++) {
      for (let x = 0; x < this.width; x++) {
        const index = this.cells[y * this.width + x];
        if (index < 0) continue;
        ctx.fillStyle = colors[index].hex;
        ctx.fillRect(
          geo.x + x * cell,
          geo.y + y * cell,
          cell + 0.75,
          cell + 0.75
        );
      }
    }
    this.blockCanvas = canvas;
    return canvas;
  };

  IroningPreview.prototype.drawBase = function () {
    const ctx = this.baseCtx;
    const geo = this.geometry;
    ctx.clearRect(0, 0, this.baseCanvas.width, this.baseCanvas.height);
    if (!geo) return;
    const blocks = this.buildBlockLayer();
    if (!blocks) return;

    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,.28)';
    ctx.shadowBlur = Math.max(22, Math.min(52, geo.cell * 4.4));
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = Math.max(10, Math.min(30, geo.cell * 2));
    ctx.drawImage(blocks, 0, 0);
    ctx.restore();

    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,.38)';
    ctx.shadowBlur = Math.max(10, Math.min(28, geo.cell * 2.4));
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = Math.max(5, Math.min(18, geo.cell * 1.15));
    ctx.drawImage(blocks, 0, 0);
    ctx.restore();

    ctx.drawImage(blocks, 0, 0);
  };

  IroningPreview.prototype.buildGlitterLayer = function () {
    if (this.glitterCanvas || !this.geometry) return this.glitterCanvas;
    const canvas = makeCanvas(this.baseCanvas.width, this.baseCanvas.height);
    const ctx = canvas.getContext('2d');
    const geo = this.geometry;
    const cell = geo.cell;
    const rng = makeRng((this.width * 73856093) ^ (this.height * 19349663) ^ 0x9e3779b9);
    const colors = [
      'rgba(255,255,255,.95)',
      'rgba(255,247,188,.9)',
      'rgba(230,243,77,.82)'
    ];
    ctx.globalCompositeOperation = 'lighter';
    for (let y = 0; y < this.height; y++) {
      for (let x = 0; x < this.width; x++) {
        if (this.cells[y * this.width + x] < 0) continue;
        const chance = cell >= 5 ? 0.62 : 0.4;
        if (rng() > chance) continue;
        const count = cell >= 7 && rng() < 0.35 ? 2 : 1;
        for (let i = 0; i < count; i++) {
          const px = geo.x + (x + 0.25 + rng() * 0.5) * cell;
          const py = geo.y + (y + 0.25 + rng() * 0.5) * cell;
          const size = Math.max(0.55, cell * (0.035 + rng() * 0.055));
          ctx.beginPath();
          ctx.arc(px, py, size, 0, Math.PI * 2);
          ctx.fillStyle = colors[Math.floor(rng() * colors.length)];
          ctx.fill();
          if (cell >= 7 && rng() < 0.16) {
            ctx.strokeStyle = 'rgba(255,255,255,.72)';
            ctx.lineWidth = Math.max(0.35, size * 0.48);
            ctx.beginPath();
            ctx.moveTo(px - size * 2.1, py);
            ctx.lineTo(px + size * 2.1, py);
            ctx.moveTo(px, py - size * 2.1);
            ctx.lineTo(px, py + size * 2.1);
            ctx.stroke();
          }
        }
      }
    }
    this.glitterCanvas = canvas;
    return canvas;
  };

  IroningPreview.prototype.drawTexture = function () {
    const ctx = this.textureCtx;
    ctx.clearRect(0, 0, this.textureCanvas.width, this.textureCanvas.height);
    if (!this.geometry) return;
    const glitter = this.buildGlitterLayer();
    if (!glitter) return;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = 0.82 + 0.14 * Math.sin(this.glitterPhase * Math.PI / 2);
    ctx.drawImage(glitter, 0, 0);
    ctx.restore();
  };

  IroningPreview.prototype.startGlitter = function () {
    this.stopGlitter();
    if (!this.opened) return;
    const self = this;
    const tick = function () {
      if (!self.opened) return;
      self.glitterPhase = (self.glitterPhase + 1) % 8;
      self.drawTexture();
      self.glitterTimer = setTimeout(tick, 420);
    };
    this.glitterTimer = setTimeout(tick, 420);
  };

  IroningPreview.prototype.stopGlitter = function () {
    if (this.glitterTimer) clearTimeout(this.glitterTimer);
    this.glitterTimer = 0;
  };

  IroningPreview.prototype.contentCellBounds = function () {
    if (!this.cells) return null;
    let minX = this.width;
    let minY = this.height;
    let maxX = -1;
    let maxY = -1;
    for (let y = 0; y < this.height; y++) {
      for (let x = 0; x < this.width; x++) {
        if (this.cells[y * this.width + x] < 0) continue;
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
    }
    if (maxX < minX || maxY < minY) return null;
    return {
      minX: minX,
      minY: minY,
      width: maxX - minX + 1,
      height: maxY - minY + 1
    };
  };

  IroningPreview.prototype.exportJpg = function () {
    const bounds = this.contentCellBounds();
    if (!bounds) return null;
    const geo = this.geometry;
    const cell = geo.cell;
    const paddingCells = 5;
    // Additional cells keep the exported shadow from consuming the 5-cell clear border.
    const shadowCells = 3;
    const sideCells = Math.max(bounds.width, bounds.height)
      + paddingCells * 2
      + shadowCells * 2;
    const side = sideCells * cell;
    const contentWidth = bounds.width * cell;
    const contentHeight = bounds.height * cell;
    const shiftX = (side - contentWidth) / 2 - (geo.x + bounds.minX * cell);
    const shiftY = (side - contentHeight) / 2 - (geo.y + bounds.minY * cell);
    const blocks = this.buildBlockLayer();
    if (!blocks) return null;
    const canvas = makeCanvas(side, side);
    const ctx = canvas.getContext('2d');
    B.visual.drawBlurredCover(ctx, this.sourceImage, side, side, {
      scale: 2,
      blur: Math.max(22, Math.round(side * 0.03)),
      brightness: 0.76,
      saturation: 0.9,
      darkness: 0.28,
      fallback: '#17181b'
    });

    ctx.save();
    ctx.translate(shiftX, shiftY);
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,.28)';
    ctx.shadowBlur = Math.max(14, Math.min(28, geo.cell * 2.6));
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = Math.max(7, Math.min(14, geo.cell * 1));
    ctx.drawImage(blocks, 0, 0);
    ctx.restore();
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,.38)';
    ctx.shadowBlur = Math.max(8, Math.min(19, geo.cell * 1.6));
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = Math.max(4, Math.min(9, geo.cell * 0.7));
    ctx.drawImage(blocks, 0, 0);
    ctx.restore();
    ctx.drawImage(blocks, 0, 0);
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.drawImage(this.textureCanvas, 0, 0);
    ctx.restore();
    ctx.restore();

    return {
      dataUrl: canvas.toDataURL('image/jpeg', 0.92),
      width: side,
      height: side,
      cellSize: cell,
      paddingCells: paddingCells,
      sideCells: sideCells
    };
  };

  B.IroningPreview = IroningPreview;
  B.IRONING_PRESETS = [PRESET];
})();
