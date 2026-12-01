/* 画布渲染器：图纸视图、拟真珠点、分板线、标尺 */
(function () {
  'use strict';
  const B = (window.Bead = window.Bead || {});
  const SYM = ['●', '○', '◆', '◇', '■', '□', '▲', '△', '▼', '▽', '★', '☆', '✚', '✖',
    '◐', '◑', '◒', '◓', '▣', '▤', '▥', '▦', '▧', '▨', '▩', '⊕', '⊗', '⊙', '⌂', '◈',
    '◉', '◎', '⍟', '◊', '⬟', '⬢', '⬣', '⌗', '⌘', '⊞'];

  function symFor(i) {
    if (i < SYM.length) return SYM[i];
    return String.fromCharCode(65 + ((i - SYM.length) % 26));
  }

  function Renderer(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.view = { scale: 16, ox: 0, oy: 0 };
    this.cells = null;
    this.w = 0; this.h = 0;
    this.palette = null;
    this.order = null;      // index -> 序号(1based)
    this.opts = {
      mode: 'grid',         // grid | block | bead
      grid: true,
      majorGrid: true,
      codes: true,
      ruler: true,
      solo: -1,
      board: null,          // {w,h,show}
      dim: 1
    };
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.cssW = 0; this.cssH = 0;
    this.hover = null;
  }

  Renderer.prototype.resize = function () {
    const rect = this.canvas.getBoundingClientRect();
    this.cssW = Math.max(1, Math.round(rect.width));
    this.cssH = Math.max(1, Math.round(rect.height));
    this.canvas.width = Math.round(this.cssW * this.dpr);
    this.canvas.height = Math.round(this.cssH * this.dpr);
  };

  Renderer.prototype.setData = function (cells, w, h, palette) {
    this.cells = cells; this.w = w; this.h = h; this.palette = palette;
    this.order = new Array(palette.colors.length).fill(-1);
    const counts = new Array(palette.colors.length).fill(0);
    for (let i = 0; i < cells.length; i++) if (cells[i] >= 0) counts[cells[i]]++;
    const idx = [];
    for (let i = 0; i < counts.length; i++) if (counts[i] > 0) idx.push(i);
    idx.sort(function (a, b) { return counts[b] - counts[a]; });
    idx.forEach(function (v, k) { this.order[v] = k + 1; }, this);
  };

  Renderer.prototype.fit = function () {
    if (!this.w) return;
    const padX = Math.max(24, Math.min(34, this.cssW * 0.055));
    const padY = Math.max(24, Math.min(34, this.cssH * 0.05));
    const usableW = this.cssW - padX * 2;
    const usableH = this.cssH - padY * 2;
    const s = Math.min(usableW / this.w, usableH / this.h);
    this.view.scale = Math.max(0.5, s);
    this.view.ox = padX + (usableW - this.w * s) / 2;
    this.view.oy = padY + (usableH - this.h * s) / 2;
  };

  Renderer.prototype.zoomAt = function (px, py, factor) {
    const v = this.view;
    const ns = Math.max(1, Math.min(80, v.scale * factor));
    const k = ns / v.scale;
    v.ox = px - (px - v.ox) * k;
    v.oy = py - (py - v.oy) * k;
    v.scale = ns;
  };

  Renderer.prototype.hit = function (px, py) {
    if (!this.cells) return null;
    const v = this.view;
    const cx = Math.floor((px - v.ox) / v.scale);
    const cy = Math.floor((py - v.oy) / v.scale);
    if (cx < 0 || cy < 0 || cx >= this.w || cy >= this.h) return null;
    return { x: cx, y: cy, i: cy * this.w + cx };
  };

  Renderer.prototype.draw = function () {
    const ctx = this.ctx;
    const v = this.view;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, this.cssW, this.cssH);
    if (!this.cells) return;

    const pal = this.palette.colors;
    const cells = this.cells;
    const scale = v.scale;
    const x0 = Math.max(0, Math.floor(-v.ox / scale));
    const x1 = Math.min(this.w, Math.ceil((this.cssW - v.ox) / scale));
    const y0 = Math.max(0, Math.floor(-v.oy / scale));
    const y1 = Math.min(this.h, Math.ceil((this.cssH - v.oy) / scale));
    const solo = this.opts.solo;
    const mode = this.opts.mode;

    ctx.save();
    ctx.beginPath();
    ctx.rect(v.ox, v.oy, this.w * scale, this.h * scale);
    ctx.clip();

    // 底板（空位显示为浅底）
    ctx.fillStyle = '#FCFCFA';
    ctx.fillRect(v.ox, v.oy, this.w * scale, this.h * scale);

    for (let y = y0; y < y1; y++) {
      const py = v.oy + y * scale;
      for (let x = x0; x < x1; x++) {
        const c = cells[y * this.w + x];
        const px = v.ox + x * scale;
        if (c < 0) continue;
        const col = pal[c];
        const dim = solo >= 0 && c !== solo;
        const colorHex = dim ? B.color.desaturate(col.hex, .68) : col.hex;
        if (mode === 'bead' && scale >= 5) {
          const r = scale * 0.46;
          ctx.beginPath();
          ctx.arc(px + scale / 2, py + scale / 2, r, 0, Math.PI * 2);
          ctx.fillStyle = colorHex;
          ctx.fill();
          ctx.beginPath();
          ctx.arc(px + scale * 0.38, py + scale * 0.36, r * 0.5, 0, Math.PI * 2);
          ctx.fillStyle = 'rgba(255,255,255,.3)';
          ctx.fill();
        } else {
          ctx.fillStyle = colorHex;
          ctx.fillRect(px, py, scale + 0.6, scale + 0.6);
        }
      }
    }

    // 网格线
    if (this.opts.grid) {
      ctx.strokeStyle = 'rgba(0,0,0,.16)';
      ctx.lineWidth = .5;
      ctx.beginPath();
      for (let x = x0; x <= x1; x++) {
        const px = Math.round(v.ox + x * scale) + 0.5;
        ctx.moveTo(px, v.oy + y0 * scale);
        ctx.lineTo(px, v.oy + y1 * scale);
      }
      for (let y = y0; y <= y1; y++) {
        const py = Math.round(v.oy + y * scale) + 0.5;
        ctx.moveTo(v.ox + x0 * scale, py);
        ctx.lineTo(v.ox + x1 * scale, py);
      }
      ctx.stroke();
    }

    // 每 10 格显示一条细黑参考线，避免在手机画布上过于抢眼。
    if (this.opts.majorGrid) {
      ctx.strokeStyle = 'rgba(0,0,0,.34)';
      ctx.lineWidth = .8;
      ctx.beginPath();
      for (let x = 10; x < this.w; x += 10) {
        const px = Math.round(v.ox + x * scale) + 0.5;
        ctx.moveTo(px, v.oy);
        ctx.lineTo(px, v.oy + this.h * scale);
      }
      for (let y = 10; y < this.h; y += 10) {
        const py = Math.round(v.oy + y * scale) + 0.5;
        ctx.moveTo(v.ox, py);
        ctx.lineTo(v.ox + this.w * scale, py);
      }
      ctx.stroke();
    }

    // 色号 / 符号
    if (this.opts.codes) {
      const fs = Math.max(2.8, Math.min(scale * 0.46, 14));
      ctx.font = '600 ' + fs + 'px ui-monospace, Menlo, Consolas, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      for (let y = y0; y < y1; y++) {
        for (let x = x0; x < x1; x++) {
          const c = cells[y * this.w + x];
          if (c < 0) continue;
          const col = pal[c];
          const colorHex = solo >= 0 && c !== solo
            ? B.color.desaturate(col.hex, .68)
            : col.hex;
          const lum = B.color.luminance(colorHex);
          ctx.fillStyle = lum > 0.55 ? 'rgba(0,0,0,.72)' : 'rgba(255,255,255,.92)';
          ctx.fillText(String(col.code || ''),
            v.ox + x * scale + scale / 2,
            v.oy + y * scale + scale / 2 + 0.5);
        }
      }
    }

    // 分板线
    const bd = this.opts.board;
    if (bd && bd.show && bd.w > 0) {
      ctx.strokeStyle = 'rgba(220,40,40,.85)';
      ctx.lineWidth = Math.max(1.2, Math.min(3, scale * 0.14));
      ctx.setLineDash([scale * 0.8, scale * 0.6]);
      ctx.beginPath();
      for (let x = bd.w; x < this.w; x += bd.w) {
        const px = Math.round(v.ox + x * scale) + 0.5;
        ctx.moveTo(px, v.oy);
        ctx.lineTo(px, v.oy + this.h * scale);
      }
      for (let y = bd.h; y < this.h; y += bd.h) {
        const py = Math.round(v.oy + y * scale) + 0.5;
        ctx.moveTo(v.ox, py);
        ctx.lineTo(v.ox + this.w * scale, py);
      }
      ctx.stroke();
      ctx.setLineDash([]);
      // 板号
      if (scale >= 3) {
        ctx.font = '700 ' + Math.max(9, Math.min(16, scale * 1.6)) + 'px ui-monospace, monospace';
        ctx.fillStyle = 'rgba(200,30,30,.95)';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'top';
        let n = 0;
        for (let by = 0; by < Math.ceil(this.h / bd.h); by++) {
          for (let bx = 0; bx < Math.ceil(this.w / bd.w); bx++) {
            n++;
            ctx.fillText(bx + 1 + '-' + (by + 1),
              v.ox + bx * bd.w * scale + 3,
              v.oy + by * bd.h * scale + 2);
          }
        }
      }
    }

    // 悬停高亮
    if (this.hover) {
      ctx.strokeStyle = 'rgba(0,0,0,.75)';
      ctx.lineWidth = 2;
      ctx.strokeRect(v.ox + this.hover.x * scale + 1, v.oy + this.hover.y * scale + 1, scale - 2, scale - 2);
    }

    ctx.restore();

    // 外框
    ctx.strokeStyle = 'rgba(0,0,0,.24)';
    ctx.lineWidth = .8;
    ctx.strokeRect(v.ox + 0.5, v.oy + 0.5, this.w * scale, this.h * scale);

    // 四边显示完整坐标，10 的倍数加粗；坐标为 1 起始。
    if (this.opts.ruler) {
      const fontSize = Math.max(5, Math.min(9, scale * 0.62));
      const topY = v.oy - 5;
      const bottomY = v.oy + this.h * scale + fontSize + 3;
      const leftX = v.ox - 6;
      const rightX = v.ox + this.w * scale + 6;
      const minGap = fontSize * 2.15 + 2;
      const steps = [1, 2, 5, 10, 20, 50];
      let tickStep = 50;
      for (let s = 0; s < steps.length; s++) {
        if (steps[s] * scale >= minGap) {
          tickStep = steps[s];
          break;
        }
      }

      function label(value) {
        return String(value + 1);
      }

      function shouldShow(value) {
        const number = value + 1;
        return number % 10 === 0 || number % tickStep === 0;
      }

      function useFont(index) {
        const isMajor = (index + 1) % 10 === 0;
        ctx.font = (isMajor ? '700 ' : '500 ') + fontSize +
          'px Menlo, Consolas, monospace';
        ctx.fillStyle = isMajor ? 'rgba(20,20,20,.96)' : 'rgba(82,82,78,.9)';
      }

      ctx.textBaseline = 'middle';
      for (let x = x0; x < x1; x++) {
        if (!shouldShow(x)) continue;
        const px = v.ox + (x + 0.5) * scale;
        useFont(x);
        ctx.textAlign = 'center';
        ctx.fillText(label(x), px, topY);
        ctx.fillText(label(x), px, bottomY);
      }

      for (let y = y0; y < y1; y++) {
        if (!shouldShow(y)) continue;
        const py = v.oy + (y + 0.5) * scale;
        useFont(y);
        ctx.textAlign = 'right';
        ctx.fillText(label(y), leftX, py);
        ctx.textAlign = 'left';
        ctx.fillText(label(y), rightX, py);
      }
    }
  };

  B.Renderer = Renderer;
  B.symFor = symFor;
})();
