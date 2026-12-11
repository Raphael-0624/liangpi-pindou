/* 核心引擎：色彩空间、量化、抖动、统计 */
(function () {
  'use strict';
  const B = (window.Bead = window.Bead || {});

  /* ================= 色彩 ================= */
  function hexToRgb(hex) {
    let h = String(hex || '#000').replace('#', '').trim();
    if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    const n = parseInt(h, 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  function rgbToHex(r, g, b) {
    const t = function (v) { return Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0'); };
    return '#' + t(r) + t(g) + t(b);
  }
  function s2l(c) { c /= 255; return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); }
  const WP = [0.95047, 1.0, 1.08883];
  function fLab(t) { return t > 0.008856 ? Math.cbrt(t) : (7.787 * t + 16 / 116); }
  function rgbToLab(r, g, b) {
    const R = s2l(r), G = s2l(g), Bl = s2l(b);
    const x = (R * 0.4124564 + G * 0.3575761 + Bl * 0.1804375) / WP[0];
    const y = (R * 0.2126729 + G * 0.7151522 + Bl * 0.0721750) / WP[1];
    const z = (R * 0.0193339 + G * 0.1191920 + Bl * 0.9503041) / WP[2];
    const fx = fLab(x), fy = fLab(y), fz = fLab(z);
    return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
  }
  const P25_7 = Math.pow(25, 7);
  function deltaE2000(c1, c2) {
    const L1 = c1[0], a1 = c1[1], b1 = c1[2];
    const L2 = c2[0], a2 = c2[1], b2 = c2[2];
    const C1 = Math.sqrt(a1 * a1 + b1 * b1);
    const C2 = Math.sqrt(a2 * a2 + b2 * b2);
    const Cbar = (C1 + C2) / 2;
    const Cbar7 = Math.pow(Cbar, 7);
    const G = 0.5 * (1 - Math.sqrt(Cbar7 / (Cbar7 + P25_7)));
    const a1p = a1 * (1 + G), a2p = a2 * (1 + G);
    const C1p = Math.sqrt(a1p * a1p + b1 * b1);
    const C2p = Math.sqrt(a2p * a2p + b2 * b2);
    let h1p = (a1p === 0 && b1 === 0) ? 0 : Math.atan2(b1, a1p) * 180 / Math.PI;
    if (h1p < 0) h1p += 360;
    let h2p = (a2p === 0 && b2 === 0) ? 0 : Math.atan2(b2, a2p) * 180 / Math.PI;
    if (h2p < 0) h2p += 360;
    const dLp = L2 - L1, dCp = C2p - C1p;
    let dhp = 0;
    if (C1p * C2p !== 0) {
      dhp = h2p - h1p;
      if (dhp > 180) dhp -= 360; else if (dhp < -180) dhp += 360;
    }
    const dHp = 2 * Math.sqrt(C1p * C2p) * Math.sin(dhp * Math.PI / 360);
    const Lbarp = (L1 + L2) / 2, Cbarp = (C1p + C2p) / 2;
    let hbarp = h1p + h2p;
    if (C1p * C2p !== 0) {
      if (Math.abs(h1p - h2p) <= 180) hbarp = (h1p + h2p) / 2;
      else hbarp = (h1p + h2p < 360) ? (h1p + h2p + 360) / 2 : (h1p + h2p - 360) / 2;
    }
    const D = Math.PI / 180;
    const T = 1 - 0.17 * Math.cos((hbarp - 30) * D) + 0.24 * Math.cos(2 * hbarp * D)
      + 0.32 * Math.cos((3 * hbarp + 6) * D) - 0.20 * Math.cos((4 * hbarp - 63) * D);
    const dTheta = 30 * Math.exp(-Math.pow((hbarp - 275) / 25, 2));
    const Cbarp7 = Math.pow(Cbarp, 7);
    const RC = 2 * Math.sqrt(Cbarp7 / (Cbarp7 + P25_7));
    const SL = 1 + (0.015 * Math.pow(Lbarp - 50, 2)) / Math.sqrt(20 + Math.pow(Lbarp - 50, 2));
    const SC = 1 + 0.045 * Cbarp;
    const SH = 1 + 0.015 * Cbarp * T;
    const RT = -Math.sin(2 * dTheta * D) * RC;
    const t1 = dLp / SL, t2 = dCp / SC, t3 = dHp / SH;
    return Math.sqrt(t1 * t1 + t2 * t2 + t3 * t3 + RT * t2 * t3);
  }
  function luminance(hex) {
    const c = hexToRgb(hex);
    return (0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]) / 255;
  }
  function desaturate(hex, strength) {
    const rgb = hexToRgb(hex);
    const amount = Math.max(0, Math.min(1, strength == null ? 0.68 : strength));
    const gray = 0.299 * rgb[0] + 0.587 * rgb[1] + 0.114 * rgb[2];
    return rgbToHex(
      rgb[0] + (gray - rgb[0]) * amount,
      rgb[1] + (gray - rgb[1]) * amount,
      rgb[2] + (gray - rgb[2]) * amount
    );
  }
  B.color = {
    hexToRgb: hexToRgb,
    rgbToHex: rgbToHex,
    rgbToLab: rgbToLab,
    deltaE2000: deltaE2000,
    luminance: luminance,
    desaturate: desaturate
  };

  function drawBlurredCover(ctx, image, width, height, options) {
    options = options || {};
    const fallback = options.fallback || '#18191c';
    ctx.save();
    ctx.fillStyle = fallback;
    ctx.fillRect(0, 0, width, height);
    const imageWidth = image && (image.naturalWidth || image.width);
    const imageHeight = image && (image.naturalHeight || image.height);
    if (imageWidth && imageHeight) {
      const scale = Math.max(width / imageWidth, height / imageHeight)
        * (Number.isFinite(options.scale) ? options.scale : 2);
      const drawWidth = imageWidth * scale;
      const drawHeight = imageHeight * scale;
      const drawX = (width - drawWidth) / 2;
      const drawY = (height - drawHeight) / 2;
      const blur = Number.isFinite(options.blur)
        ? options.blur
        : Math.max(18, Math.round(Math.min(width, height) * 0.018));
      const brightness = Number.isFinite(options.brightness) ? options.brightness : 0.78;
      const saturation = Number.isFinite(options.saturation) ? options.saturation : 0.9;
      ctx.filter = 'blur(' + blur + 'px) brightness(' + brightness + ') saturate(' + saturation + ')';
      ctx.drawImage(image, drawX, drawY, drawWidth, drawHeight);
      ctx.filter = 'none';
    }
    const darkness = Number.isFinite(options.darkness) ? options.darkness : 0.24;
    if (darkness > 0) {
      ctx.fillStyle = 'rgba(0,0,0,' + darkness + ')';
      ctx.fillRect(0, 0, width, height);
    }
    ctx.restore();
  }

  B.visual = {
    drawBlurredCover: drawBlurredCover
  };

  /* ================= 色卡预处理 ================= */
  function prepPalette(pal) {
    return pal.colors.map(function (c, i) {
      const rgb = hexToRgb(c.hex);
      return { i: i, code: c.code, zh: c.zh, en: c.en, hex: c.hex, fx: c.fx, rgb: rgb, lab: rgbToLab(rgb[0], rgb[1], rgb[2]) };
    });
  }
  B.prepPalette = prepPalette;

  /* ================= K-Means 取色 ================= */
  function kmeans(points, weights, K, iters) {
    const n = points.length;
    if (n <= K) return points.map(function (p) { return p.slice(); });
    const centers = [];
    let total = 0;
    for (let i = 0; i < n; i++) total += weights[i];
    // 首个中心：按权重随机
    let r = Math.random() * total, acc = 0, idx = 0;
    for (let i = 0; i < n; i++) { acc += weights[i]; if (acc >= r) { idx = i; break; } }
    centers.push(points[idx].slice());
    const dist2 = new Float64Array(n).fill(Infinity);
    for (let k = 1; k < K; k++) {
      const last = centers[k - 1];
      let sum = 0;
      for (let i = 0; i < n; i++) {
        const p = points[i];
        const dx = p[0] - last[0], dy = p[1] - last[1], dz = p[2] - last[2];
        const d = dx * dx + dy * dy + dz * dz;
        if (d < dist2[i]) dist2[i] = d;
        sum += dist2[i] * weights[i];
      }
      if (sum <= 0) { centers.push(points[Math.floor(Math.random() * n)].slice()); continue; }
      let t = Math.random() * sum, a = 0, pick = 0;
      for (let i = 0; i < n; i++) { a += dist2[i] * weights[i]; if (a >= t) { pick = i; break; } }
      centers.push(points[pick].slice());
    }
    for (let it = 0; it < (iters || 14); it++) {
      const sL = new Float64Array(K), sA = new Float64Array(K), sB = new Float64Array(K), sW = new Float64Array(K);
      for (let i = 0; i < n; i++) {
        const p = points[i];
        let best = 0, bestD = Infinity;
        for (let k = 0; k < K; k++) {
          const c = centers[k];
          const dx = p[0] - c[0], dy = p[1] - c[1], dz = p[2] - c[2];
          const d = dx * dx + dy * dy + dz * dz;
          if (d < bestD) { bestD = d; best = k; }
        }
        const w = weights[i];
        sL[best] += p[0] * w; sA[best] += p[1] * w; sB[best] += p[2] * w; sW[best] += w;
      }
      for (let k = 0; k < K; k++) {
        if (sW[k] > 0) {
          centers[k][0] = sL[k] / sW[k];
          centers[k][1] = sA[k] / sW[k];
          centers[k][2] = sB[k] / sW[k];
        }
      }
    }
    return centers;
  }

  /* ================= 主流程 ================= */
  /**
   * opts: {w,h,palette,k,dither,sampling,brightness,contrast,saturation,
   *        bgOn,bgThreshold,denoise,minCluster,scale,offsetX,offsetY}
   */
  function processImageLegacy(img, opts) {
    const w = opts.w | 0, h = opts.h | 0;
    const N = w * h;
    const cv = document.createElement('canvas');
    cv.width = w; cv.height = h;
    const ctx = cv.getContext('2d', { willReadFrequently: true });

    const filters = [];
    if (opts.brightness !== 100) filters.push('brightness(' + opts.brightness + '%)');
    if (opts.contrast !== 100) filters.push('contrast(' + opts.contrast + '%)');
    if (opts.saturation !== 100) filters.push('saturate(' + opts.saturation + '%)');
    if (filters.length) ctx.filter = filters.join(' ');

    const iw = img.naturalWidth || img.width;
        const ih = img.naturalHeight || img.height;
        const padOw = opts.outlineOn ? Math.max(1, Math.min(3, opts.outlineW || 1)) : 0;
        const ix0 = padOw, iy0 = padOw;
        const iw2 = Math.max(4, w - padOw * 2), ih2 = Math.max(4, h - padOw * 2);
        const cover = Math.max(iw2 / iw, ih2 / ih);
        const s = cover * (opts.scale || 1);
        const dw = iw * s, dh = ih * s;
        const dx = ix0 + (iw2 - dw) / 2 + (opts.offsetX || 0) * iw2;
        const dy = iy0 + (ih2 - dh) / 2 + (opts.offsetY || 0) * ih2;
        ctx.imageSmoothingEnabled = opts.sampling !== 'nearest';
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(img, dx, dy, dw, dh);

    const data = ctx.getImageData(0, 0, w, h).data;
    const pal = prepPalette(opts.palette);

    /* ---------- 背景处理：不处理 / 纯色键控 / 边缘智能 ---------- */
        const src = new Uint8Array(N * 3);
        for (let i = 0; i < N; i++) {
          src[i * 3] = data[i * 4];
          src[i * 3 + 1] = data[i * 4 + 1];
          src[i * 3 + 2] = data[i * 4 + 2];
        }
        const empty = new Uint8Array(N);
        const thr = (opts.bgThreshold || 36);
        const bgMode = opts.bgMode || 'none';

        if (bgMode === 'key') {
          let sr = 0, sg = 0, sb = 0;
          [[0, 0], [w - 1, 0], [0, h - 1], [w - 1, h - 1]].forEach(function (pt) {
            const o = (pt[1] * w + pt[0]) * 4;
            sr += data[o]; sg += data[o + 1]; sb += data[o + 2];
          });
          const br = sr / 4, bgc = sg / 4, bb = sb / 4;
          const lim = thr * 2.2;
          for (let i = 0; i < N; i++) {
            if (data[i * 4 + 3] < 128) { empty[i] = 1; continue; }
            const d = Math.sqrt(Math.pow(data[i * 4] - br, 2) + Math.pow(data[i * 4 + 1] - bgc, 2) + Math.pow(data[i * 4 + 2] - bb, 2));
            if (d < lim) empty[i] = 1;
          }
        } else if (bgMode === 'edge') {
          // 以边框出现最多的颜色作为背景基准，再从边缘向内漫水
          const hist = {};
          let bestKey = '15_15_15', bestN = 0;
          const tally = function (pi) {
            const o = pi * 4;
            const k = (data[o] >> 4) + '_' + (data[o + 1] >> 4) + '_' + (data[o + 2] >> 4);
            hist[k] = (hist[k] || 0) + 1;
            if (hist[k] > bestN) { bestN = hist[k]; bestKey = k; }
          };
          for (let x = 0; x < w; x++) { tally(x); tally((h - 1) * w + x); }
          for (let y = 0; y < h; y++) { tally(y * w); tally(y * w + w - 1); }
          const kp = bestKey.split('_');
          const dr = (+kp[0]) * 16 + 8, dg = (+kp[1]) * 16 + 8, db = (+kp[2]) * 16 + 8;
          const lim = thr * 2.0;
          const isBg = function (i) {
            return Math.sqrt(Math.pow(data[i * 4] - dr, 2) + Math.pow(data[i * 4 + 1] - dg, 2) + Math.pow(data[i * 4 + 2] - db, 2)) < lim;
          };
          const seen = new Uint8Array(N);
          const stack = [];
          for (let x = 0; x < w; x++) {
            if (isBg(x)) { seen[x] = 1; stack.push(x); }
            const p2 = (h - 1) * w + x;
            if (isBg(p2)) { seen[p2] = 1; stack.push(p2); }
          }
          for (let y = 0; y < h; y++) {
            const p1 = y * w, p2 = y * w + w - 1;
            if (isBg(p1)) { seen[p1] = 1; stack.push(p1); }
            if (isBg(p2)) { seen[p2] = 1; stack.push(p2); }
          }
          while (stack.length) {
            const pos = stack.pop();
            empty[pos] = 1;
            const px = pos % w, py = (pos / w) | 0;
            if (px > 0) { const j = pos - 1; if (!seen[j] && isBg(j)) { seen[j] = 1; stack.push(j); } }
            if (px < w - 1) { const j = pos + 1; if (!seen[j] && isBg(j)) { seen[j] = 1; stack.push(j); } }
            if (py > 0) { const j = pos - w; if (!seen[j] && isBg(j)) { seen[j] = 1; stack.push(j); } }
            if (py < h - 1) { const j = pos + w; if (!seen[j] && isBg(j)) { seen[j] = 1; stack.push(j); } }
          }
          for (let i = 0; i < N; i++) if (data[i * 4 + 3] < 128) empty[i] = 1;
        } else {
          for (let i = 0; i < N; i++) if (data[i * 4 + 3] < 128) empty[i] = 1;
        }

        // 去白边：把主体边界往里收 1-2 圈，消掉抗锯齿留下的杂色
        const shrink = Math.max(0, Math.min(3, opts.edgeShrink || 0));
        if (shrink > 0 && bgMode !== 'none') {
          for (let step = 0; step < shrink; step++) {
            const snap = empty.slice();
            for (let y = 0; y < h; y++) {
              for (let x = 0; x < w; x++) {
                const i = y * w + x;
                if (snap[i]) continue;
                if ((x > 0 && snap[i - 1]) || (x < w - 1 && snap[i + 1]) ||
                  (y > 0 && snap[i - w]) || (y < h - 1 && snap[i + w])) empty[i] = 1;
              }
            }
          }
        }

        const labs = new Array(N);
        for (let i = 0; i < N; i++) {
          if (empty[i]) continue;
          labs[i] = rgbToLab(data[i * 4], data[i * 4 + 1], data[i * 4 + 2]);
    }

    // 挑选用色子集
    let subset = null;
    const K = Math.max(2, Math.min(opts.k || 15, pal.length));
    if (K < pal.length) {
      const hist = new Map();
      for (let i = 0; i < N; i++) {
        if (empty[i]) continue;
        const L = labs[i];
        const key = (L[0] * 2 | 0) + '_' + (L[1] * 2 | 0) + '_' + (L[2] * 2 | 0);
        const e = hist.get(key);
        if (e) { e.w++; } else { hist.set(key, { p: L, w: 1 }); }
      }
      const pts = [], wts = [];
      hist.forEach(function (v) { pts.push(v.p); wts.push(v.w); });
      if (pts.length > K) {
        const centers = kmeans(pts, wts, K, 14);
        const picked = [];
        centers.forEach(function (c) {
          let bestI = -1, bestD = Infinity;
          for (let i = 0; i < pal.length; i++) {
            if (picked.indexOf(i) >= 0) continue;
            const d = deltaE2000(c, pal[i].lab);
            if (d < bestD) { bestD = d; bestI = i; }
          }
          if (bestI >= 0) picked.push(bestI);
        });
        subset = picked;
      } else {
        const picked = [];
        pts.forEach(function (p) {
          let bestI = -1, bestD = Infinity;
          for (let i = 0; i < pal.length; i++) {
            if (picked.indexOf(i) >= 0) continue;
            const d = deltaE2000(p, pal[i].lab);
            if (d < bestD) { bestD = d; bestI = i; }
          }
          if (bestI >= 0) picked.push(bestI);
        });
        subset = picked;
      }
    }
    const active = subset || pal.map(function (p) { return p.i; });
    if (!active.length) return { cells: new Int16Array(N).fill(-1), w: w, h: h };
    const activeLabs = active.map(function (i) { return pal[i].lab; });

    const cells = new Int16Array(N).fill(-1);
    const cache = new Map();
    function nearest(lab) {
      const key = (lab[0] * 2 | 0) + '_' + (lab[1] * 2 | 0) + '_' + (lab[2] * 2 | 0);
      const hit = cache.get(key);
      if (hit !== undefined) return hit;
      let best = 0, bestD = Infinity;
      for (let k = 0; k < activeLabs.length; k++) {
        const d = deltaE2000(lab, activeLabs[k]);
        if (d < bestD) { bestD = d; best = k; }
      }
      cache.set(key, best);
      return best;
    }

    const dither = opts.dither || 'none';
    if (dither === 'none') {
      for (let i = 0; i < N; i++) {
        if (empty[i]) continue;
        cells[i] = active[nearest(labs[i])];
      }
    } else if (dither === 'ordered') {
      const Bayer = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const i = y * w + x;
          if (empty[i]) continue;
          const t = (Bayer[(y & 3) * 4 + (x & 3)] / 16 - 0.5) * 9;
          cells[i] = active[nearest([labs[i][0] + t, labs[i][1], labs[i][2]])];
        }
      }
    } else {
      // 误差扩散（Lab 空间）
      const buf = new Float32Array(N * 3);
      for (let i = 0; i < N; i++) {
        const L = labs[i] || [0, 0, 0];
        buf[i * 3] = L[0]; buf[i * 3 + 1] = L[1]; buf[i * 3 + 2] = L[2];
      }
      const FS = dither === 'fs';
      const kern = FS
        ? [[1, 0, 7 / 16], [-1, 1, 3 / 16], [0, 1, 5 / 16], [1, 1, 1 / 16]]
        : [[1, 0, 1 / 8], [2, 0, 1 / 8], [-1, 1, 1 / 8], [0, 1, 1 / 8], [1, 1, 1 / 8], [0, 2, 1 / 8]];
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const i = y * w + x;
          if (empty[i]) continue;
          const cur = [buf[i * 3], buf[i * 3 + 1], buf[i * 3 + 2]];
          const k = nearest(cur);
          cells[i] = active[k];
          const target = activeLabs[k];
          const e0 = cur[0] - target[0], e1 = cur[1] - target[1], e2 = cur[2] - target[2];
          for (let q = 0; q < kern.length; q++) {
            const nx = x + kern[q][0], ny = y + kern[q][1], wgt = kern[q][2];
            if (nx < 0 || nx >= w || ny >= h) continue;
            const j = ny * w + nx;
            if (empty[j]) continue;
            buf[j * 3] += e0 * wgt;
            buf[j * 3 + 1] += e1 * wgt;
            buf[j * 3 + 2] += e2 * wgt;
          }
        }
      }
    }

    /* -------- 后处理：去孤立点 -------- */
    if (opts.denoise) {
      const src = cells.slice();
      for (let y = 1; y < h - 1; y++) {
        for (let x = 1; x < w - 1; x++) {
          const i = y * w + x;
          const c = src[i];
          if (c < 0) continue;
          const nb = [src[i - 1], src[i + 1], src[i - w], src[i + w]];
          let same = 0;
          for (let q = 0; q < 4; q++) if (nb[q] === c) same++;
          if (same === 0) {
            const counts = {};
            nb.forEach(function (v) { if (v >= 0) counts[v] = (counts[v] || 0) + 1; });
            let bestV = c, bestN = 0;
            Object.keys(counts).forEach(function (k) {
              if (counts[k] > bestN) { bestN = counts[k]; bestV = +k; }
            });
            if (bestN >= 2) cells[i] = bestV;
          }
        }
      }
    }

    /* -------- 后处理：最小色块 -------- */
    const minC = opts.minCluster || 0;
    if (minC > 1) {
      const seen = new Uint8Array(N);
      const stack = new Int32Array(N);
      for (let i = 0; i < N; i++) {
        if (seen[i] || cells[i] < 0) continue;
        const color = cells[i];
        let sp = 0, cnt = 0;
        stack[sp++] = i; seen[i] = 1;
        const members = [];
        while (sp > 0) {
          const p = stack[--sp];
          members.push(p); cnt++;
          const px = p % w, py = (p / w) | 0;
          const nbs = [];
          if (px > 0) nbs.push(p - 1);
          if (px < w - 1) nbs.push(p + 1);
          if (py > 0) nbs.push(p - w);
          if (py < h - 1) nbs.push(p + w);
          for (let q = 0; q < nbs.length; q++) {
            const j = nbs[q];
            if (!seen[j] && cells[j] === color) { seen[j] = 1; stack[sp++] = j; }
          }
        }
        if (cnt < minC) {
          const around = {};
          for (let q = 0; q < members.length; q++) {
            const p = members[q], px = p % w, py = (p / w) | 0;
            const nbs = [];
            if (px > 0) nbs.push(p - 1);
            if (px < w - 1) nbs.push(p + 1);
            if (py > 0) nbs.push(p - w);
            if (py < h - 1) nbs.push(p + w);
            nbs.forEach(function (j) { if (cells[j] >= 0) around[cells[j]] = (around[cells[j]] || 0) + 1; });
          }
          let bestV = -1, bestN = 0;
          Object.keys(around).forEach(function (k) {
            if (around[k] > bestN) { bestN = around[k]; bestV = +k; }
          });
          if (bestV >= 0) members.forEach(function (p) { cells[p] = bestV; });
        }
      }
    }

    /* ---------- 描边：把主体向外扩 ow 圈 ---------- */
        const ow = opts.outlineOn ? Math.max(1, Math.min(3, opts.outlineW || 1)) : 0;
        let ocIdx = -1;
        if (ow) {
          ocIdx = typeof opts.outlineIdx === 'number' ? opts.outlineIdx : 0;
          if (ocIdx < 0 || ocIdx >= pal.length) ocIdx = 0;
          for (let step = 0; step < ow; step++) {
            const snap = cells.slice();
            for (let y = 0; y < h; y++) {
              for (let x = 0; x < w; x++) {
                const i = y * w + x;
                if (snap[i] >= 0) continue;
                let near = false;
                for (let dy = -1; dy <= 1 && !near; dy++) {
                  for (let dx = -1; dx <= 1; dx++) {
                    const nx = x + dx, ny = y + dy;
                    if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
                    if (snap[ny * w + nx] >= 0) { near = true; break; }
                  }
                }
                if (near) cells[i] = ocIdx;
              }
            }
          }
        }

        return { cells: cells, w: w, h: h, src: src, outlineIndex: ocIdx };
  }
  B.processImageLegacy = processImageLegacy;
  B.processImage = function (img, opts) {
    if (B.engine && typeof B.engine.processImage === 'function') {
      return B.engine.processImage(img, opts);
    }
    return processImageLegacy(img, opts);
  };

  /* ================= 统计 ================= */
  function stats(cells, palette, board, opts) {
    opts = opts || {};
    const counts = new Array(palette.colors.length).fill(0);
    let total = 0;
    for (let i = 0; i < cells.length; i++) {
      const c = cells[i];
      if (c >= 0) { counts[c]++; total++; }
    }
    const used = [];
    for (let i = 0; i < counts.length; i++) {
      if (counts[i] > 0) {
        const pc = palette.colors[i];
        used.push({ i: i, code: pc.code, zh: pc.zh, en: pc.en, hex: pc.hex, count: counts[i] });
      }
    }
    used.sort(function (a, b) { return b.count - a.count; });
    const bw = (board && board.w) || 29, bh = (board && board.h) || 29;
    const w = opts.w, h = opts.h;
    const bx = Math.ceil(w / bw), by = Math.ceil(h / bh);
    const cellMm = palette.cellMm || 5;
    const cmW = (w * cellMm / 10), cmH = (h * cellMm / 10);
    const speed = opts.speed || 20;
    const minutes = total / speed;
    let diff = 1 + Math.min(3.2, used.length / 9 + total / 1600);
    return {
      total: total,
      colorCount: used.length,
      used: used,
      counts: counts,
      boardCols: bx,
      boardRows: by,
      boards: bx * by,
      cmW: cmW,
      cmH: cmH,
      minutes: minutes,
      difficulty: Math.round(diff * 10) / 10,
      cost: total * (opts.unitPrice || 0.02)
    };
  }
  B.stats = stats;

  /* ================= 编解码 ================= */
  function encodeCells(cells) {
    const u8 = new Uint8Array(cells.length);
    for (let i = 0; i < cells.length; i++) u8[i] = cells[i] < 0 ? 255 : Math.min(254, cells[i]);
    let s = '';
    const CH = 0x8000;
    for (let i = 0; i < u8.length; i += CH) {
      s += String.fromCharCode.apply(null, u8.subarray(i, i + CH));
    }
    return btoa(s);
  }
  function decodeCells(b64, n) {
    const s = atob(b64);
    const out = new Int16Array(n).fill(-1);
    for (let i = 0; i < n && i < s.length; i++) {
      const v = s.charCodeAt(i);
      out[i] = v === 255 ? -1 : v;
    }
    return out;
  }
  B.encodeCells = encodeCells;
  B.decodeCells = decodeCells;

  /* ================= 图纸整理 ================= */
  function autoCropSquare(cells, width, height) {
    if (!cells || width <= 0 || height <= 0 || cells.length !== width * height) return null;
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
    const side = Math.max(contentW, contentH) + 2;
    if (side > 200) return null;

    const result = new Int16Array(side * side);
    result.fill(-1);
    const offsetX = Math.floor((side - contentW) / 2) - minX;
    const offsetY = Math.floor((side - contentH) / 2) - minY;
    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        const value = cells[y * width + x];
        if (value < 0) continue;
        result[(y + offsetY) * side + x + offsetX] = value;
      }
    }

    return {
      cells: result,
      w: side,
      h: side,
      content: {
        x: minX,
        y: minY,
        w: contentW,
        h: contentH
      },
      canCrop: side < width && side < height
    };
  }
  B.autoCropSquare = autoCropSquare;

  /* ================= 工具 ================= */
  B.debounce = function (fn, ms) {
    let t;
    return function () {
      const a = arguments, self = this;
      clearTimeout(t);
      t = setTimeout(function () { fn.apply(self, a); }, ms);
    };
  };
})();
