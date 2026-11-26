// The renderer: raw WebGL, no library. One lambert shader with vertex colours and
// fog draws the terrain, the plane, the rings, the town, the trees and the clouds;
// a sky shader paints the gradient and the sun behind them. The HUD is a separate
// 2D canvas (hud.js), so this file never draws text.
window.SKY = window.SKY || {};
SKY.SCREEN_TITLE = 0;
SKY.SCREEN_PLAY = 1;
SKY.SCREEN_PAUSED = 2;
SKY.SCREEN_OVER = 3;
SKY.SCREEN_COMPLETE = 4;

SKY.createRenderer = function (canvas) {
  var gl = canvas.getContext('webgl', { antialias: true, alpha: false });
  if (!gl) throw new Error('WebGL is not available in this browser');
  // Uint32 element indices need this extension in WebGL1; ask for it up front
  // (all our meshes also stay under 65,536 vertices, so Uint16 indices work too).
  gl.getExtension('OES_element_index_uint');
  var cfg = SKY.config;
  var PAL = cfg.PALETTE;

  function hex(rgb) {
    return [parseInt(rgb.slice(1, 3), 16) / 255, parseInt(rgb.slice(3, 5), 16) / 255, parseInt(rgb.slice(5, 7), 16) / 255];
  }

  // --- tiny mat4 helpers (column-major, as WebGL expects) --------------------
  function mat4Identity() {
    return new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
  }
  function mat4Multiply(a, b) {
    var o = new Float32Array(16);
    for (var c = 0; c < 4; c += 1) for (var r = 0; r < 4; r += 1) {
      o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
    }
    return o;
  }
  function mat4Perspective(fovY, aspect, near, far) {
    var f = 1 / Math.tan(fovY / 2), nf = 1 / (near - far);
    return new Float32Array([f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) * nf, -1, 0, 0, 2 * far * near * nf, 0]);
  }
  function mat4LookAt(eye, center, up) {
    var zx = eye[0] - center[0], zy = eye[1] - center[1], zz = eye[2] - center[2];
    var zl = Math.sqrt(zx * zx + zy * zy + zz * zz) || 1;
    zx /= zl; zy /= zl; zz /= zl;
    var xx = up[1] * zz - up[2] * zy, xy = up[2] * zx - up[0] * zz, xz = up[0] * zy - up[1] * zx;
    var xl = Math.sqrt(xx * xx + xy * xy + xz * xz) || 1;
    xx /= xl; xy /= xl; xz /= xl;
    var yx = zy * xz - zz * xy, yy = zz * xx - zx * xz, yz = zx * xy - zy * xx;
    return new Float32Array([
      xx, yx, zx, 0, xy, yy, zy, 0, xz, yz, zz, 0,
      -(xx * eye[0] + xy * eye[1] + xz * eye[2]),
      -(yx * eye[0] + yy * eye[1] + yz * eye[2]),
      -(zx * eye[0] + zy * eye[1] + zz * eye[2]), 1]);
  }
  function mat4Translate(x, y, z) {
    var m = mat4Identity(); m[12] = x; m[13] = y; m[14] = z; return m;
  }
  function mat4Scale(x, y, z) {
    var m = mat4Identity(); m[0] = x; m[5] = y; m[10] = z; return m;
  }
  function mat4RotX(a) {
    var c = Math.cos(a), s = Math.sin(a);
    return new Float32Array([1, 0, 0, 0, 0, c, s, 0, 0, -s, c, 0, 0, 0, 0, 1]);
  }
  function mat4RotY(a) {
    var c = Math.cos(a), s = Math.sin(a);
    return new Float32Array([c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, 0, 0, 0, 1]);
  }
  function mat4RotZ(a) {
    var c = Math.cos(a), s = Math.sin(a);
    return new Float32Array([c, s, 0, 0, -s, c, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
  }

  // --- shaders -----------------------------------------------------------------
  function compile(type, src) {
    var s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error('shader: ' + gl.getShaderInfoLog(s));
    return s;
  }
  function program(vs, fs) {
    var p = gl.createProgram();
    gl.attachShader(p, compile(gl.VERTEX_SHADER, vs));
    gl.attachShader(p, compile(gl.FRAGMENT_SHADER, fs));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error('link: ' + gl.getProgramInfoLog(p));
    return p;
  }

  var LIT_VS = [
    'attribute vec3 aPos; attribute vec3 aNormal; attribute vec3 aColor;',
    'uniform mat4 uMVP; uniform mat3 uNormal;',
    'varying vec3 vColor; varying vec3 vNormal; varying float vDist;',
    'void main() {',
    '  vec4 wp = uMVP * vec4(aPos, 1.0);',
    '  gl_Position = wp;',
    '  vColor = aColor;',
    '  vNormal = uNormal * aNormal;',
    '  vDist = -wp.z;',
    '}',
  ].join('\n');
  var LIT_FS = [
    'precision mediump float;',
    'varying vec3 vColor; varying vec3 vNormal; varying float vDist;',
    'uniform vec3 uLight; uniform vec3 uFogColor; uniform float uFogDensity; uniform vec3 uTint; uniform float uAlpha; uniform float uMinLight;',
    'void main() {',
    '  vec3 n = normalize(vNormal);',
    '  float diff = max(dot(n, normalize(uLight)), 0.0);',
    '  vec3 col = vColor * uTint * (uMinLight + (1.0 - uMinLight) * diff);',
    '  float fog = 1.0 - exp(-uFogDensity * uFogDensity * vDist * vDist);',
    '  col = mix(col, uFogColor, clamp(fog, 0.0, 1.0));',
    '  gl_FragColor = vec4(col, uAlpha);',
    '}',
  ].join('\n');
  var lit = program(LIT_VS, LIT_FS);
  var L = {
    aPos: gl.getAttribLocation(lit, 'aPos'),
    aNormal: gl.getAttribLocation(lit, 'aNormal'),
    aColor: gl.getAttribLocation(lit, 'aColor'),
    uMVP: gl.getUniformLocation(lit, 'uMVP'),
    uNormal: gl.getUniformLocation(lit, 'uNormal'),
    uLight: gl.getUniformLocation(lit, 'uLight'),
    uFogColor: gl.getUniformLocation(lit, 'uFogColor'),
    uFogDensity: gl.getUniformLocation(lit, 'uFogDensity'),
    uTint: gl.getUniformLocation(lit, 'uTint'),
    uAlpha: gl.getUniformLocation(lit, 'uAlpha'),
    uMinLight: gl.getUniformLocation(lit, 'uMinLight'),
  };

  var SKY_VS = [
    'attribute vec3 aPos; uniform mat4 uVP; varying vec3 vDir;',
    'void main() { vDir = aPos; vec4 p = uVP * vec4(aPos, 1.0); gl_Position = p.xyww; }',
  ].join('\n');
  var SKY_FS = [
    'precision mediump float;',
    'varying vec3 vDir; uniform vec3 uSun; uniform vec3 uTop; uniform vec3 uMid; uniform vec3 uLow; uniform vec3 uSunCol;',
    'void main() {',
    '  vec3 d = normalize(vDir);',
    '  vec3 col = d.y > 0.12 ? mix(uMid, uTop, smoothstep(0.12, 0.75, d.y)) : mix(uLow, uMid, smoothstep(-0.08, 0.12, d.y));',
    '  float s = max(dot(d, normalize(uSun)), 0.0);',
    '  col += uSunCol * (pow(s, 350.0) * 1.2 + pow(s, 18.0) * 0.35);',
    '  gl_FragColor = vec4(col, 1.0);',
    '}',
  ].join('\n');
  var sky = program(SKY_VS, SKY_FS);
  var S = {
    aPos: gl.getAttribLocation(sky, 'aPos'),
    uVP: gl.getUniformLocation(sky, 'uVP'),
    uSun: gl.getUniformLocation(sky, 'uSun'),
    uTop: gl.getUniformLocation(sky, 'uTop'),
    uMid: gl.getUniformLocation(sky, 'uMid'),
    uLow: gl.getUniformLocation(sky, 'uLow'),
    uSunCol: gl.getUniformLocation(sky, 'uSunCol'),
  };

  // --- mesh helpers ---------------------------------------------------------------
  function makeMesh(positions, normals, colors, indices) {
    var mesh = { count: indices.length };
    mesh.pos = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, mesh.pos);
    gl.bufferData(gl.ARRAY_BUFFER, positions, gl.STATIC_DRAW);
    mesh.nor = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, mesh.nor);
    gl.bufferData(gl.ARRAY_BUFFER, normals, gl.STATIC_DRAW);
    mesh.col = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, mesh.col);
    gl.bufferData(gl.ARRAY_BUFFER, colors, gl.STATIC_DRAW);
    mesh.idx = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, mesh.idx);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW);
    return mesh;
  }

  /** A builder that accumulates boxes/cones/cylinders/tori into one mesh. */
  function Builder() {
    var pos = [], nor = [], col = [], idx = [];
    function vert(x, y, z, nx, ny, nz, c) {
      pos.push(x, y, z); nor.push(nx, ny, nz); col.push(c[0], c[1], c[2]);
      return pos.length / 3 - 1;
    }
    function quad(a, b, c, d) { idx.push(a, b, c, a, c, d); }
    function face(corners, n, color) {
      var base = pos.length / 3;
      for (var i = 0; i < 4; i += 1) vert(corners[i][0], corners[i][1], corners[i][2], n[0], n[1], n[2], color);
      quad(base, base + 1, base + 2, base + 3);
    }
    return {
      box: function (cx, cy, cz, sx, sy, sz, color) {
        var x = sx / 2, y = sy / 2, z = sz / 2;
        face([[cx - x, cy - y, cz + z], [cx + x, cy - y, cz + z], [cx + x, cy + y, cz + z], [cx - x, cy + y, cz + z]], [0, 0, 1], color);
        face([[cx + x, cy - y, cz - z], [cx - x, cy - y, cz - z], [cx - x, cy + y, cz - z], [cx + x, cy + y, cz - z]], [0, 0, -1], color);
        face([[cx - x, cy + y, cz - z], [cx - x, cy + y, cz + z], [cx + x, cy + y, cz + z], [cx + x, cy + y, cz - z]], [0, 1, 0], color);
        face([[cx - x, cy - y, cz + z], [cx - x, cy - y, cz - z], [cx + x, cy - y, cz - z], [cx + x, cy - y, cz + z]], [0, -1, 0], color);
        face([[cx + x, cy - y, cz + z], [cx + x, cy - y, cz - z], [cx + x, cy + y, cz - z], [cx + x, cy + y, cz + z]], [1, 0, 0], color);
        face([[cx - x, cy - y, cz - z], [cx - x, cy - y, cz + z], [cx - x, cy + y, cz + z], [cx - x, cy + y, cz - z]], [-1, 0, 0], color);
      },
      cone: function (cx, cy, cz, r, h, color, segments, axis) {
        var seg = segments || 8;
        // Local cone space points +Y; axis 'x' turns it to point +X instead.
        function pt(x, y, z) {
          if (axis === 'x') return [cx + y, cy + x, cz + z];
          return [cx + x, cy + y, cz + z];
        }
        function nrm(nx, ny, nz) {
          if (axis === 'x') return [ny, nx, nz];
          return [nx, ny, nz];
        }
        var tipP = pt(0, h, 0), tipN = nrm(0, 1, 0);
        var tip = vert(tipP[0], tipP[1], tipP[2], tipN[0], tipN[1], tipN[2], color);
        var ring = [];
        for (var i = 0; i < seg; i += 1) {
          var a = (i / seg) * Math.PI * 2;
          var nx = Math.cos(a), nz = Math.sin(a);
          var pp = pt(nx * r, 0, nz * r), nn = nrm(nx * 0.7, 0.7, nz * 0.7);
          ring.push(vert(pp[0], pp[1], pp[2], nn[0], nn[1], nn[2], color));
        }
        for (var j = 0; j < seg; j += 1) idx.push(tip, ring[j], ring[(j + 1) % seg]);
      },
      cylinder: function (cx, cy, cz, r, h, color, segments) {
        var seg = segments || 8;
        var top = [], bot = [];
        for (var i = 0; i < seg; i += 1) {
          var a = (i / seg) * Math.PI * 2;
          var nx = Math.cos(a), nz = Math.sin(a);
          top.push(vert(cx + nx * r, cy + h, cz + nz * r, nx, 0, nz, color));
          bot.push(vert(cx + nx * r, cy, cz + nz * r, nx, 0, nz, color));
        }
        for (var j = 0; j < seg; j += 1) {
          var n2 = (j + 1) % seg;
          idx.push(bot[j], top[j], top[n2], bot[j], top[n2], bot[n2]);
        }
      },
      torus: function (cx, cy, cz, R, r, color, tubular, radial) {
        var tub = tubular || 28, rad = radial || 10;
        var grid = [];
        for (var i = 0; i <= tub; i += 1) {
          var u = (i / tub) * Math.PI * 2;
          var row = [];
          for (var j = 0; j <= rad; j += 1) {
            var v = (j / rad) * Math.PI * 2;
            var nx = Math.cos(v) * Math.cos(u), ny = Math.sin(v), nz = Math.cos(v) * Math.sin(u);
            row.push(vert(cx + (R + r * Math.cos(v)) * Math.cos(u), cy + r * Math.sin(v), cz + (R + r * Math.cos(v)) * Math.sin(u), nx, ny, nz, color));
          }
          grid.push(row);
        }
        for (var a = 0; a < tub; a += 1) for (var b = 0; b < rad; b += 1) {
          idx.push(grid[a][b], grid[a + 1][b], grid[a + 1][b + 1], grid[a][b], grid[a + 1][b + 1], grid[a][b + 1]);
        }
      },
      sphere: function (cx, cy, cz, r, color, lat, lon) {
        var la = lat || 8, lo = lon || 12;
        var grid = [];
        for (var i = 0; i <= la; i += 1) {
          var phi = (i / la) * Math.PI;
          var row = [];
          for (var j = 0; j <= lo; j += 1) {
            var th = (j / lo) * Math.PI * 2;
            var nx = Math.sin(phi) * Math.cos(th), ny = Math.cos(phi), nz = Math.sin(phi) * Math.sin(th);
            row.push(vert(cx + r * nx, cy + r * ny, cz + r * nz, nx, ny, nz, color));
          }
          grid.push(row);
        }
        for (var a = 0; a < la; a += 1) for (var b = 0; b < lo; b += 1) {
          idx.push(grid[a][b], grid[a + 1][b], grid[a + 1][b + 1], grid[a][b], grid[a + 1][b + 1], grid[a][b + 1]);
        }
      },
      quad: function (x0, y0, z0, x1, y1, z1, x2, y2, z2, x3, y3, z3, n, color) {
        face([[x0, y0, z0], [x1, y1, z1], [x2, y2, z2], [x3, y3, z3]], n, color);
      },
      build: function () {
        return makeMesh(new Float32Array(pos), new Float32Array(nor), new Float32Array(col), new Uint16Array(idx));
      },
    };
  }

  // --- static meshes (built once per page load) --------------------------------
  var sunDir = [-0.55, 0.42, -0.72];
  var sunLen = Math.sqrt(sunDir[0] * sunDir[0] + sunDir[1] * sunDir[1] + sunDir[2] * sunDir[2]);
  sunDir = [sunDir[0] / sunLen, sunDir[1] / sunLen, sunDir[2] / sunLen];
  var fogColor = hex('#cfe0ea');

  var meshes = {};
  var skyMesh = null;
  var aircraftMesh = null, propMesh = null, noseMesh = null;
  var ringMeshes = [];
  var clouds = [];
  var stateRef = null;

  function buildSkyMesh() {
    var b = Builder();
    b.sphere(0, 0, 0, 3200, [1, 1, 1], 10, 18);
    return b.build();
  }

  /** The nose, seen from the cockpit: a slim engine cowling and the red nose
   * cone, so the cockpit view still has the aircraft in the frame. It sits low
   * (top at y = 0.125, well under the canopy camera) so it reads as a nose at
   * the bottom of the frame, not a dashboard. */
  function buildNose() {
    var body = hex(PAL.planeBody), red = hex(PAL.planeRed);
    var b = Builder();
    b.box(1.3, -0.1, 0, 0.8, 0.45, 0.5, body);
    b.cone(1.7, -0.1, 0, 0.42, 1.1, red, 8, 'x');
    return b.build();
  }

  function buildAircraft() {
    var body = hex(PAL.planeBody), red = hex(PAL.planeRed), dark = hex(PAL.planeDark);
    var b = Builder();
    // Fuselage: long box, nose cone pointing +X, tail taper (a second smaller box).
    b.box(0, 0, 0, 3.4, 0.85, 0.85, body);
    b.cone(1.7, 0, 0, 0.42, 1.1, red, 8, 'x');
    b.box(-1.95, 0.08, 0, 0.9, 0.55, 0.5, body);
    // Canopy.
    b.box(0.55, 0.55, 0, 1.0, 0.45, 0.62, dark);
    // Main wings (span along Z), tailplane, fin.
    b.box(-0.1, -0.05, 0, 1.15, 0.12, 7.4, red);
    b.box(-2.15, 0.12, 0, 0.75, 0.1, 2.5, red);
    b.box(-2.2, 0.55, 0, 0.7, 0.95, 0.1, red);
    // Wingtip lights: tiny bright boxes.
    b.box(-0.1, -0.02, 3.72, 0.2, 0.1, 0.08, [0.2, 1, 0.3]);
    b.box(-0.1, -0.02, -3.72, 0.2, 0.1, 0.08, [1, 0.2, 0.2]);
    // Landing gear.
    b.box(0.7, -0.62, 0.55, 0.12, 0.5, 0.12, dark);
    b.box(0.7, -0.62, -0.55, 0.12, 0.5, 0.12, dark);
    b.box(0.7, -0.85, 0.55, 0.3, 0.22, 0.22, [0.1, 0.1, 0.1]);
    b.box(0.7, -0.85, -0.55, 0.3, 0.22, 0.22, [0.1, 0.1, 0.1]);
    return b.build();
  }

  function buildProp() {
    var b = Builder();
    b.box(0, 0, 0, 0.25, 3.1, 0.16, hex(PAL.planeDark));
    b.box(0, 0, 0, 0.25, 0.16, 3.1, hex(PAL.planeDark));
    return b.build();
  }

  function buildWorldMeshes(state) {
    var t = state.terrain;
    var tm = t.buildTerrainMesh();
    var terrainMesh = makeMesh(tm.positions, tm.normals, tm.colors, tm.indices);

    // Water: one flat quad over the lake.
    var wb = Builder();
    var wl = cfg.LAKE;
    wb.quad(wl.x - wl.radius, t.waterY, wl.z - wl.radius, wl.x + wl.radius, t.waterY, wl.z - wl.radius,
            wl.x + wl.radius, t.waterY, wl.z + wl.radius, wl.x - wl.radius, t.waterY, wl.z + wl.radius,
            [0, 1, 0], hex(PAL.water));
    var waterMesh = wb.build();

    // Runway: asphalt strip, centreline dashes, threshold bars, apron, hangars.
    var rb = Builder();
    var R = cfg.RUNWAY;
    var rw = hex(PAL.runway), rl = hex(PAL.runwayLine);
    rb.quad(R.x - R.length / 2, 0.35, R.z - R.width / 2, R.x + R.length / 2, 0.35, R.z - R.width / 2,
            R.x + R.length / 2, 0.35, R.z + R.width / 2, R.x - R.length / 2, 0.35, R.z + R.width / 2, [0, 1, 0], rw);
    for (var d = -R.length / 2 + 30; d < R.length / 2 - 10; d += 40) {
      rb.quad(d, 0.45, R.z - 1.1, d + 18, 0.45, R.z - 1.1, d + 18, 0.45, R.z + 1.1, d, 0.45, R.z + 1.1, [0, 1, 0], rl);
    }
    for (var th = -1; th <= 1; th += 2) {
      var tx = th * (R.length / 2 - 14);
      for (var bar = -2; bar <= 2; bar += 1) {
        rb.quad(tx - 5, 0.45, R.z + bar * 5 - 1.4, tx + 5, 0.45, R.z + bar * 5 - 1.4,
                tx + 5, 0.45, R.z + bar * 5 + 1.4, tx - 5, 0.45, R.z + bar * 5 + 1.4, [0, 1, 0], rl);
      }
    }
    // Apron + two hangars south of the strip.
    rb.quad(R.x - 90, 0.4, R.z + R.width / 2, R.x + 90, 0.4, R.z + R.width / 2,
            R.x + 90, 0.4, R.z + R.width / 2 + 70, R.x - 90, 0.4, R.z + R.width / 2 + 70, [0, 1, 0], hex('#4a4d52'));
    rb.box(-60, 6, R.z + 62, 34, 12, 26, hex('#7d8894'));
    rb.box(10, 5, R.z + 62, 30, 10, 24, hex('#8a6f5c'));
    var runwayMesh = rb.build();

    // Trees: one merged mesh, trunks + two-tone cones.
    var tb = Builder();
    var trunk = hex(PAL.treeTrunk), leaf = hex(PAL.treeLeaf), leaf2 = hex(PAL.treeLeaf2);
    state.trees.forEach(function (tr) {
      var s = tr.s;
      tb.cylinder(tr.x, tr.y, tr.z, 0.5 * s, 3.2 * s, trunk, 6);
      tb.cone(tr.x, tr.y + 2.6 * s, tr.z, 2.6 * s, 5.5 * s, tr.tint > 0.5 ? leaf : leaf2, 7);
      tb.cone(tr.x, tr.y + 5.2 * s, tr.z, 1.8 * s, 3.6 * s, tr.tint > 0.5 ? leaf2 : leaf, 7);
    });
    var treeMesh = tb.build();

    // Town: one merged mesh of boxes with roofs.
    var ub = Builder();
    var wall = hex(PAL.townWall), roof = hex(PAL.townRoof);
    state.town.forEach(function (bd) {
      ub.box(bd.x, bd.y + bd.h / 2, bd.z, bd.w, bd.h, bd.d, wall);
      if (bd.tower) ub.cone(bd.x, bd.y + bd.h, bd.z, bd.w * 0.75, 10, roof, 4);
      else ub.box(bd.x, bd.y + bd.h + 1.6, bd.z, bd.w + 1.5, 3.2, bd.d + 1.5, roof);
    });
    var townMesh = ub.build();

    // Clouds: merged flattened spheres, drifted by the world clock.
    var cb = Builder();
    var cloudCol = hex(PAL.cloud);
    state.clouds.forEach(function (cl) {
      cb.sphere(cl.x, cl.y, cl.z, cl.s, cloudCol, 8, 14);
    });
    var cloudMesh = cb.build();

    // Rings: one torus mesh per ring slot (colours change with state, drawn with tint).
    ringMeshes = state.rings.map(function () {
      var gb = Builder();
      gb.torus(0, 0, 0, cfg.RING_RADIUS, 1.1, [1, 1, 1], 28, 10);
      return gb.build();
    });

    // Blob shadow under the plane.
    var sb = Builder();
    sb.quad(-3, 0, -2.2, 3, 0, -2.2, 3, 0, 2.2, -3, 0, 2.2, [0, 1, 0], [0.12, 0.12, 0.1]);
    var shadowMesh = sb.build();

    meshes = { terrain: terrainMesh, water: waterMesh, runway: runwayMesh, trees: treeMesh, town: townMesh, clouds: cloudMesh, shadow: shadowMesh };
  }

  function bindMesh(mesh) {
    gl.bindBuffer(gl.ARRAY_BUFFER, mesh.pos);
    gl.vertexAttribPointer(L.aPos, 3, gl.FLOAT, false, 0, 0);
    gl.enableVertexAttribArray(L.aPos);
    gl.bindBuffer(gl.ARRAY_BUFFER, mesh.nor);
    gl.vertexAttribPointer(L.aNormal, 3, gl.FLOAT, false, 0, 0);
    gl.enableVertexAttribArray(L.aNormal);
    gl.bindBuffer(gl.ARRAY_BUFFER, mesh.col);
    gl.vertexAttribPointer(L.aColor, 3, gl.FLOAT, false, 0, 0);
    gl.enableVertexAttribArray(L.aColor);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, mesh.idx);
  }

  /** Draw one mesh. `minLight` is the ambient floor (0.5 normally; clouds are 0.85, so their shaded side stays bright white). */
  function drawMesh(mesh, vp, model, tint, alpha, minLight) {
    var mvp = mat4Multiply(vp, model);
    var nrm = new Float32Array([
      model[0], model[1], model[2], model[4], model[5], model[6], model[8], model[9], model[10],
    ]);
    gl.useProgram(lit);
    gl.uniformMatrix4fv(L.uMVP, false, mvp);
    gl.uniformMatrix3fv(L.uNormal, false, nrm);
    gl.uniform3fv(L.uLight, sunDir);
    gl.uniform3fv(L.uFogColor, fogColor);
    gl.uniform1f(L.uFogDensity, 0.00032);
    gl.uniform3fv(L.uTint, tint);
    gl.uniform1f(L.uAlpha, alpha === undefined ? 1 : alpha);
    gl.uniform1f(L.uMinLight, minLight === undefined ? 0.5 : minLight);
    bindMesh(mesh);
    gl.drawElements(gl.TRIANGLES, mesh.count, gl.UNSIGNED_SHORT, 0);
  }

  function drawSky(vp) {
    gl.useProgram(sky);
    gl.uniformMatrix4fv(S.uVP, false, vp);
    gl.uniform3fv(S.uSun, sunDir);
    gl.uniform3fv(S.uTop, hex(PAL.skyTop));
    gl.uniform3fv(S.uMid, hex(PAL.skyMid));
    gl.uniform3fv(S.uLow, hex(PAL.skyLow));
    gl.uniform3fv(S.uSunCol, hex(PAL.sun));
    gl.bindBuffer(gl.ARRAY_BUFFER, skyMesh.pos);
    gl.vertexAttribPointer(S.aPos, 3, gl.FLOAT, false, 0, 0);
    gl.enableVertexAttribArray(S.aPos);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, skyMesh.idx);
    gl.disable(gl.DEPTH_TEST);
    gl.depthMask(false);
    gl.drawElements(gl.TRIANGLES, skyMesh.count, gl.UNSIGNED_SHORT, 0);
    gl.depthMask(true);
    gl.enable(gl.DEPTH_TEST);
  }

  // --- camera ----------------------------------------------------------------------
  var camPos = [0, 0, 0], camTarget = [0, 0, 0];
  function updateCamera(state) {
    var p = state.plane;
    // A staged screenshot camera (title / touchdown) overrides the chase cam.
    if (state.shotCamera) {
      camPos = state.shotCamera.pos.slice();
      camTarget = state.shotCamera.target.slice();
      return;
    }
    var fx = Math.cos(p.yaw), fz = -Math.sin(p.yaw);
    var f3 = [Math.cos(p.yaw) * Math.cos(p.pitch), Math.sin(p.pitch), -Math.sin(p.yaw) * Math.cos(p.pitch)];
    if (state.cameraMode === 1) {
      // Cockpit: at the canopy, looking along the nose and a touch down, so the
      // nose and the wingtips stay in the bottom of the frame.
      camPos = [p.x + f3[0] * 1.1, p.y + 0.6, p.z + f3[2] * 1.1];
      camTarget = [camPos[0] + f3[0] * 10, camPos[1] + (f3[1] - 0.12) * 10, camPos[2] + f3[2] * 10];
      return;
    }
    // Chase: behind and above, smoothed so the view never snaps — except when the
    // camera is far from where it belongs (first frame, after a reset), when it
    // jumps straight there instead of gliding across the valley.
    var want = [p.x - fx * 13, p.y + 4.2, p.z - fz * 13];
    var dx = want[0] - camPos[0], dy = want[1] - camPos[1], dz = want[2] - camPos[2];
    var k = (dx * dx + dy * dy + dz * dz > 60 * 60) ? 1 : 0.12;
    camPos = [camPos[0] + dx * k, camPos[1] + dy * k, camPos[2] + dz * k];
    camTarget = [p.x + fx * 9, p.y + 1.2, p.z + fz * 9];
  }

  function resize() {
    var w = canvas.clientWidth || canvas.width, h = canvas.clientHeight || canvas.height;
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    gl.viewport(0, 0, canvas.width, canvas.height);
  }

  function draw(state, screen) {
    if (!stateRef) {
      stateRef = state;
      skyMesh = buildSkyMesh();
      aircraftMesh = buildAircraft();
      propMesh = buildProp();
      noseMesh = buildNose();
      buildWorldMeshes(state);
    }
    resize();
    var p = state.plane;
    updateCamera(state);

    var aspect = canvas.width / canvas.height;
    var proj = mat4Perspective(1.15, aspect, 0.5, 8000);
    var view = mat4LookAt(camPos, camTarget, [0, 1, 0]);
    var vp = mat4Multiply(proj, view);
    var identity = mat4Identity();

    gl.clearColor(0.62, 0.78, 0.9, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);

    drawSky(vp);

    var white = [1, 1, 1];
    drawMesh(meshes.terrain, vp, identity, white, 1);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    drawMesh(meshes.water, vp, identity, white, 0.82);
    gl.disable(gl.BLEND);
    drawMesh(meshes.runway, vp, identity, white, 1);
    drawMesh(meshes.trees, vp, identity, white, 1);
    drawMesh(meshes.town, vp, identity, white, 1);

    // Clouds drift slowly with the world clock.
    drawMesh(meshes.clouds, vp, identity, white, 0.92, 0.85);

    // Rings: the next one glows orange, passed ones green, later ones dim red.
    // The torus is built lying in the XZ plane (hole axis +Y); stand it up with
    // RotX(90 deg) so its hole faces along the direction of travel.
    for (var i = 0; i < state.rings.length; i += 1) {
      var ring = state.rings[i];
      var tint = ring.passed ? [0.3, 1, 0.45] : (i === state.ringIndex ? [1, 0.62, 0.18] : [1, 0.35, 0.25]);
      var pulse = i === state.ringIndex ? 1 + 0.06 * Math.sin(state.elapsed * 4) : 1;
      // Face the ring along its fixed approach direction (stored when the mission loaded).
      var nrm = state.ringNormals[i];
      var faceYaw = Math.atan2(nrm.x, nrm.z);
      var model = mat4Multiply(mat4Translate(ring.x, ring.y, ring.z),
        mat4Multiply(mat4RotY(faceYaw), mat4Multiply(mat4RotX(Math.PI / 2), mat4Scale(pulse, pulse, pulse))));
      drawMesh(ringMeshes[i], vp, model, tint, 1);
    }

    // Blob shadow on the ground under the plane.
    if (!p.onGround) {
      var gy = state.terrain.heightAt(p.x, p.z);
      if (p.y - gy < 120) {
        var sh = mat4Multiply(mat4Translate(p.x, gy + 0.6, p.z), mat4Scale(1, 1, 1));
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
        drawMesh(meshes.shadow, vp, sh, white, 0.35);
        gl.disable(gl.BLEND);
      }
    }

    // The aircraft (hidden in cockpit view, where only the nose and the
    // propeller show — the camera sits at the canopy, just above them).
    if (state.cameraMode !== 1) {
      var model = mat4Multiply(mat4Translate(p.x, p.y, p.z),
        mat4Multiply(mat4RotY(p.yaw), mat4Multiply(mat4RotZ(p.pitch), mat4RotX(p.roll))));
      drawMesh(aircraftMesh, vp, model, white, 1);
      // Propeller: a cross in the YZ plane at the nose tip, spinning about +X.
      var propModel = mat4Multiply(model, mat4Multiply(mat4Translate(2.9, 0, 0), mat4RotX(p.prop)));
      drawMesh(propMesh, vp, propModel, white, 0.85);
    } else {
      // Cockpit: only the nose shows (the propeller sits 1.8 m from the camera
      // and would fill the frame as dark bars, so it is left out here).
      var cmodel = mat4Multiply(mat4Translate(p.x, p.y, p.z),
        mat4Multiply(mat4RotY(p.yaw), mat4Multiply(mat4RotZ(p.pitch), mat4RotX(p.roll))));
      drawMesh(noseMesh, vp, cmodel, white, 1);
    }
  }

  return {
    draw: draw,
    // Debug handle (not part of the game): where the camera actually is.
    getCamera: function () { return { pos: camPos.slice(), target: camTarget.slice() }; },
  };
};
