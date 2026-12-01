/* Node verification for the classic-script MirrorPin engine.
 * This is intentionally dependency-free so it can run before packaging.
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const sandbox = {
  window: {},
  document: {},
  console,
  setTimeout,
  clearTimeout,
  Promise,
  Map,
  Set,
  Uint8Array,
  Uint8ClampedArray,
  Uint16Array,
  Int16Array,
  Int32Array,
  Float32Array,
  Float64Array,
};
sandbox.window.window = sandbox.window;
vm.createContext(sandbox);
for (const file of ['palettes.js', 'core.js', 'engine.js']) {
  vm.runInContext(fs.readFileSync(path.join(root, 'minitool-bead', 'js', file), 'utf8'), sandbox, {
    filename: file,
  });
}

const Bead = sandbox.window.Bead;
const palette = {
  colors: [
    { code: 'H2', hex: '#FFFFFF' },
    { code: 'H7', hex: '#000000' },
    { code: 'A1', hex: '#FF0000' },
    { code: 'B1', hex: '#00FF00' },
    { code: 'C1', hex: '#0000FF' },
  ],
};

function image(width, height, pixel) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const rgba = pixel(x, y);
      const offset = (y * width + x) * 4;
      data[offset] = rgba[0];
      data[offset + 1] = rgba[1];
      data[offset + 2] = rgba[2];
      data[offset + 3] = rgba[3];
    }
  }
  return { width, height, data };
}

function generate(source, options) {
  return Bead.engine.generateFromRgba(source, Object.assign({
    w: 12,
    h: 12,
    palette,
    bgMode: 'flood',
    backgroundTolerance: 6,
    k: 4,
    topK: 4,
    spatial: true,
    spatialIterations: 2,
    denoise: true,
  }, options));
}

const redSquare = image(30, 30, (x, y) => (
  x >= 8 && x < 22 && y >= 8 && y < 22
    ? [220, 20, 30, 255]
    : [245, 245, 240, 255]
));
const masked = generate(redSquare);
assert.equal(masked.diagnostics.backgroundConfirmed, true);
assert.ok(masked.diagnostics.backgroundRemoved > 0);
assert.ok(masked.diagnostics.emptyCells > 0);
assert.ok(masked.diagnostics.usedColors <= 4);
assert.ok(Array.from(masked.cells).every((value) => value < palette.colors.length));

const repeated = generate(redSquare);
assert.deepEqual(Array.from(masked.cells), Array.from(repeated.cells), 'same input must be deterministic');

const whiteSubject = image(20, 20, (x, y) => (
  x >= 4 && x < 16 && y >= 4 && y < 16
    ? [250, 250, 250, 255]
    : [255, 255, 255, 255]
));
const protectedWhite = generate(whiteSubject, { backgroundTolerance: 3 });
assert.equal(protectedWhite.diagnostics.backgroundConfirmed, false);
assert.equal(protectedWhite.diagnostics.emptyCells, 0);

const transparent = image(20, 20, (x) => (
  x < 10 ? [220, 20, 30, 255] : [0, 0, 0, 0]
));
const alphaResult = generate(transparent, { bgMode: 'none' });
assert.ok(alphaResult.diagnostics.emptyCells > 0);
assert.ok(alphaResult.diagnostics.usedColors >= 1);

const opaqueResult = generate(redSquare, { bgMode: 'none' });
assert.equal(opaqueResult.diagnostics.emptyCells, 0, 'opaque images must fill every grid cell');
assert.equal(opaqueResult.diagnostics.backgroundConfirmed, false);

const offCenterSubject = image(40, 20, (x, y) => (
  x >= 2 && x < 15 && y >= 2 && y < 18
    ? [220, 20, 30, 255]
    : [245, 245, 240, 255]
));
const croppedFraming = generate(offCenterSubject, { w: 20, h: 20 });
const preservedFraming = generate(offCenterSubject, { w: 20, h: 20, preserveFraming: true });
assert.equal(croppedFraming.diagnostics.backgroundConfirmed, true);
assert.equal(preservedFraming.diagnostics.backgroundConfirmed, true);
assert.notDeepEqual(
  Array.from(croppedFraming.cells),
  Array.from(preservedFraming.cells),
  'background removal must optionally preserve the original framing'
);
assert.equal(preservedFraming.w, 20);
assert.equal(preservedFraming.h, 20);

const beigeBackground = image(60, 40, (x, y) => {
  if (y >= 25 && x < 10) return [210, 60, 50, 255];
  if (y >= 25 && x >= 50) return [40, 80, 180, 255];
  const dx = x - 30;
  const dy = y - 18;
  if (dx * dx + dy * dy < 12 * 12) return [210, 60, 50, 255];
  return [250, 235, 214, 255];
});
const relaxedBackground = generate(beigeBackground, {
  w: 20,
  h: 20,
  backgroundTolerance: 10,
});
assert.equal(
  relaxedBackground.diagnostics.backgroundConfirmed,
  true,
  'non-white backgrounds must work when the lower corners contain the subject'
);
assert.ok(relaxedBackground.diagnostics.backgroundRemoved > 0);

const twoCornerBackground = image(60, 60, (x, y) => {
  if (y < 20) return [252, 235, 212, 255];
  if (y === 59 && x >= 25 && x < 35) return [252, 235, 212, 255];
  return [50 + (x % 20), 60 + (y % 20), 70 + ((x * y) % 20), 255];
});
const seededMask = Bead.engine._test.buildForegroundMask(twoCornerBackground, {
  mode: 'flood',
  tolerance: 10,
});
assert.ok(seededMask.background, 'two matching corners should confirm a background');
assert.deepEqual(Array.from(seededMask.background.corners), [true, true, false, false]);
assert.equal(seededMask.coverage[0], 0, 'the corner-connected background should be removed');
assert.ok(
  seededMask.coverage[59 * 60 + 30] > 0,
  'an isolated similar-color subject run on the border must not become a seed'
);

const oneCornerBackground = image(60, 60, (x, y) => (
  x < 20 && y < 20
    ? [252, 235, 212, 255]
    : [40 + (x % 25), 70 + (y % 25), 100 + ((x + y) % 25), 255]
));
const oneCornerMask = Bead.engine._test.buildForegroundMask(oneCornerBackground, {
  mode: 'flood',
  tolerance: 10,
});
assert.equal(oneCornerMask.background, null, 'one matching corner must not auto-remove background');

const fourCornerBorderSubject = image(100, 100, (x, y) => (
  y >= 60 && x >= 20 && x < 80
    ? [220, 50, 40, 255]
    : [252, 238, 214, 255]
));
const fourCornerMask = Bead.engine._test.buildForegroundMask(fourCornerBorderSubject, {
  mode: 'flood',
  tolerance: 12,
});
assert.ok(fourCornerMask.background, 'a four-corner background around 85% of the border should be accepted');
assert.equal(fourCornerMask.background.cornerCount, 4);
assert.deepEqual(Array.from(fourCornerMask.background.corners), [true, true, true, true]);
assert.equal(fourCornerMask.coverage[0], 0, 'the corner background should be removed');
assert.ok(
  fourCornerMask.coverage[80 * 100 + 50] > 0,
  'a subject touching the bottom edge must remain after background removal'
);

const wrappedBorder = image(8, 8, () => [40, 40, 40, 255]);
const wrappedAllowed = Bead.engine._test.connectedBorderSeeds(
  wrappedBorder,
  (pixel) => {
    const x = pixel % wrappedBorder.width;
    const y = (pixel - x) / wrappedBorder.width;
    return (y === 0 && x <= 2) || (x === 0 && y <= 2);
  },
  [true, false, false, false]
);
assert.equal(wrappedAllowed[0], 1, 'a wrapped border run must retain its corner seed');
assert.equal(wrappedAllowed[2], 1, 'the wrapped border run must stay connected past the top corner');
assert.equal(wrappedAllowed[1 * 8], 1, 'the wrapped border run must include its end segment');

const allBorderBackground = image(8, 8, () => [40, 40, 40, 255]);
const allBorderAllowed = Bead.engine._test.connectedBorderSeeds(
  allBorderBackground,
  () => true,
  [false, true, false, false]
);
let allowedBorderPixels = 0;
for (let i = 0; i < allBorderAllowed.length; i++) allowedBorderPixels += allBorderAllowed[i];
assert.equal(
  allowedBorderPixels,
  2 * 8 + 2 * 8 - 4,
  'a wholly background border should be accepted as one circular run'
);

const tallImage = image(20, 40, (x, y) => (
  y < 20 ? [220, 20, 20, 255] : [20, 20, 220, 255]
));
const contained = generate(tallImage, {
  w: 20,
  h: 20,
  bgMode: 'none',
  cropToSubject: false,
  fitMode: 'contain',
});
assert.equal(contained.cells[0], -1, 'contain mode pads unused side cells');
assert.notEqual(contained.cells[9 * 20 + 10], -1);
assert.notEqual(contained.cells[19 * 20 + 10], -1);
assert.notEqual(
  contained.cells[9 * 20 + 10],
  contained.cells[19 * 20 + 10],
  'contain mode keeps both ends of a tall image'
);

const cropSource = new Int16Array(20 * 20);
cropSource.fill(-1);
for (let y = 5; y < 11; y++) {
  for (let x = 4; x < 14; x++) {
    cropSource[y * 20 + x] = x % 2;
  }
}
const autoCrop = Bead.autoCropSquare(cropSource, 20, 20);
assert.ok(autoCrop);
assert.equal(autoCrop.w, 12);
assert.equal(autoCrop.h, 12);
assert.equal(autoCrop.canCrop, true);
assert.equal(autoCrop.content.w, 10);
assert.equal(autoCrop.content.h, 6);
for (let y = 0; y < autoCrop.h; y++) {
  for (let x = 0; x < autoCrop.w; x++) {
    const atEdge = x === 0 || y === 0 || x === autoCrop.w - 1 || y === autoCrop.h - 1;
    if (atEdge) assert.equal(autoCrop.cells[y * autoCrop.w + x], -1);
  }
}
assert.notEqual(autoCrop.cells[3 * autoCrop.w + 1], -1, 'crop keeps the original bead pattern');

const alreadyTight = Bead.autoCropSquare(new Int16Array([
  -1, -1, -1, -1, -1,
  -1, 0, 0, 0, -1,
  -1, 0, 1, 0, -1,
  -1, 0, 0, 0, -1,
  -1, -1, -1, -1, -1
]), 5, 5);
assert.equal(alreadyTight.canCrop, false);
assert.equal(Bead.autoCropSquare(new Int16Array(4).fill(-1), 2, 2), null);

const areaInput = image(3, 1, (x) => [
  [0, 0, 0, 255],
  [60, 60, 60, 255],
  [180, 180, 180, 255],
][x]);
const areaMask = {
  width: 3,
  height: 1,
  coverage: new Float32Array([1, 1, 1]),
};
const samples = Bead.engine._test.areaResample(areaInput, areaMask, 2, 1);
assert.equal(samples.coverage[0], 1);
assert.equal(samples.coverage[1], 1);
assert.ok(samples.linearRgb[0] < samples.linearRgb[3], 'linear-light area sampling must blend progressively');

console.log('engine tests: ok');
