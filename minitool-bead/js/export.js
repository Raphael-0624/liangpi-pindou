/* Canvas 导出：图纸、成品、分享长图。只返回 data URL，不触发浏览器下载。 */
(function () {
  'use strict';
  const B = (window.Bead = window.Bead || {});

  function usageList(cells, palette) {
    const counts = new Array(palette.colors.length).fill(0);
    for (let i = 0; i < cells.length; i++) {
      if (cells[i] >= 0) counts[cells[i]]++;
    }
    const list = [];
    for (let i = 0; i < counts.length; i++) {
      if (counts[i] > 0) list.push({ i: i, count: counts[i] });
    }
    list.sort(function (a, b) { return b.count - a.count; });
    return list.map(function (item, index) {
      const color = palette.colors[item.i];
      return {
        seq: index + 1,
        i: item.i,
        code: color.code,
        zh: color.zh,
        en: color.en,
        hex: color.hex,
        count: item.count
      };
    });
  }

  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function gridCanvas(state, options) {
    options = options || {};
    const cells = state.cells;
    const width = state.w;
    const height = state.h;
    const palette = state.palette;
    const cell = Math.max(4, options.cell || 18);
    const ruler = !!options.ruler;
    const axisPad = ruler ? Math.max(34, cell * 1.05) : 4;
    const left = ruler ? axisPad : 4;
    const top = ruler ? axisPad : 4;
    const rightPad = ruler ? axisPad : 4;
    const bottomPad = ruler ? axisPad : 4;
    const canvas = document.createElement('canvas');
    canvas.width = Math.ceil(left + width * cell + rightPad);
    canvas.height = Math.ceil(top + height * cell + bottomPad);
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    const mode = options.mode || 'grid';
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const index = cells[y * width + x];
        if (index < 0) continue;
        const color = palette.colors[index];
        const px = left + x * cell;
        const py = top + y * cell;
        if (mode === 'bead' && cell >= 6) {
          ctx.beginPath();
          ctx.arc(px + cell / 2, py + cell / 2, cell * 0.46, 0, Math.PI * 2);
          ctx.fillStyle = color.hex;
          ctx.fill();
          ctx.beginPath();
          ctx.arc(px + cell * 0.38, py + cell * 0.36, cell * 0.18, 0, Math.PI * 2);
          ctx.fillStyle = 'rgba(255,255,255,.35)';
          ctx.fill();
        } else {
          ctx.fillStyle = color.hex;
          ctx.fillRect(px, py, cell + 0.5, cell + 0.5);
        }
      }
    }

    if (options.grid !== false && cell >= 7) {
      ctx.strokeStyle = 'rgba(0,0,0,.15)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let x = 0; x <= width; x++) {
        const px = Math.round(left + x * cell) + 0.5;
        ctx.moveTo(px, top);
        ctx.lineTo(px, top + height * cell);
      }
      for (let y = 0; y <= height; y++) {
        const py = Math.round(top + y * cell) + 0.5;
        ctx.moveTo(left, py);
        ctx.lineTo(left + width * cell, py);
      }
      ctx.stroke();
    }

    if (ruler) {
      ctx.strokeStyle = 'rgba(0,0,0,.38)';
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      for (let x = 10; x < width; x += 10) {
        const px = Math.round(left + x * cell) + 0.5;
        ctx.moveTo(px, top);
        ctx.lineTo(px, top + height * cell);
      }
      for (let y = 10; y < height; y += 10) {
        const py = Math.round(top + y * cell) + 0.5;
        ctx.moveTo(left, py);
        ctx.lineTo(left + width * cell, py);
      }
      ctx.stroke();
    }

    if (mode === 'grid' && cell >= 9) {
      ctx.font = '600 ' + Math.max(6, Math.min(cell * 0.32, 24)).toFixed(1) +
        'px Menlo, Consolas, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          const index = cells[y * width + x];
          if (index < 0) continue;
          const color = palette.colors[index];
          const light = B.color.luminance(color.hex) > 0.55;
          ctx.fillStyle = light ? 'rgba(0,0,0,.72)' : 'rgba(255,255,255,.94)';
          ctx.fillText(String(color.code || ''),
            left + x * cell + cell / 2, top + y * cell + cell / 2 + 0.5);
        }
      }
    }

    if (ruler) {
      const fontSize = Math.max(10, Math.min(23, axisPad * 0.42));
      const topTextY = top - axisPad * 0.34;
      const bottomTextY = top + height * cell + axisPad * 0.34;
      const leftTextX = left - axisPad * 0.34;
      const rightTextX = left + width * cell + axisPad * 0.34;

      function setTickStyle(index) {
        const major = (index + 1) % 10 === 0;
        ctx.font = (major ? '700 ' : '500 ') + fontSize.toFixed(1) +
          'px Menlo, Consolas, monospace';
        ctx.fillStyle = major ? '#22231F' : '#73746E';
      }

      ctx.textBaseline = 'middle';
      for (let x = 0; x < width; x++) {
        const px = left + (x + 0.5) * cell;
        setTickStyle(x);
        ctx.textAlign = 'center';
        ctx.fillText(String(x + 1), px, topTextY);
        ctx.fillText(String(x + 1), px, bottomTextY);
      }

      for (let y = 0; y < height; y++) {
        const py = top + (y + 0.5) * cell;
        setTickStyle(y);
        ctx.textAlign = 'right';
        ctx.fillText(String(y + 1), leftTextX, py);
        ctx.textAlign = 'left';
        ctx.fillText(String(y + 1), rightTextX, py);
      }
    }

    ctx.strokeStyle = 'rgba(0,0,0,.35)';
    ctx.lineWidth = 1;
    ctx.strokeRect(left + 0.5, top + 0.5, width * cell, height * cell);
    return canvas;
  }

  function drawAuthor(ctx, state, right, top) {
    const avatarSize = 88;
    const gap = 16;
    const label = '倒吸一口凉皮';
    ctx.font = '700 42px -apple-system, PingFang SC, sans-serif';
    const textWidth = ctx.measureText(label).width;
    const startX = right - textWidth - gap - avatarSize;
    const centerY = top + avatarSize / 2;
    if (state.authorAvatar) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(startX + avatarSize / 2, centerY, avatarSize / 2, 0, Math.PI * 2);
      ctx.clip();
      ctx.drawImage(state.authorAvatar, startX, centerY - avatarSize / 2, avatarSize, avatarSize);
      ctx.restore();
      ctx.beginPath();
      ctx.arc(startX + avatarSize / 2, centerY, avatarSize / 2, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(17,18,20,.14)';
      ctx.lineWidth = 2;
      ctx.stroke();
    }
    ctx.fillStyle = '#17181A';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, startX + avatarSize + gap, centerY + 1);
  }

  function pattern(state, mode) {
    const usage = usageList(state.cells, state.palette);
    const maxSide = Math.max(state.w, state.h);
    const cell = Math.max(12, Math.min(120, Math.floor(2900 / maxSide)));
    const displayMode = mode === 'block' || mode === 'bead' ? mode : 'grid';
    const grid = gridCanvas(state, {
      cell: cell,
      mode: displayMode,
      grid: displayMode === 'grid',
      ruler: true
    });
    const edge = 96;
    const headerHeight = 230;
    const legendGap = 16;
    const legendHeight = 82;
    const legendRowGap = 16;
    const legendColumns = 10;
    const legendRows = Math.max(1, Math.ceil(usage.length / legendColumns));
    const canvasWidth = Math.max(grid.width + edge * 2, 2400);
    const legendTop = edge + headerHeight + grid.height + 74;
    const canvasHeight = legendTop + legendRows * (legendHeight + legendRowGap) + 126;
    const canvas = document.createElement('canvas');
    canvas.width = canvasWidth;
    canvas.height = canvasHeight;
    const ctx = canvas.getContext('2d');
    B.visual.drawBlurredCover(ctx, state.sourceImage, canvas.width, canvas.height, {
      scale: 2,
      blur: Math.max(32, Math.round(Math.min(canvas.width, canvas.height) * 0.018)),
      brightness: 0.76,
      saturation: 0.9,
      darkness: 0.26,
      fallback: '#17181b'
    });
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,.42)';
    ctx.shadowBlur = 54;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 28;
    ctx.fillStyle = 'rgba(255,255,255,.94)';
    roundRect(ctx, 34, 34, canvas.width - 68, canvas.height - 68, 34);
    ctx.fill();
    ctx.restore();

    ctx.fillStyle = '#17181A';
    ctx.font = '700 58px -apple-system, PingFang SC, sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText('凉皮拼豆', edge, 64);
    const total = usage.reduce(function (sum, item) { return sum + item.count; }, 0);
    ctx.fillStyle = '#555650';
    ctx.font = '700 32px Menlo, Consolas, monospace';
    const miniW = state.w * 2.6 / 10;
    const miniH = state.h * 2.6 / 10;
    const standardW = state.w * 5 / 10;
    const standardH = state.h * 5 / 10;
    ctx.fillText(state.w + ' × ' + state.h + ' 格  ·  ' + usage.length + ' 色  ·  ' +
      total + ' 颗', edge, 146);
    ctx.font = '700 28px Menlo, Consolas, monospace';
    ctx.fillText('迷你豆 ' + miniW.toFixed(1) + ' × ' + miniH.toFixed(1) +
      ' cm  ·  标准豆 ' + standardW.toFixed(1) + ' × ' + standardH.toFixed(1) + ' cm', edge, 190);

    ctx.drawImage(grid, Math.round((canvas.width - grid.width) / 2), edge + headerHeight);

    const innerWidth = canvas.width - edge * 2;
    const bubbleWidth = Math.floor((innerWidth - (legendColumns - 1) * legendGap) / legendColumns);
    usage.forEach(function (item, index) {
      const column = index % legendColumns;
      const row = Math.floor(index / legendColumns);
      const x = edge + column * (bubbleWidth + legendGap);
      const y = legendTop + row * (legendHeight + legendRowGap);
      roundRect(ctx, x, y, bubbleWidth, legendHeight, legendHeight / 2);
      ctx.fillStyle = item.hex;
      ctx.fill();
      ctx.strokeStyle = 'rgba(17,18,20,.14)';
      ctx.lineWidth = 1.5;
      ctx.stroke();
      const ink = B.color.luminance(item.hex) > 0.58
        ? 'rgba(17,18,20,.9)'
        : 'rgba(255,255,255,.96)';
      ctx.fillStyle = ink;
      ctx.font = '700 30px Menlo, Consolas, monospace';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(item.code, x + 24, y + legendHeight / 2);
      ctx.textAlign = 'right';
      ctx.fillText(String(item.count), x + bubbleWidth - 24, y + legendHeight / 2);
    });

    drawAuthor(ctx, state, canvas.width - edge, 58);
    return canvas.toDataURL('image/jpeg', 0.92);
  }

  function longImage(state) {
    const usage = usageList(state.cells, state.palette);
    const total = usage.reduce(function (sum, item) { return sum + item.count; }, 0);
    const stats = B.stats(state.cells, state.palette, state.board, {
      w: state.w, h: state.h, speed: 20, unitPrice: 0.02
    });
    const width = 1080;
    const pad = 62;
    const inner = width - pad * 2;
    const previewCell = Math.max(4, Math.min(12, Math.floor(inner / Math.max(state.w, state.h))));
    const preview = gridCanvas(state, { cell: previewCell, mode: 'bead', grid: false, ruler: false });
    const patternCell = Math.max(4, Math.min(14, Math.floor(inner / Math.max(state.w, state.h))));
    const chart = gridCanvas(state, {
      cell: patternCell,
      mode: 'grid',
      grid: patternCell >= 8,
      ruler: patternCell >= 10
    });
    const previewTop = 250;
    const previewHeight = Math.min(640, preview.height);
    const chartTitle = previewTop + previewHeight + 66;
    const chartTop = chartTitle + 34;
    const chartHeight = Math.min(760, chart.height);
    const legendTitle = chartTop + chartHeight + 72;
    const legendTop = legendTitle + 30;
    const rows = Math.ceil(usage.length / 2);
    const height = legendTop + rows * 86 + 92;
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#F8F8F3';
    ctx.fillRect(0, 0, width, height);
    ctx.fillStyle = '#E8F64A';
    ctx.fillRect(0, 0, width, 16);
    ctx.fillStyle = '#17181A';
    ctx.font = '700 54px -apple-system, PingFang SC, sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(state.name || '我的拼豆图纸', pad, 62);
    ctx.fillStyle = '#77776F';
    ctx.font = '22px Menlo, Consolas, monospace';
    ctx.fillText(state.w + ' × ' + state.h + ' 格  ·  ' + total + ' 颗  ·  ' + usage.length + ' 色', pad, 136);
    ctx.fillText(stats.cmW.toFixed(1) + ' × ' + stats.cmH.toFixed(1) + ' cm  ·  约 ' +
      B.exporter.fmtTime(stats.minutes), pad, 174);

    ctx.fillStyle = '#FFFFFF';
    roundRect(ctx, pad - 18, previewTop - 18, inner + 36, previewHeight + 36, 22);
    ctx.fill();
    ctx.drawImage(preview, (width - preview.width) / 2, previewTop);

    ctx.fillStyle = '#17181A';
    ctx.font = '700 32px -apple-system, PingFang SC, sans-serif';
    ctx.fillText('图纸预览', pad, chartTitle);
    ctx.fillStyle = '#FFFFFF';
    roundRect(ctx, pad - 18, chartTop - 18, inner + 36, chartHeight + 36, 22);
    ctx.fill();
    ctx.drawImage(chart, (width - chart.width) / 2, chartTop);

    ctx.fillStyle = '#17181A';
    ctx.font = '700 32px -apple-system, PingFang SC, sans-serif';
    ctx.fillText('色号清单', pad, legendTitle);
    usage.forEach(function (item, index) {
      const column = index % 2;
      const row = Math.floor(index / 2);
      const x = pad + column * (inner / 2);
      const y = legendTop + row * 86;
      ctx.fillStyle = '#FFFFFF';
      roundRect(ctx, x, y, inner / 2 - 14, 70, 12);
      ctx.fill();
      ctx.fillStyle = item.hex;
      roundRect(ctx, x + 12, y + 11, 48, 48, 8);
      ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,.12)';
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.fillStyle = '#17181A';
      ctx.font = '600 21px Menlo, Consolas, monospace';
      ctx.fillText(item.code, x + 74, y + 13);
      ctx.fillStyle = '#77776F';
      ctx.font = '17px -apple-system, PingFang SC, sans-serif';
      ctx.fillText(item.zh + ' · ' + item.count + ' 颗', x + 74, y + 41);
    });
    ctx.fillStyle = '#9A9992';
    ctx.font = '18px -apple-system, PingFang SC, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('图片只在本机处理 · 色卡为屏幕近似值', width / 2, height - 46);
    return canvas.toDataURL('image/png');
  }

  function usageImage(state) {
    const usage = usageList(state.cells, state.palette);
    const width = 1080;
    const pad = 64;
    const rows = Math.max(1, Math.ceil(usage.length / 2));
    const height = 230 + rows * 94 + 90;
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#F8F8F3';
    ctx.fillRect(0, 0, width, height);
    ctx.fillStyle = '#E8F64A';
    ctx.fillRect(0, 0, width, 15);
    ctx.fillStyle = '#17181A';
    ctx.font = '700 48px -apple-system, PingFang SC, sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText((state.name || '拼豆图纸') + ' · 采购清单', pad, 60);
    ctx.fillStyle = '#77776F';
    ctx.font = '21px Menlo, Consolas, monospace';
    const total = usage.reduce(function (sum, item) { return sum + item.count; }, 0);
    ctx.fillText(state.w + ' × ' + state.h + ' 格  ·  ' + usage.length + ' 色  ·  ' + total + ' 颗', pad, 128);
    const columnWidth = (width - pad * 2) / 2;
    usage.forEach(function (item, index) {
      const x = pad + (index % 2) * columnWidth;
      const y = 205 + Math.floor(index / 2) * 94;
      ctx.fillStyle = '#FFFFFF';
      roundRect(ctx, x, y, columnWidth - 15, 78, 12);
      ctx.fill();
      ctx.fillStyle = item.hex;
      roundRect(ctx, x + 12, y + 12, 54, 54, 8);
      ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,.14)';
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.fillStyle = '#17181A';
      ctx.font = '600 22px Menlo, Consolas, monospace';
      ctx.fillText(item.code, x + 79, y + 15);
      ctx.fillStyle = '#77776F';
      ctx.font = '17px -apple-system, PingFang SC, sans-serif';
      ctx.fillText(item.zh + ' · ' + item.count + ' 颗', x + 79, y + 45);
    });
    ctx.fillStyle = '#9A9992';
    ctx.font = '18px -apple-system, PingFang SC, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('采购建议：实际用量 +10% · 色卡为屏幕近似值', width / 2, height - 45);
    return canvas.toDataURL('image/png');
  }

  function fmtTime(minutes) {
    if (minutes < 60) return Math.max(1, Math.round(minutes)) + ' 分钟';
    const hours = Math.floor(minutes / 60);
    const rest = Math.round(minutes % 60);
    return hours + ' 小时' + (rest ? ' ' + rest + ' 分' : '');
  }

  B.usageList = usageList;
  B.makeGridCanvas = gridCanvas;
  B.exporter = {
    pattern: pattern,
    long: longImage,
    usage: usageImage,
    fmtTime: fmtTime
  };
})();
