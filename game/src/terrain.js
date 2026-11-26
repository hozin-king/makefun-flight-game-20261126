// The valley itself: a seeded heightfield, the lake, the runway strip, and the
// scenery (trees, town, clouds). Nothing here draws; it hands the renderer plain
// vertex arrays, and the flight model a heightAt(x, z).
window.SKY = window.SKY || {};
SKY.createTerrain = function (random) {
  var cfg = SKY.config;
  var HALF = cfg.WORLD.half;
  var RUNWAY = cfg.RUNWAY;
  var LAKE = cfg.LAKE;

  // --- value noise, 2D, deterministic from the seed -------------------------
  var perm = new Uint8Array(512);
  var p = new Uint8Array(256);
  for (var i = 0; i < 256; i += 1) p[i] = i;
  for (var j = 255; j > 0; j -= 1) {
    var k = Math.floor(random() * (j + 1));
    var t = p[j]; p[j] = p[k]; p[k] = t;
  }
  for (var n = 0; n < 512; n += 1) perm[n] = p[n & 255];

  function fade(t) { return t * t * t * (t * (t * 6 - 15) + 10); }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function grad(h, x, y) {
    switch (h & 3) {
      case 0: return x + y;
      case 1: return -x + y;
      case 2: return x - y;
      default: return -x - y;
    }
  }
  function noise2(x, y) {
    var xi = Math.floor(x), yi = Math.floor(y);
    var xf = x - xi, yf = y - yi;
    var X = xi & 255, Y = yi & 255;
    var u = fade(xf), v = fade(yf);
    var aa = perm[perm[X] + Y], ab = perm[perm[X] + Y + 1];
    var ba = perm[perm[X + 1] + Y], bb = perm[perm[X + 1] + Y + 1];
    return lerp(
      lerp(grad(aa, xf, yf), grad(ba, xf - 1, yf), u),
      lerp(grad(ab, xf, yf - 1), grad(bb, xf - 1, yf - 1), u), v);
  }
  function fbm(x, y) {
    var s = 0, amp = 1, f = 1, norm = 0;
    for (var o = 0; o < 4; o += 1) {
      s += amp * noise2(x * f, y * f);
      norm += amp; amp *= 0.5; f *= 2.1;
    }
    return s / norm;
  }

  function smoothstep(a, b, x) {
    var t = Math.max(0, Math.min(1, (x - a) / (b - a)));
    return t * t * (3 - 2 * t);
  }

  /** Height of the ground at (x, z) in metres. */
  function heightAt(x, z) {
    var d = Math.sqrt(x * x + z * z) / HALF;           // 0 centre, 1 edge
    var rim = smoothstep(0.55, 1.0, d);                // bowl rim rises to the edge
    var h = fbm(x * 0.0011 + 7.3, z * 0.0011 + 2.9) * 95 + rim * 150 + 8;
    // Flatten a shelf for the runway and its apron.
    var dx = Math.abs(x - RUNWAY.x), dz = Math.abs(z - RUNWAY.z);
    var flat = (1 - smoothstep(RUNWAY.length / 2, RUNWAY.length / 2 + 260, dx)) *
               (1 - smoothstep(RUNWAY.width / 2 + 40, RUNWAY.width / 2 + 260, dz));
    h = lerp(h, 0, flat);
    // Carve the lake bowl.
    var dl = Math.sqrt((x - LAKE.x) * (x - LAKE.x) + (z - LAKE.z) * (z - LAKE.z));
    var bowl = 1 - smoothstep(LAKE.radius * 0.55, LAKE.radius * 1.05, dl);
    h = lerp(h, -7, bowl);
    return h;
  }

  function hex(rgb) {
    return [parseInt(rgb.slice(1, 3), 16) / 255, parseInt(rgb.slice(3, 5), 16) / 255, parseInt(rgb.slice(5, 7), 16) / 255];
  }
  var PAL = cfg.PALETTE;
  var COL = {
    grass: hex(PAL.grass), grassDry: hex(PAL.grassDry), wheat: hex(PAL.fieldWheat),
    crop: hex(PAL.fieldCrop), sand: hex(PAL.sand), rock: hex(PAL.rock), water: hex(PAL.water),
  };

  /** Ground colour at (x, z, h, slope): patchwork fields, sand by the water, rock on steeps. */
  function colorAt(x, z, h, slope) {
    var field = fbm(x * 0.004 + 31.7, z * 0.004 + 11.2);
    var patch = fbm(x * 0.0016 + 3.1, z * 0.0016 + 9.4);
    var c;
    if (h < 3.5) c = COL.sand;
    else if (slope > 0.55) c = COL.rock;
    else if (patch > 0.35) c = COL.wheat;
    else if (patch < -0.3) c = COL.crop;
    else c = field > 0.25 ? COL.grassDry : COL.grass;
    var v = 0.92 + 0.16 * fbm(x * 0.02 + 5.5, z * 0.02 + 5.5);
    return [c[0] * v, c[1] * v, c[2] * v];
  }

  /** Build the terrain mesh once: positions, normals, colours. Grid N x N over the world. */
  function buildTerrainMesh() {
    var N = 120;
    var step = (HALF * 2) / N;
    var positions = [], normals = [], colors = [];
    var heights = new Float32Array((N + 1) * (N + 1));
    for (var j = 0; j <= N; j += 1) {
      for (var i = 0; i <= N; i += 1) {
        heights[j * (N + 1) + i] = heightAt(-HALF + i * step, -HALF + j * step);
      }
    }
    function hAt(i, j) {
      i = Math.max(0, Math.min(N, i)); j = Math.max(0, Math.min(N, j));
      return heights[j * (N + 1) + i];
    }
    for (var jj = 0; jj <= N; jj += 1) {
      for (var ii = 0; ii <= N; ii += 1) {
        var x = -HALF + ii * step, z = -HALF + jj * step;
        var h = hAt(ii, jj);
        var sx = (hAt(ii + 1, jj) - hAt(ii - 1, jj)) / (2 * step);
        var sz = (hAt(ii, jj + 1) - hAt(ii, jj - 1)) / (2 * step);
        var inv = 1 / Math.sqrt(1 + sx * sx + sz * sz);
        positions.push(x, h, z);
        normals.push(-sx * inv, inv, -sz * inv);
        var slope = Math.sqrt(sx * sx + sz * sz);
        var col = colorAt(x, z, h, slope);
        colors.push(col[0], col[1], col[2]);
      }
    }
    var indices = [];
    for (var y = 0; y < N; y += 1) {
      for (var xx = 0; xx < N; xx += 1) {
        var a = y * (N + 1) + xx, b = a + 1, c = a + N + 1, d = c + 1;
        indices.push(a, c, b, b, c, d);
      }
    }
    return { positions: new Float32Array(positions), normals: new Float32Array(normals), colors: new Float32Array(colors), indices: new Uint16Array(indices) };
  }

  /** Scatter trees on grassy ground (never on the runway shelf or in the lake). */
  function buildTrees() {
    var trees = [];
    var tries = 0;
    while (trees.length < 260 && tries < 4000) {
      tries += 1;
      var x = (random() * 2 - 1) * (HALF - 120);
      var z = (random() * 2 - 1) * (HALF - 120);
      var h = heightAt(x, z);
      if (h < 4 || h > 90) continue;
      if (Math.abs(x - RUNWAY.x) < RUNWAY.length / 2 + 120 && Math.abs(z - RUNWAY.z) < 200) continue;
      var dl = Math.sqrt((x - LAKE.x) * (x - LAKE.x) + (z - LAKE.z) * (z - LAKE.z));
      if (dl < LAKE.radius + 40) continue;
      trees.push({ x: x, z: z, y: h, s: 0.8 + random() * 0.9, tint: random() });
    }
    return trees;
  }

  /** A small town of boxes beside the runway, with a church tower. */
  function buildTown() {
    var buildings = [];
    var bx = -560, bz = 330;
    for (var i = 0; i < 22; i += 1) {
      var gx = bx + (i % 6) * 46 + random() * 12;
      var gz = bz + Math.floor(i / 6) * 52 + random() * 12;
      var w = 18 + random() * 14, d = 16 + random() * 12, hgt = 9 + random() * 14;
      buildings.push({ x: gx, z: gz, y: heightAt(gx, gz), w: w, d: d, h: hgt, roof: random() > 0.5 });
    }
    buildings.push({ x: bx + 130, z: bz + 30, y: heightAt(bx + 130, bz + 30), w: 14, d: 14, h: 34, roof: true, tower: true });
    return buildings;
  }

  /** Slow-drifting clouds, flat white puffs high above the valley. */
  /** Clouds: 14 clusters of three overlapping puffs, so they read as clouds rather than single balloons. */
  function buildClouds() {
    var clouds = [];
    for (var i = 0; i < 14; i += 1) {
      var x = (random() * 2 - 1) * (HALF - 200), z = (random() * 2 - 1) * (HALF - 200);
      var y = 200 + random() * 120, s = 45 + random() * 55;
      clouds.push({ x: x, y: y, z: z, s: s });
      clouds.push({ x: x + s * 0.75, y: y - s * 0.12, z: z + s * 0.25, s: s * 0.68 });
      clouds.push({ x: x - s * 0.7, y: y - s * 0.08, z: z - s * 0.3, s: s * 0.6 });
    }
    return clouds;
  }

  return {
    heightAt: heightAt,
    buildTerrainMesh: buildTerrainMesh,
    buildTrees: buildTrees,
    buildTown: buildTown,
    buildClouds: buildClouds,
    waterY: LAKE.waterY,
  };
};
