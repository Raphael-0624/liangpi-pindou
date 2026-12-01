/* MirrorPin 0.3.0 核心算法的小工具移植版
 * https://github.com/lmy414/MirrorPin
 *
 * Copyright (c) 2026 MirrorPin authors
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy
 * of this software and associated documentation files (the "Software"), to deal
 * in the Software without restriction, including without limitation the rights
 * to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 * copies of the Software, and to permit persons to whom the Software is
 * furnished to do so, subject to the following conditions:
 *
 * The above copyright notice and this permission notice shall be included in all
 * copies or substantial portions of the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 * FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 * AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 * LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
 * SOFTWARE.
 *
 * 本移植版修改内容：
 * 安全背景 mask、Alpha-aware 面积采样、CIEDE2000 候选、边缘感知优化、
 * 区域清理和空间感知颜色预算。纯经典脚本，可选包内 Worker，无 Node API
 * 或新语法依赖。
 */
(function (ROOT) {
  'use strict';

  const B = (ROOT.Bead = ROOT.Bead || {});
  const SRGB_TO_LINEAR = new Float64Array(256);
  const DEG = Math.PI / 180;
  const EPSILON = 1e-9;
  const FOUR_CORNER_MIN_BORDER_SHARE = 0.82;

  for (let i = 0; i < 256; i++) {
    const n = i / 255;
    SRGB_TO_LINEAR[i] = n <= 0.04045 ? n / 12.92 : Math.pow((n + 0.055) / 1.055, 2.4);
  }

  function clamp(value, min, max) {
    return Math.max(min, Math.min(max, value));
  }

  function linearToSrgb(value) {
    const n = value <= 0.0031308 ? value * 12.92 : 1.055 * Math.pow(value, 1 / 2.4) - 0.055;
    return clamp(n * 255, 0, 255);
  }

  function srgbToLab(rgb) {
    const r = SRGB_TO_LINEAR[rgb[0]];
    const g = SRGB_TO_LINEAR[rgb[1]];
    const b = SRGB_TO_LINEAR[rgb[2]];
    const x0 = (r * 0.4124 + g * 0.3576 + b * 0.1805) / 0.95047;
    const y0 = r * 0.2126 + g * 0.7152 + b * 0.0722;
    const z0 = (r * 0.0193 + g * 0.1192 + b * 0.9505) / 1.08883;
    const d = 6 / 29;
    const f = function (t) {
      return t > d * d * d ? Math.cbrt(t) : t / (3 * d * d) + 4 / 29;
    };
    const fx = f(x0);
    const fy = f(y0);
    const fz = f(z0);
    return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
  }

  function ciede2000(x, y) {
    const L1 = x[0], a1 = x[1], b1 = x[2];
    const L2 = y[0], a2 = y[1], b2 = y[2];
    const C1 = Math.sqrt(a1 * a1 + b1 * b1);
    const C2 = Math.sqrt(a2 * a2 + b2 * b2);
    const Cbar = (C1 + C2) / 2;
    const Cbar7 = Math.pow(Cbar, 7);
    const G = 0.5 * (1 - Math.sqrt(Cbar7 / (Cbar7 + Math.pow(25, 7))));
    const a1p = (1 + G) * a1;
    const a2p = (1 + G) * a2;
    const C1p = Math.sqrt(a1p * a1p + b1 * b1);
    const C2p = Math.sqrt(a2p * a2p + b2 * b2);
    let h1p = (Math.atan2(b1, a1p) / DEG + 360) % 360;
    let h2p = (Math.atan2(b2, a2p) / DEG + 360) % 360;
    const dLp = L2 - L1;
    const dCp = C2p - C1p;
    let dhp = ((h2p - h1p) % 360 + 360) % 360;
    if (dhp > 180) dhp -= 360;
    if (C1p * C2p === 0) dhp = 0;
    const dHp = 2 * Math.sqrt(C1p * C2p) * Math.sin(dhp * DEG / 2);
    const Lbarp = (L1 + L2) / 2;
    const Cbarp = (C1p + C2p) / 2;
    const habs = Math.abs(h1p - h2p);
    let hbarp;
    if (C1p * C2p === 0) hbarp = h1p + h2p;
    else if (habs <= 180) hbarp = (h1p + h2p) / 2;
    else if (h1p + h2p < 360) hbarp = (h1p + h2p + 360) / 2;
    else hbarp = (h1p + h2p - 360) / 2;
    const T = 1
      - 0.17 * Math.cos((hbarp - 30) * DEG)
      + 0.24 * Math.cos(2 * hbarp * DEG)
      + 0.32 * Math.cos((3 * hbarp + 6) * DEG)
      - 0.2 * Math.cos((4 * hbarp - 63) * DEG);
    const dtheta = 30 * Math.exp(-Math.pow((hbarp - 275) / 25, 2));
    const Cbarp7 = Math.pow(Cbarp, 7);
    const Rc = 2 * Math.sqrt(Cbarp7 / (Cbarp7 + Math.pow(25, 7)));
    const Sl = 1 + 0.015 * Math.pow(Lbarp - 50, 2) / Math.sqrt(20 + Math.pow(Lbarp - 50, 2));
    const Sc = 1 + 0.045 * Cbarp;
    const Sh = 1 + 0.015 * Cbarp * T;
    const Rt = -Math.sin(2 * dtheta * DEG) * Rc;
    const dl = dLp / Sl;
    const dc = dCp / Sc;
    const dh = dHp / Sh;
    const sum = dl * dl + dc * dc + dh * dh + Rt * dc * dh;
    return sum > 0 ? Math.sqrt(sum) : 0;
  }

  function hexToRgb(hex) {
    let value = String(hex || '').replace('#', '').trim();
    if (value.length === 3) {
      value = value.charAt(0) + value.charAt(0)
        + value.charAt(1) + value.charAt(1)
        + value.charAt(2) + value.charAt(2);
    }
    const n = parseInt(value, 16);
    if (!Number.isFinite(n)) return [0, 0, 0];
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }

  function preparePalette(palette) {
    const colors = palette && palette.colors ? palette.colors : [];
    const output = [];
    const seen = Object.create(null);
    for (let i = 0; i < colors.length; i++) {
      const color = colors[i];
      const code = color && color.code ? String(color.code) : '';
      if (!code || seen[code]) continue;
      seen[code] = true;
      const rgb = hexToRgb(color.hex);
      output.push({
        sourceIndex: i,
        code: code,
        hex: color.hex,
        rgb: rgb,
        lab: srgbToLab(rgb)
      });
    }
    return output;
  }

  function median(values) {
    if (!values.length) return 0;
    const sorted = values.slice().sort(function (a, b) { return a - b; });
    const middle = sorted.length >> 1;
    return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
  }

  function alphaCoverage(img) {
    const count = img.width * img.height;
    const coverage = new Float32Array(count);
    for (let i = 0; i < count; i++) coverage[i] = img.data[i * 4 + 3] / 255;
    return coverage;
  }

  function collectOpaqueBorder(img) {
    const unique = new Uint8Array(img.width * img.height);
    const result = [];
    const add = function (pixel) {
      if (unique[pixel]) return;
      unique[pixel] = 1;
      const offset = pixel * 4;
      if (img.data[offset + 3] < 128) return;
      const x = pixel % img.width;
      const y = (pixel - x) / img.width;
      const rgb = [img.data[offset], img.data[offset + 1], img.data[offset + 2]];
      let sides = 0;
      if (y === 0) sides |= 1;
      if (x === img.width - 1) sides |= 2;
      if (y === img.height - 1) sides |= 4;
      if (x === 0) sides |= 8;
      result.push({ pixel: pixel, rgb: rgb, lab: srgbToLab(rgb), sides: sides });
    };
    for (let x = 0; x < img.width; x++) {
      add(x);
      add((img.height - 1) * img.width + x);
    }
    for (let y = 0; y < img.height; y++) {
      add(y * img.width);
      add(y * img.width + img.width - 1);
    }
    return result;
  }

  function cornerNeighborhoodPixels(width, height) {
    const xs = [];
    const ys = [];
    const xCandidates = [0, Math.min(1, width - 1), Math.max(0, width - 2), width - 1];
    const yCandidates = [0, Math.min(1, height - 1), Math.max(0, height - 2), height - 1];
    for (let i = 0; i < xCandidates.length; i++) if (xs.indexOf(xCandidates[i]) < 0) xs.push(xCandidates[i]);
    for (let i = 0; i < yCandidates.length; i++) if (ys.indexOf(yCandidates[i]) < 0) ys.push(yCandidates[i]);
    const pixels = [];
    for (let y = 0; y < ys.length; y++) {
      for (let x = 0; x < xs.length; x++) pixels.push(ys[y] * width + xs[x]);
    }
    return pixels;
  }

  function matchingCorners(img, backgroundLab, tolerance) {
    const corners = [[0, 0], [img.width - 1, 0], [0, img.height - 1], [img.width - 1, img.height - 1]];
    const matchedCorners = [false, false, false, false];
    let groups = 0;
    for (let i = 0; i < corners.length; i++) {
      const cx = corners[i][0];
      const cy = corners[i][1];
      let matched = 0;
      let total = 0;
      for (let dy = 0; dy <= 1; dy++) {
        for (let dx = 0; dx <= 1; dx++) {
          const x = cx === 0 ? dx : cx - dx;
          const y = cy === 0 ? dy : cy - dy;
          const offset = (y * img.width + x) * 4;
          if (img.data[offset + 3] < 128) continue;
          total++;
          const lab = srgbToLab([img.data[offset], img.data[offset + 1], img.data[offset + 2]]);
          if (ciede2000(backgroundLab, lab) <= tolerance) matched++;
        }
      }
      if (total > 0 && matched / total >= 0.75) {
        matchedCorners[i] = true;
        groups++;
      }
    }
    return { count: groups, matches: matchedCorners };
  }

  function robustBorderBackground(img, samples, tolerance) {
    if (tolerance <= 0 || !samples.length) return null;
    const buckets = new Map();
    for (let i = 0; i < samples.length; i++) {
      const sample = samples[i];
      const key = ((sample.rgb[0] >> 4) << 8) | ((sample.rgb[1] >> 4) << 4) | (sample.rgb[2] >> 4);
      const bucket = buckets.get(key);
      if (bucket) {
        bucket.count++;
        bucket.r += sample.rgb[0];
        bucket.g += sample.rgb[1];
        bucket.b += sample.rgb[2];
      } else {
        buckets.set(key, {
          count: 1,
          r: sample.rgb[0],
          g: sample.rgb[1],
          b: sample.rgb[2],
          first: sample
        });
      }
    }
    const anchors = Array.from(buckets.values())
      .sort(function (a, b) { return b.count - a.count; })
      .slice(0, 20)
      .map(function (bucket) {
        const rgb = [
          Math.round(bucket.r / bucket.count),
          Math.round(bucket.g / bucket.count),
          Math.round(bucket.b / bucket.count)
        ];
        return { first: bucket.first, rgb: rgb, lab: srgbToLab(rgb) };
      });
    const corners = cornerNeighborhoodPixels(img.width, img.height);
    const sampleByPixel = Object.create(null);
    for (let i = 0; i < samples.length; i++) sampleByPixel[samples[i].pixel] = samples[i];
    for (let i = 0; i < corners.length && anchors.length < 24; i++) {
      const sample = sampleByPixel[corners[i]];
      if (!sample) continue;
      let exists = false;
      for (let j = 0; j < anchors.length; j++) {
        if (ciede2000(anchors[j].lab, sample.lab) <= tolerance) {
          exists = true;
          break;
        }
      }
      if (!exists) anchors.push({ first: sample, rgb: sample.rgb, lab: sample.lab });
    }

    let selected = null;
    let selectedCornerGroups = 0;
    let selectedSides = 0;
    let selectedSpread = Infinity;
    let selectedShare = 0;
    let selectedCornerMask = [false, false, false, false];
    for (let i = 0; i < anchors.length; i++) {
      const anchor = anchors[i];
      const cluster = [];
      let sides = 0;
      let spread = 0;
      const sideMatches = [0, 0, 0, 0];
      const sideTotals = [0, 0, 0, 0];
      for (let j = 0; j < samples.length; j++) {
        const sample = samples[j];
        const distance = ciede2000(anchor.lab, sample.lab);
        let bit = 1;
        for (let side = 0; side < 4; side++) {
          if (sample.sides & bit) {
            sideTotals[side]++;
            if (distance <= tolerance) sideMatches[side]++;
          }
          bit <<= 1;
        }
        if (distance <= tolerance) {
          cluster.push(sample);
          sides |= sample.sides;
          spread = Math.max(spread, distance);
        }
      }
      let sideCount = 0;
      for (let bit = 1; bit <= 8; bit <<= 1) if (sides & bit) sideCount++;
      const sideRatios = sideMatches.map(function (count, side) {
        return sideTotals[side] ? count / sideTotals[side] : 0;
      });
      const strongSides = sideRatios.filter(function (ratio) { return ratio >= 0.55; }).length;
      const cornerMatch = matchingCorners(img, anchor.lab, tolerance);
      const cornerGroups = cornerMatch.count;
      const share = cluster.length / samples.length;
      const cornerDominanceSafe = !(cornerGroups === 4 && share < FOUR_CORNER_MIN_BORDER_SHARE);
      const confident = cornerDominanceSafe
        && spread <= tolerance
        && sideCount >= 1
        && cornerGroups >= 2
        && share >= 0.2
        && (strongSides >= 1 || share >= 0.5);
      if (cornerGroups === 4 && share >= 0.3 && share < FOUR_CORNER_MIN_BORDER_SHARE) return null;
      if (!confident) continue;
      if (cornerGroups > selectedCornerGroups
        || (cornerGroups === selectedCornerGroups && sideCount > selectedSides)
        || (cornerGroups === selectedCornerGroups && sideCount === selectedSides && spread < selectedSpread)) {
        selected = cluster;
        selectedCornerGroups = cornerGroups;
        selectedSides = sideCount;
        selectedSpread = spread;
        selectedShare = share;
        selectedCornerMask = cornerMatch.matches;
      }
    }
    if (!selected || (selectedCornerGroups === 4 && selectedShare < FOUR_CORNER_MIN_BORDER_SHARE)) return null;
    const rgb = [
      median(selected.map(function (sample) { return sample.rgb[0]; })),
      median(selected.map(function (sample) { return sample.rgb[1]; })),
      median(selected.map(function (sample) { return sample.rgb[2]; }))
    ];
    return {
      rgb: rgb,
      lab: srgbToLab(rgb),
      cornerCount: selectedCornerGroups,
      corners: selectedCornerMask
    };
  }

  function hasInteriorSeparation(img, backgroundLab, tolerance) {
    let samples = 0;
    let separated = 0;
    const x0 = Math.floor(img.width * 0.2);
    const x1 = Math.max(x0 + 1, Math.ceil(img.width * 0.8));
    const y0 = Math.floor(img.height * 0.2);
    const y1 = Math.max(y0 + 1, Math.ceil(img.height * 0.8));
    const stepX = Math.max(1, Math.floor((x1 - x0) / 8));
    const stepY = Math.max(1, Math.floor((y1 - y0) / 8));
    for (let y = y0; y < y1; y += stepY) {
      for (let x = x0; x < x1; x += stepX) {
        const offset = (y * img.width + x) * 4;
        if (img.data[offset + 3] < 128) continue;
        samples++;
        const lab = srgbToLab([img.data[offset], img.data[offset + 1], img.data[offset + 2]]);
        if (ciede2000(backgroundLab, lab) > tolerance * 1.5) separated++;
      }
    }
    return samples > 0 && separated / samples >= 0.08;
  }

  function createBackgroundMatcher(img, backgroundLab, tolerance) {
    const distanceCache = new Map();
    return function (pixel) {
      const offset = pixel * 4;
      const key = (img.data[offset] << 16) | (img.data[offset + 1] << 8) | img.data[offset + 2];
      let value = distanceCache.get(key);
      if (value === undefined) {
        const lab = srgbToLab([img.data[offset], img.data[offset + 1], img.data[offset + 2]]);
        value = ciede2000(backgroundLab, lab) <= tolerance;
        distanceCache.set(key, value);
      }
      return value;
    };
  }

  function perimeterPixels(img) {
    const result = [];
    for (let x = 0; x < img.width; x++) result.push(x);
    for (let y = 1; y < img.height; y++) result.push(y * img.width + img.width - 1);
    for (let x = img.width - 2; x >= 0; x--) result.push((img.height - 1) * img.width + x);
    for (let y = img.height - 2; y > 0; y--) result.push(y * img.width);
    return result;
  }

  function connectedBorderSeeds(img, isBackgroundColor, cornerMatches) {
    const perimeter = perimeterPixels(img);
    const count = perimeter.length;
    const allowed = new Uint8Array(img.width * img.height);
    if (!count || !cornerMatches) return allowed;

    const borderBackground = new Uint8Array(count);
    const cornerSeeds = new Uint8Array(count);
    const perimeterIndex = new Int32Array(img.width * img.height);
    perimeterIndex.fill(-1);
    for (let i = 0; i < count; i++) {
      const pixel = perimeter[i];
      perimeterIndex[pixel] = i;
      borderBackground[i] = isBackgroundColor(pixel) ? 1 : 0;
    }

    const cornerPoints = [
      [0, 0],
      [img.width - 1, 0],
      [0, img.height - 1],
      [img.width - 1, img.height - 1]
    ];
    for (let i = 0; i < cornerPoints.length; i++) {
      if (!cornerMatches[i]) continue;
      const cx = cornerPoints[i][0];
      const cy = cornerPoints[i][1];
      for (let dy = 0; dy <= 1; dy++) {
        for (let dx = 0; dx <= 1; dx++) {
          const x = cx === 0 ? dx : cx - dx;
          const y = cy === 0 ? dy : cy - dy;
          const index = perimeterIndex[y * img.width + x];
          if (index >= 0 && borderBackground[index]) cornerSeeds[index] = 1;
        }
      }
    }

    const runIds = new Int32Array(count);
    runIds.fill(-1);
    const runHasCorner = [];
    let runIndex = 0;
    let scanStart = 0;
    while (scanStart < count && borderBackground[scanStart]) scanStart++;
    for (let offset = 0; offset < count; offset++) {
      const i = (scanStart + offset) % count;
      if (!borderBackground[i] || runIds[i] >= 0) continue;
      let cursor = i;
      let hasCorner = false;
      while (borderBackground[cursor] && runIds[cursor] < 0) {
        runIds[cursor] = runIndex;
        if (cornerSeeds[cursor]) hasCorner = true;
        cursor = (cursor + 1) % count;
      }
      runHasCorner.push(hasCorner);
      runIndex++;
    }
    for (let i = 0; i < count; i++) {
      const run = runIds[i];
      if (run >= 0 && runHasCorner[run]) allowed[perimeter[i]] = 1;
    }
    return allowed;
  }

  function buildForegroundMask(img, options) {
    options = options || {};
    const coverage = alphaCoverage(img);
    const mode = options.mode === 'flood' ? 'flood' : 'none';
    const tolerance = Number.isFinite(options.tolerance) ? options.tolerance : 12;
    if (mode === 'none') return { width: img.width, height: img.height, coverage: coverage, background: null };

    const border = collectOpaqueBorder(img);
    const background = robustBorderBackground(img, border, tolerance);
    if (!background || !hasInteriorSeparation(img, background.lab, tolerance)) {
      return { width: img.width, height: img.height, coverage: coverage, background: null };
    }

    const isBackgroundColor = createBackgroundMatcher(img, background.lab, tolerance);
    const accepted = connectedBorderSeeds(img, isBackgroundColor, background.corners);

    const visited = new Uint8Array(img.width * img.height);
    const queue = new Int32Array(img.width * img.height);
    let head = 0;
    let tail = 0;
    for (let i = 0; i < border.length; i++) {
      const pixel = border[i].pixel;
      if (!accepted[pixel] || visited[pixel] || coverage[pixel] <= 0) continue;
      visited[pixel] = 1;
      queue[tail++] = pixel;
    }
    while (head < tail) {
      const pixel = queue[head++];
      const x = pixel % img.width;
      const y = (pixel - x) / img.width;
      if (x > 0) visit(pixel - 1);
      if (x + 1 < img.width) visit(pixel + 1);
      if (y > 0) visit(pixel - img.width);
      if (y + 1 < img.height) visit(pixel + img.width);
    }
    for (let i = 0; i < tail; i++) coverage[queue[i]] = 0;
    return { width: img.width, height: img.height, coverage: coverage, background: background };

    function visit(pixel) {
      if (visited[pixel] || coverage[pixel] <= 0) return;
      if (!isBackgroundColor(pixel)) return;
      visited[pixel] = 1;
      queue[tail++] = pixel;
    }
  }

  function subjectBBox(mask) {
    let minX = mask.width;
    let minY = mask.height;
    let maxX = -1;
    let maxY = -1;
    for (let pixel = 0; pixel < mask.coverage.length; pixel++) {
      if (mask.coverage[pixel] < 0.5) continue;
      const x = pixel % mask.width;
      const y = (pixel - x) / mask.width;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
    return maxX < 0 ? null : {
      minX: minX,
      minY: minY,
      maxX: maxX,
      maxY: maxY,
      width: maxX - minX + 1,
      height: maxY - minY + 1
    };
  }

  function cropImageMask(img, mask, x0, y0, x1, y1) {
    x0 = clamp(Math.floor(x0), 0, img.width - 1);
    y0 = clamp(Math.floor(y0), 0, img.height - 1);
    x1 = clamp(Math.ceil(x1), x0 + 1, img.width);
    y1 = clamp(Math.ceil(y1), y0 + 1, img.height);
    const width = x1 - x0;
    const height = y1 - y0;
    const data = new Uint8ClampedArray(width * height * 4);
    const coverage = new Float32Array(width * height);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const source = (y + y0) * img.width + x + x0;
        const target = y * width + x;
        data[target * 4] = img.data[source * 4];
        data[target * 4 + 1] = img.data[source * 4 + 1];
        data[target * 4 + 2] = img.data[source * 4 + 2];
        data[target * 4 + 3] = img.data[source * 4 + 3];
        coverage[target] = mask.coverage[source];
      }
    }
    return {
      image: { width: width, height: height, data: data },
      mask: {
        width: width,
        height: height,
        coverage: coverage,
        background: mask.background || null
      }
    };
  }

  function cropToSubject(img, mask) {
    const box = subjectBBox(mask);
    if (!box) return { image: img, mask: mask };
    const pad = Math.max(1, Math.round(Math.min(box.width, box.height) * 0.01));
    return cropImageMask(
      img,
      mask,
      Math.max(0, box.minX - pad),
      Math.max(0, box.minY - pad),
      Math.min(img.width, box.maxX + 1 + pad),
      Math.min(img.height, box.maxY + 1 + pad)
    );
  }

  function cropToAspect(img, mask, targetWidth, targetHeight) {
    const target = targetWidth / targetHeight;
    const current = img.width / img.height;
    if (Math.abs(target - current) < 1e-9) return { image: img, mask: mask };
    const box = subjectBBox(mask);
    const cx = box ? (box.minX + box.maxX + 1) / 2 : img.width / 2;
    const cy = box ? (box.minY + box.maxY + 1) / 2 : img.height / 2;
    let width;
    let height;
    if (target > current) {
      width = img.width;
      height = Math.max(1, Math.round(width / target));
    } else {
      height = img.height;
      width = Math.max(1, Math.round(height * target));
    }
    const x0 = Math.round(clamp(cx - width / 2, 0, img.width - width));
    const y0 = Math.round(clamp(cy - height / 2, 0, img.height - height));
    return cropImageMask(img, mask, x0, y0, x0 + width, y0 + height);
  }

  function containToAspect(img, mask, targetWidth, targetHeight) {
    const target = targetWidth / targetHeight;
    const current = img.width / img.height;
    if (Math.abs(target - current) < 1e-9) return { image: img, mask: mask };
    let width;
    let height;
    if (target > current) {
      height = img.height;
      width = Math.max(img.width, Math.round(height * target));
    } else {
      width = img.width;
      height = Math.max(img.height, Math.round(width / target));
    }
    const x0 = Math.floor((width - img.width) / 2);
    const y0 = Math.floor((height - img.height) / 2);
    const data = new Uint8ClampedArray(width * height * 4);
    const coverage = new Float32Array(width * height);
    for (let y = 0; y < img.height; y++) {
      for (let x = 0; x < img.width; x++) {
        const sourcePixel = y * img.width + x;
        const targetPixel = (y + y0) * width + x + x0;
        const sourceOffset = sourcePixel * 4;
        const targetOffset = targetPixel * 4;
        data[targetOffset] = img.data[sourceOffset];
        data[targetOffset + 1] = img.data[sourceOffset + 1];
        data[targetOffset + 2] = img.data[sourceOffset + 2];
        data[targetOffset + 3] = img.data[sourceOffset + 3];
        coverage[targetPixel] = mask.coverage[sourcePixel];
      }
    }
    return {
      image: { width: width, height: height, data: data },
      mask: {
        width: width,
        height: height,
        coverage: coverage,
        background: mask.background || null
      }
    };
  }

  function extendMaskedRgb(img, mask) {
    const count = img.width * img.height;
    const owner = new Int32Array(count);
    owner.fill(-1);
    const queue = new Int32Array(count);
    let head = 0;
    let tail = 0;
    for (let pixel = 0; pixel < count; pixel++) {
      if (mask.coverage[pixel] < 128 / 255) continue;
      owner[pixel] = pixel;
      queue[tail++] = pixel;
    }
    if (tail === 0) return img;
    while (head < tail) {
      const pixel = queue[head++];
      const x = pixel % img.width;
      const y = (pixel - x) / img.width;
      if (x > 0) visit(pixel - 1, pixel);
      if (x + 1 < img.width) visit(pixel + 1, pixel);
      if (y > 0) visit(pixel - img.width, pixel);
      if (y + 1 < img.height) visit(pixel + img.width, pixel);
    }
    const data = new Uint8ClampedArray(img.data);
    for (let pixel = 0; pixel < count; pixel++) {
      if (mask.coverage[pixel] >= 128 / 255) continue;
      const source = owner[pixel] * 4;
      const target = pixel * 4;
      data[target] = img.data[source];
      data[target + 1] = img.data[source + 1];
      data[target + 2] = img.data[source + 2];
    }
    return { width: img.width, height: img.height, data: data };

    function visit(next, from) {
      if (owner[next] !== -1) return;
      owner[next] = owner[from];
      queue[tail++] = next;
    }
  }

  function rectangleOverlap(a0, a1, b0, b1) {
    return Math.max(0, Math.min(a1, b1) - Math.max(a0, b0));
  }

  function areaResample(img, mask, width, height) {
    const count = width * height;
    const result = {
      width: width,
      height: height,
      linearRgb: new Float32Array(count * 3),
      coverage: new Float32Array(count),
      variance: new Float32Array(count),
      edgeX: new Float32Array(count),
      edgeY: new Float32Array(count)
    };
    const cellWidth = img.width / width;
    const cellHeight = img.height / height;
    const cellArea = cellWidth * cellHeight;
    for (let gy = 0; gy < height; gy++) {
      const sy = gy * cellHeight;
      const ey = (gy + 1) * cellHeight;
      for (let gx = 0; gx < width; gx++) {
        const sx = gx * cellWidth;
        const ex = (gx + 1) * cellWidth;
        const gridPixel = gy * width + gx;
        let foregroundArea = 0;
        let r = 0;
        let g = 0;
        let b = 0;
        let secondMoment = 0;
        const yStart = Math.max(0, Math.floor(sy));
        const yEnd = Math.min(img.height - 1, Math.ceil(ey) - 1);
        const xStart = Math.max(0, Math.floor(sx));
        const xEnd = Math.min(img.width - 1, Math.ceil(ex) - 1);
        for (let y = yStart; y <= yEnd; y++) {
          const overlapY = rectangleOverlap(y, y + 1, sy, ey);
          for (let x = xStart; x <= xEnd; x++) {
            const footprint = rectangleOverlap(x, x + 1, sx, ex) * overlapY;
            if (footprint <= 0) continue;
            const sourcePixel = y * img.width + x;
            const foreground = mask.coverage[sourcePixel];
            if (foreground <= 0) continue;
            const weight = footprint * foreground;
            const offset = sourcePixel * 4;
            const lr = SRGB_TO_LINEAR[img.data[offset]];
            const lg = SRGB_TO_LINEAR[img.data[offset + 1]];
            const lb = SRGB_TO_LINEAR[img.data[offset + 2]];
            foregroundArea += weight;
            r += lr * weight;
            g += lg * weight;
            b += lb * weight;
            secondMoment += (lr * lr + lg * lg + lb * lb) * weight;
          }
        }
        result.coverage[gridPixel] = clamp(foregroundArea / cellArea, 0, 1);
        if (foregroundArea <= 0) continue;
        const rgb = gridPixel * 3;
        const rr = r / foregroundArea;
        const gg = g / foregroundArea;
        const bb = b / foregroundArea;
        result.linearRgb[rgb] = rr;
        result.linearRgb[rgb + 1] = gg;
        result.linearRgb[rgb + 2] = bb;
        result.variance[gridPixel] = Math.max(0, secondMoment / foregroundArea - (rr * rr + gg * gg + bb * bb));
      }
    }
    computeEdges(result);
    return result;
  }

  function computeEdges(samples) {
    for (let y = 0; y < samples.height; y++) {
      for (let x = 0; x < samples.width; x++) {
        const pixel = y * samples.width + x;
        if (x + 1 < samples.width) samples.edgeX[pixel] = colorDistance(samples, pixel, pixel + 1);
        if (y + 1 < samples.height) samples.edgeY[pixel] = colorDistance(samples, pixel, pixel + samples.width);
      }
    }
  }

  function colorDistance(samples, a, b) {
    if (samples.coverage[a] <= 0 || samples.coverage[b] <= 0) return 0;
    const ar = a * 3;
    const br = b * 3;
    const dr = samples.linearRgb[ar] - samples.linearRgb[br];
    const dg = samples.linearRgb[ar + 1] - samples.linearRgb[br + 1];
    const db = samples.linearRgb[ar + 2] - samples.linearRgb[br + 2];
    return Math.sqrt((dr * dr + dg * dg + db * db) / 3);
  }

  function targetLabAt(samples, pixel) {
    const rgb = pixel * 3;
    return srgbToLab([
      Math.round(linearToSrgb(samples.linearRgb[rgb])),
      Math.round(linearToSrgb(samples.linearRgb[rgb + 1])),
      Math.round(linearToSrgb(samples.linearRgb[rgb + 2]))
    ]);
  }

  function validCell(samples, pixel) {
    if (samples.coverage[pixel] < 0.5) return false;
    const rgb = pixel * 3;
    return Number.isFinite(samples.linearRgb[rgb])
      && Number.isFinite(samples.linearRgb[rgb + 1])
      && Number.isFinite(samples.linearRgb[rgb + 2]);
  }

  function buildCandidates(samples, palette, topK) {
    const count = samples.width * samples.height;
    topK = Math.max(1, Math.min(topK, palette.length));
    const preK = Math.min(palette.length, Math.max(topK * 3, 18));
    const labels = new Uint16Array(count * topK);
    const costs = new Float32Array(count * topK);
    costs.fill(Infinity);
    const margins = new Float32Array(count);
    const targetLabs = new Float32Array(count * 3);

    for (let pixel = 0; pixel < count; pixel++) {
      if (!validCell(samples, pixel)) continue;
      const lab = targetLabAt(samples, pixel);
      targetLabs[pixel * 3] = lab[0];
      targetLabs[pixel * 3 + 1] = lab[1];
      targetLabs[pixel * 3 + 2] = lab[2];

      const nearIndex = new Int32Array(preK);
      const nearDistance = new Float64Array(preK);
      nearDistance.fill(Infinity);
      for (let i = 0; i < palette.length; i++) {
        const entryLab = palette[i].lab;
        const dl = lab[0] - entryLab[0];
        const da = lab[1] - entryLab[1];
        const db = lab[2] - entryLab[2];
        const distance = dl * dl + da * da + db * db;
        if (distance >= nearDistance[preK - 1]) continue;
        let position = preK - 1;
        while (position > 0 && distance < nearDistance[position - 1]) {
          nearDistance[position] = nearDistance[position - 1];
          nearIndex[position] = nearIndex[position - 1];
          position--;
        }
        nearDistance[position] = distance;
        nearIndex[position] = i;
      }

      const rankLabels = new Uint16Array(topK);
      const rankCosts = new Float64Array(topK);
      rankCosts.fill(Infinity);
      for (let i = 0; i < preK; i++) {
        const label = nearIndex[i];
        const cost = ciede2000(lab, palette[label].lab);
        if (cost >= rankCosts[topK - 1]) continue;
        let position = topK - 1;
        while (position > 0 && cost < rankCosts[position - 1]) {
          rankCosts[position] = rankCosts[position - 1];
          rankLabels[position] = rankLabels[position - 1];
          position--;
        }
        rankCosts[position] = cost;
        rankLabels[position] = label;
      }
      const offset = pixel * topK;
      for (let i = 0; i < topK; i++) {
        labels[offset + i] = rankLabels[i];
        costs[offset + i] = rankCosts[i];
      }
      margins[pixel] = topK > 1 ? Math.max(0, rankCosts[1] - rankCosts[0]) : 0;
    }
    return {
      width: samples.width,
      height: samples.height,
      labels: labels,
      costs: costs,
      margins: margins,
      targetLabs: targetLabs,
      topK: topK
    };
  }

  function comparePalette(palette, a, b) {
    if (palette[a].code < palette[b].code) return -1;
    if (palette[a].code > palette[b].code) return 1;
    return a - b;
  }

  function candidateCost(candidates, pixel, label) {
    const offset = pixel * candidates.topK;
    for (let i = 0; i < candidates.topK; i++) {
      if (candidates.labels[offset + i] === label) return candidates.costs[offset + i];
    }
    return -1;
  }

  function dataCost(candidates, palette, pixel, label, extraCosts) {
    const cached = candidateCost(candidates, pixel, label);
    if (cached >= 0) return cached;
    const key = pixel * palette.length + label;
    if (extraCosts.has(key)) return extraCosts.get(key);
    const target = [
      candidates.targetLabs[pixel * 3],
      candidates.targetLabs[pixel * 3 + 1],
      candidates.targetLabs[pixel * 3 + 2]
    ];
    const cost = ciede2000(target, palette[label].lab);
    extraCosts.set(key, cost);
    return cost;
  }

  function edgeBetween(samples, a, b) {
    return Math.abs(a - b) === 1 ? samples.edgeX[Math.min(a, b)] : samples.edgeY[Math.min(a, b)];
  }

  function pairCost(samples, a, b, labelA, labelB, smoothness, edgeSigma) {
    if (!validCell(samples, a) || !validCell(samples, b) || labelA === labelB) return 0;
    const edge = edgeBetween(samples, a, b);
    return smoothness * Math.exp(-0.5 * Math.pow(edge / edgeSigma, 2));
  }

  function collectChoices(samples, candidates, labels, pixel) {
    const choices = [];
    const offset = pixel * candidates.topK;
    for (let i = 0; i < candidates.topK; i++) {
      const label = candidates.labels[offset + i];
      if (choices.indexOf(label) < 0) choices.push(label);
    }
    const x = pixel % samples.width;
    const y = Math.floor(pixel / samples.width);
    const neighbors = [
      x > 0 ? pixel - 1 : -1,
      x + 1 < samples.width ? pixel + 1 : -1,
      y > 0 ? pixel - samples.width : -1,
      y + 1 < samples.height ? pixel + samples.width : -1
    ];
    for (let i = 0; i < neighbors.length; i++) {
      const neighbor = neighbors[i];
      if (neighbor < 0 || !validCell(samples, neighbor)) continue;
      const label = labels[neighbor];
      if (choices.indexOf(label) < 0) choices.push(label);
    }
    return choices;
  }

  function localEnergy(samples, palette, candidates, labels, extraCosts, smoothness, edgeSigma, pixel, label) {
    let energy = dataCost(candidates, palette, pixel, label, extraCosts);
    const x = pixel % samples.width;
    const y = Math.floor(pixel / samples.width);
    if (x > 0 && validCell(samples, pixel - 1)) {
      energy += pairCost(samples, pixel - 1, pixel, labels[pixel - 1], label, smoothness, edgeSigma);
    }
    if (x + 1 < samples.width && validCell(samples, pixel + 1)) {
      energy += pairCost(samples, pixel, pixel + 1, label, labels[pixel + 1], smoothness, edgeSigma);
    }
    if (y > 0 && validCell(samples, pixel - samples.width)) {
      energy += pairCost(samples, pixel - samples.width, pixel, labels[pixel - samples.width], label, smoothness, edgeSigma);
    }
    if (y + 1 < samples.height && validCell(samples, pixel + samples.width)) {
      energy += pairCost(samples, pixel, pixel + samples.width, label, labels[pixel + samples.width], smoothness, edgeSigma);
    }
    return energy;
  }

  function optimizeSpatial(samples, palette, candidates, options) {
    const count = samples.width * samples.height;
    const labels = new Uint16Array(count);
    const usage = new Uint32Array(palette.length);
    const extraCosts = new Map();
    for (let pixel = 0; pixel < count; pixel++) {
      if (!validCell(samples, pixel)) continue;
      const label = candidates.labels[pixel * candidates.topK];
      labels[pixel] = label;
      usage[label]++;
    }
    const smoothness = options.smoothness;
    const edgeSigma = options.edgeSigma;
    let iterations = 0;
    for (let iteration = 0; iteration < options.maxIterations; iteration++) {
      let changed = false;
      for (let order = 0; order < 4; order++) {
        const red = order === 0;
        const black = order === 1;
        const reverse = order === 3;
        const start = reverse ? count - 1 : 0;
        const end = reverse ? -1 : count;
        const step = reverse ? -1 : 1;
        for (let pixel = start; pixel !== end; pixel += step) {
          if (!validCell(samples, pixel)) continue;
          const x = pixel % samples.width;
          const y = Math.floor(pixel / samples.width);
          if (red && ((x + y) & 1) !== 0) continue;
          if (black && ((x + y) & 1) !== 1) continue;
          const current = labels[pixel];
          const choices = collectChoices(samples, candidates, labels, pixel);
          let best = current;
          let bestLocal = localEnergy(samples, palette, candidates, labels, extraCosts, smoothness, edgeSigma, pixel, current);
          let bestUsage = usage[current];
          for (let i = 0; i < choices.length; i++) {
            const candidate = choices[i];
            if (candidate === current) continue;
            const energy = localEnergy(samples, palette, candidates, labels, extraCosts, smoothness, edgeSigma, pixel, candidate);
            if (energy < bestLocal - EPSILON
              || (Math.abs(energy - bestLocal) <= EPSILON
                && (usage[candidate] > bestUsage
                  || (usage[candidate] === bestUsage && comparePalette(palette, candidate, best) < 0)))) {
              best = candidate;
              bestLocal = energy;
              bestUsage = usage[candidate];
            }
          }
          if (best !== current) {
            usage[current]--;
            usage[best]++;
            labels[pixel] = best;
            changed = true;
          }
        }
      }
      iterations = iteration + 1;
      if (!changed) break;
    }
    return { labels: labels, iterations: iterations };
  }

  function analyzeSmallRegions(samples, palette, candidates, labels, maxRegionSize) {
    const count = samples.width * samples.height;
    const visited = new Uint8Array(count);
    const regions = [];
    for (let start = 0; start < count; start++) {
      if (visited[start] || !validCell(samples, start)) continue;
      const label = labels[start];
      const queue = [start];
      const cells = [];
      visited[start] = 1;
      let head = 0;
      while (head < queue.length) {
        const pixel = queue[head++];
        cells.push(pixel);
        const x = pixel % samples.width;
        const y = Math.floor(pixel / samples.width);
        const neighbors = [
          x > 0 ? pixel - 1 : -1,
          x + 1 < samples.width ? pixel + 1 : -1,
          y > 0 ? pixel - samples.width : -1,
          y + 1 < samples.height ? pixel + samples.width : -1
        ];
        for (let i = 0; i < neighbors.length; i++) {
          const next = neighbors[i];
          if (next < 0 || visited[next] || !validCell(samples, next) || labels[next] !== label) continue;
          visited[next] = 1;
          queue.push(next);
        }
      }
      if (cells.length > maxRegionSize) continue;
      let margin = 0;
      let maxEdge = 0;
      let minX = samples.width;
      let minY = samples.height;
      let maxX = -1;
      let maxY = -1;
      const boundary = [];
      for (let i = 0; i < cells.length; i++) {
        const pixel = cells[i];
        const x = pixel % samples.width;
        const y = Math.floor(pixel / samples.width);
        minX = Math.min(minX, x);
        minY = Math.min(minY, y);
        maxX = Math.max(maxX, x);
        maxY = Math.max(maxY, y);
        margin += candidates.margins[pixel];
        if (x > 0 && validCell(samples, pixel - 1)) {
          maxEdge = Math.max(maxEdge, samples.edgeX[pixel - 1]);
          if (labels[pixel - 1] !== label) boundary.push(labels[pixel - 1]);
        }
        if (x + 1 < samples.width && validCell(samples, pixel + 1)) {
          maxEdge = Math.max(maxEdge, samples.edgeX[pixel]);
          if (labels[pixel + 1] !== label) boundary.push(labels[pixel + 1]);
        }
        if (y > 0 && validCell(samples, pixel - samples.width)) {
          maxEdge = Math.max(maxEdge, samples.edgeY[pixel - samples.width]);
          if (labels[pixel - samples.width] !== label) boundary.push(labels[pixel - samples.width]);
        }
        if (y + 1 < samples.height && validCell(samples, pixel + samples.width)) {
          maxEdge = Math.max(maxEdge, samples.edgeY[pixel]);
          if (labels[pixel + samples.width] !== label) boundary.push(labels[pixel + samples.width]);
        }
      }
      const width = maxX - minX + 1;
      const height = maxY - minY + 1;
      const longThin = Math.max(width, height) >= 3 && Math.min(width, height) <= 1;
      regions.push({
        label: label,
        cells: cells,
        margin: margin / cells.length,
        maxEdge: maxEdge,
        longThin: longThin,
        boundary: boundary
      });
    }
    return regions;
  }

  function componentDelta(samples, palette, candidates, labels, extraCosts, smoothness, edgeSigma, cells, replacement) {
    const owned = Object.create(null);
    for (let i = 0; i < cells.length; i++) owned[cells[i]] = true;
    let delta = 0;
    for (let i = 0; i < cells.length; i++) {
      const pixel = cells[i];
      delta += dataCost(candidates, palette, pixel, replacement, extraCosts)
        - dataCost(candidates, palette, pixel, labels[pixel], extraCosts);
    }
    for (let i = 0; i < cells.length; i++) {
      const pixel = cells[i];
      const x = pixel % samples.width;
      const y = Math.floor(pixel / samples.width);
      const neighbors = [
        x > 0 ? pixel - 1 : -1,
        x + 1 < samples.width ? pixel + 1 : -1,
        y > 0 ? pixel - samples.width : -1,
        y + 1 < samples.height ? pixel + samples.width : -1
      ];
      for (let j = 0; j < neighbors.length; j++) {
        const next = neighbors[j];
        if (next < 0 || owned[next] || !validCell(samples, next)) continue;
        delta += pairCost(samples, pixel, next, replacement, labels[next], smoothness, edgeSigma)
          - pairCost(samples, pixel, next, labels[pixel], labels[next], smoothness, edgeSigma);
      }
    }
    return delta;
  }

  function cleanupRegions(samples, palette, candidates, labels, options) {
    let changed = 0;
    const extraCosts = new Map();
    const maxPasses = options.passes;
    for (let pass = 0; pass < maxPasses; pass++) {
      const regions = analyzeSmallRegions(samples, palette, candidates, labels, options.maxRegionSize);
      let passChanged = false;
      for (let i = 0; i < regions.length; i++) {
        const region = regions[i];
        if (region.longThin) continue;
        if (region.maxEdge >= options.strongEdge) continue;
        if (region.margin > options.confidence) continue;
        let best = -1;
        let bestDelta = Infinity;
        for (let j = 0; j < region.boundary.length; j++) {
          const replacement = region.boundary[j];
          if (replacement === region.label) continue;
          const delta = componentDelta(
            samples,
            palette,
            candidates,
            labels,
            extraCosts,
            options.smoothness,
            options.edgeSigma,
            region.cells,
            replacement
          );
          if (delta < bestDelta - EPSILON
            || (Math.abs(delta - bestDelta) <= EPSILON && comparePalette(palette, replacement, best < 0 ? replacement : best) < 0)) {
            best = replacement;
            bestDelta = delta;
          }
        }
        if (best >= 0 && bestDelta < -0.01) {
          for (let j = 0; j < region.cells.length; j++) labels[region.cells[j]] = best;
          changed += region.cells.length;
          passChanged = true;
        }
      }
      if (!passChanged) break;
    }
    return changed;
  }

  function countLabels(samples, labels) {
    const counts = new Map();
    for (let pixel = 0; pixel < labels.length; pixel++) {
      if (!validCell(samples, pixel)) continue;
      const label = labels[pixel];
      counts.set(label, (counts.get(label) || 0) + 1);
    }
    return counts;
  }

  function nearestUsedLabel(samples, palette, candidates, labels, sourceLabel, counts) {
    let best = -1;
    let bestDistance = Infinity;
    counts.forEach(function (count, label) {
      if (label === sourceLabel) return;
      const distance = ciede2000(palette[sourceLabel].lab, palette[label].lab);
      if (distance < bestDistance || (distance === bestDistance && comparePalette(palette, label, best) < 0)) {
        bestDistance = distance;
        best = label;
      }
    });
    return best;
  }

  function enforceColorBudget(samples, palette, candidates, labels, maxColors, options) {
    if (!maxColors || maxColors <= 0 || maxColors >= palette.length) return 0;
    const extraCosts = new Map();
    let changed = 0;
    let counts = countLabels(samples, labels);
    let guard = 0;
    while (counts.size > maxColors && guard++ < palette.length * 2) {
      let victim = -1;
      let victimCount = Infinity;
      counts.forEach(function (count, label) {
        if (count < victimCount
          || (count === victimCount && comparePalette(palette, label, victim < 0 ? label : victim) < 0)) {
          victim = label;
          victimCount = count;
        }
      });
      if (victim < 0 || counts.size <= 1) break;
      const regions = analyzeSmallRegions(samples, palette, candidates, labels, samples.width * samples.height);
      const victimCells = [];
      for (let i = 0; i < regions.length; i++) {
        if (regions[i].label !== victim) continue;
        for (let j = 0; j < regions[i].cells.length; j++) victimCells.push(regions[i].cells[j]);
      }
      if (!victimCells.length) break;
      const fallback = nearestUsedLabel(samples, palette, candidates, labels, victim, counts);
      if (fallback < 0) break;
      const replacements = new Int16Array(victimCells.length);
      replacements.fill(fallback);
      for (let i = 0; i < regions.length; i++) {
        const region = regions[i];
        if (region.label !== victim) continue;
        let best = fallback;
        let bestDelta = Infinity;
        const choices = [];
        for (let j = 0; j < region.boundary.length; j++) {
          if (choices.indexOf(region.boundary[j]) < 0) choices.push(region.boundary[j]);
        }
        if (!choices.length) choices.push(fallback);
        for (let j = 0; j < choices.length; j++) {
          const label = choices[j];
          if (label === victim) continue;
          const delta = componentDelta(
            samples,
            palette,
            candidates,
            labels,
            extraCosts,
            options.smoothness,
            options.edgeSigma,
            region.cells,
            label
          );
          if (delta < bestDelta - EPSILON
            || (Math.abs(delta - bestDelta) <= EPSILON && comparePalette(palette, label, best) < 0)) {
            best = label;
            bestDelta = delta;
          }
        }
        for (let j = 0; j < region.cells.length; j++) {
          const regionIndex = victimCells.indexOf(region.cells[j]);
          if (regionIndex >= 0) replacements[regionIndex] = best;
        }
      }
      for (let i = 0; i < victimCells.length; i++) {
        if (labels[victimCells[i]] === victim) {
          labels[victimCells[i]] = replacements[i];
          changed++;
        }
      }
      counts = countLabels(samples, labels);
    }
    return changed;
  }

  function applyOutline(cells, width, height, palette, outlineIndex) {
    const target = outlineIndex >= 0 && outlineIndex < palette.length ? outlineIndex : findWhiteIndex(palette);
    if (target < 0) return 0;
    const snapshot = Int16Array.from(cells);
    let changed = false;
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const index = y * width + x;
        if (snapshot[index] >= 0) continue;
        let near = false;
        for (let dy = -1; dy <= 1 && !near; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            const nx = x + dx;
            const ny = y + dy;
            if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
            if (snapshot[ny * width + nx] >= 0) {
              near = true;
              break;
            }
          }
        }
        if (near) {
          cells[index] = target;
          changed = true;
        }
      }
    }
    return changed ? target : -1;
  }

  function findWhiteIndex(palette) {
    for (let i = 0; i < palette.length; i++) if (palette[i].code === 'H2') return i;
    for (let i = 0; i < palette.length; i++) {
      const rgb = palette[i].rgb;
      if (rgb[0] === 255 && rgb[1] === 255 && rgb[2] === 255) return i;
    }
    return -1;
  }

  function generateFromRgba(img, options) {
    const started = Date.now();
    options = options || {};
    const width = Math.max(1, Math.min(200, options.w | 0 || 52));
    const height = Math.max(1, Math.min(200, options.h | 0 || width));
    const palette = preparePalette(options.palette);
    if (!palette.length) throw new Error('色卡为空');
    if (!img || !img.width || !img.height || img.data.length !== img.width * img.height * 4) {
      throw new Error('图片数据无效');
    }

    const mode = options.bgMode === 'none' ? 'none' : 'flood';
    const tolerance = Number.isFinite(options.backgroundTolerance)
      ? options.backgroundTolerance
      : clamp((options.bgThreshold || 36) / 3, 6, 16);
    const framingMask = options.preserveFraming
      ? {
        width: img.width,
        height: img.height,
        coverage: alphaCoverage(img),
        background: null
      }
      : null;
    let mask = buildForegroundMask(img, { mode: mode, tolerance: tolerance });
    const backgroundConfirmed = !!mask.background;
    let backgroundRemoved = 0;
    for (let i = 0; i < mask.coverage.length; i++) {
      if (mask.coverage[i] < 0.5) backgroundRemoved++;
    }

    let work = img;
    if (!framingMask && options.cropToSubject !== false && backgroundRemoved > 0) {
      const cropped = cropToSubject(img, mask);
      work = cropped.image;
      mask = cropped.mask;
    }
    const fitted = options.fitMode === 'contain'
      ? containToAspect(work, mask, width, height)
      : cropToAspect(work, framingMask || mask, width, height);
    work = fitted.image;
    mask = fitted.mask;
    work = extendMaskedRgb(work, mask);

    const samples = areaResample(work, mask, width, height);
    const requestedColors = options.maxColors || options.k || 30;
    let topK = options.topK || (requestedColors <= 20 ? 5 : requestedColors <= 30 ? 6 : 5);
    topK = Math.max(3, topK);
    const candidates = buildCandidates(samples, palette, topK);
    const spatialOptions = {
      smoothness: Number.isFinite(options.smoothness) ? options.smoothness : 0.35,
      edgeSigma: Number.isFinite(options.edgeSigma) ? options.edgeSigma : 0.12,
      maxIterations: Number.isFinite(options.spatialIterations)
        ? options.spatialIterations
        : width * height > 12000 ? 2 : width * height > 6000 ? 3 : 4
    };
    let optimized;
    if (options.spatial === false) {
      const initialLabels = new Uint16Array(width * height);
      for (let pixel = 0; pixel < initialLabels.length; pixel++) {
        if (validCell(samples, pixel)) initialLabels[pixel] = candidates.labels[pixel * candidates.topK];
      }
      optimized = { labels: initialLabels, iterations: 0 };
    } else {
      optimized = optimizeSpatial(samples, palette, candidates, spatialOptions);
    }
    const labels = optimized.labels;

    let cleanupCells = 0;
    if (options.denoise !== false) {
      cleanupCells += cleanupRegions(samples, palette, candidates, labels, {
        smoothness: spatialOptions.smoothness,
        edgeSigma: spatialOptions.edgeSigma,
        maxRegionSize: Math.max(width, height) > 80 ? 2 : 1,
        passes: 2,
        confidence: 1.15,
        strongEdge: 0.12
      });
    }
    const budgetCells = enforceColorBudget(
      samples,
      palette,
      candidates,
      labels,
      Math.max(1, Math.min(requestedColors, palette.length)),
      spatialOptions
    );

    const cells = new Int16Array(width * height);
    cells.fill(-1);
    for (let pixel = 0; pixel < cells.length; pixel++) {
      if (samples.coverage[pixel] >= 0.5) cells[pixel] = labels[pixel];
    }
    let outlineIndex = -1;
    if (options.outlineOn) {
      outlineIndex = typeof options.outlineIdx === 'number' ? options.outlineIdx : findWhiteIndex(palette);
      applyOutline(cells, width, height, palette, outlineIndex);
    }

    const used = countLabels(samples, cells);
    const invalid = cells.reduce(function (count, value) { return count + (value < 0 ? 1 : 0); }, 0);
    const diagnostics = {
      sourceWidth: img.width,
      sourceHeight: img.height,
      width: width,
      height: height,
      backgroundConfirmed: backgroundConfirmed,
      backgroundRemoved: backgroundRemoved,
      emptyCells: invalid,
      usedColors: used.size,
      requestedColors: requestedColors,
      topK: topK,
      spatialIterations: optimized.iterations,
      cleanupCells: cleanupCells,
      budgetCells: budgetCells,
      elapsedMs: Date.now() - started
    };
    return {
      cells: cells,
      w: width,
      h: height,
      src: null,
      outlineIndex: outlineIndex,
      diagnostics: diagnostics
    };
  }

  function prepareSource(img, options) {
    options = options || {};
    const iw = img.naturalWidth || img.width;
    const ih = img.naturalHeight || img.height;
    if (!iw || !ih) throw new Error('图片尺寸无效');
    const maxSide = Math.max(320, Math.min(1400, options.maxSourceSide || 960));
    const scale = Math.min(1, maxSide / Math.max(iw, ih));
    const sw = Math.max(1, Math.round(iw * scale));
    const sh = Math.max(1, Math.round(ih * scale));
    const canvas = document.createElement('canvas');
    canvas.width = sw;
    canvas.height = sh;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('Canvas 不可用');
    if (ctx.filter !== undefined) {
      const filters = [];
      if (options.brightness && options.brightness !== 100) filters.push('brightness(' + options.brightness + '%)');
      if (options.contrast && options.contrast !== 100) filters.push('contrast(' + options.contrast + '%)');
      if (options.saturation && options.saturation !== 100) filters.push('saturate(' + options.saturation + '%)');
      if (filters.length) ctx.filter = filters.join(' ');
    }
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, sw, sh);
    const data = ctx.getImageData(0, 0, sw, sh).data;
    return { width: sw, height: sh, data: data };
  }

  function processImage(img, options) {
    return generateFromRgba(prepareSource(img, options), options);
  }

  let activeWorkerTask = null;

  function processImageAsync(img, options) {
    const source = prepareSource(img, options);
    const WorkerCtor = ROOT.Worker;
    if (typeof WorkerCtor !== 'function') {
      return Promise.resolve(generateFromRgba(source, options));
    }
    if (activeWorkerTask) {
      activeWorkerTask.worker.terminate();
      try {
        activeWorkerTask.reject(new Error('生成已取消'));
      } catch (error) {
        // The stale request is intentionally ignored by the caller.
      }
      activeWorkerTask = null;
    }
    return new Promise(function (resolve, reject) {
      let worker;
      try {
        worker = new WorkerCtor('./js/engine.js');
      } catch (error) {
        resolve(generateFromRgba(source, options));
        return;
      }
      let settled = false;
      const task = { worker: worker, reject: reject };
      activeWorkerTask = task;
      const finish = function (callback, value) {
        if (settled) return;
        settled = true;
        worker.terminate();
        if (activeWorkerTask === task) activeWorkerTask = null;
        callback(value);
      };
      const fallbackOnMainThread = function () {
        if (settled) return;
        settled = true;
        worker.terminate();
        if (activeWorkerTask === task) activeWorkerTask = null;
        try {
          resolve(generateFromRgba(source, options));
        } catch (error) {
          reject(error);
        }
      };
      worker.onmessage = function (event) {
        const message = event && event.data;
        if (!message) {
          finish(reject, new Error('算法返回为空'));
          return;
        }
        if (message.type === 'done' && message.result) {
          finish(resolve, message.result);
        } else {
          finish(reject, new Error(message.message || '算法执行失败'));
        }
      };
      worker.onerror = fallbackOnMainThread;
      if (typeof worker.onTerminate === 'function') {
        worker.onTerminate(fallbackOnMainThread);
      }
      try {
        worker.postMessage({ type: 'generate', img: source, options: options });
      } catch (error) {
        fallbackOnMainThread();
      }
    });
  }

  B.engine = {
    processImage: processImage,
    processImageAsync: processImageAsync,
    generateFromRgba: generateFromRgba,
    _test: {
      srgbToLab: srgbToLab,
      ciede2000: ciede2000,
      buildForegroundMask: buildForegroundMask,
      connectedBorderSeeds: connectedBorderSeeds,
      createBackgroundMatcher: createBackgroundMatcher,
      areaResample: areaResample,
      preparePalette: preparePalette,
      findWhiteIndex: findWhiteIndex
    }
  };
  B.processImageAsync = processImageAsync;

  if (typeof window === 'undefined' && typeof self !== 'undefined' && typeof self.postMessage === 'function') {
    self.onmessage = function (event) {
      const message = event && event.data;
      if (!message || message.type !== 'generate') return;
      try {
        const result = generateFromRgba(message.img, message.options);
        self.postMessage({ type: 'done', result: result }, [result.cells.buffer]);
      } catch (error) {
        self.postMessage({
          type: 'error',
          message: error && error.message ? error.message : String(error)
        });
      }
    };
  }
})(typeof window !== 'undefined' ? window : self);
