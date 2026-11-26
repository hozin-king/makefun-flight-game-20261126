// The HUD: a 2D canvas over the 3D view. Airspeed, altitude, heading tape, vertical
// speed, throttle and fuel, a small artificial horizon, a minimap, the mission banner
// and the title / pause / crash / complete screens. No WebGL here, only canvas 2D.
window.SKY = window.SKY || {};
SKY.createHud = function (canvas) {
  var ctx = canvas.getContext('2d');
  var cfg = SKY.config;
  var PAL = cfg.PALETTE;

  function resize(w, h) { canvas.width = w; canvas.height = h; }

  function text(str, x, y, size, color, align, bold) {
    ctx.font = (bold ? '700 ' : '') + size + 'px ' + cfg.FONT;
    ctx.fillStyle = color;
    ctx.textAlign = align || 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.fillText(str, x, y);
  }

  function panel(x, y, w, h, alpha) {
    ctx.fillStyle = 'rgba(10, 16, 20, ' + (alpha === undefined ? 0.45 : alpha) + ')';
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, 8);
    ctx.fill();
  }

  function bar(x, y, w, h, frac, color, bg) {
    ctx.fillStyle = bg || 'rgba(255,255,255,0.18)';
    ctx.beginPath(); ctx.roundRect(x, y, w, h, 4); ctx.fill();
    ctx.fillStyle = color;
    ctx.beginPath(); ctx.roundRect(x, y, Math.max(0, Math.min(1, frac)) * w, h, 4); ctx.fill();
  }

  function drawHorizon(cx, cy, r, pitch, roll) {
    ctx.save();
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.clip();
    ctx.translate(cx, cy);
    ctx.rotate(-roll);
    var off = pitch * r * 1.6;
    ctx.fillStyle = '#3f7fb8';
    ctx.fillRect(-r, -r + off, r * 2, r);
    ctx.fillStyle = '#7a5a34';
    ctx.fillRect(-r, off, r * 2, r);
    ctx.strokeStyle = '#f4f7f5'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(-r, off); ctx.lineTo(r, off); ctx.stroke();
    ctx.restore();
    ctx.strokeStyle = 'rgba(244,247,245,0.9)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.stroke();
    // Fixed wings marker.
    ctx.fillStyle = '#ffd23e';
    ctx.beginPath(); ctx.moveTo(cx - 4, cy); ctx.lineTo(cx + 4, cy); ctx.lineTo(cx, cy + 5); ctx.closePath(); ctx.fill();
  }

  function drawCompass(cx, y, w, headingDeg) {
    var step = 15;
    ctx.save();
    ctx.beginPath(); ctx.rect(cx - w / 2, y - 16, w, 32); ctx.clip();
    for (var d = -90; d <= 90; d += 5) {
      var hd = ((Math.round(headingDeg / 5) * 5 + d) % 360 + 360) % 360;
      var x = cx + (d / 15) * 34;
      var major = hd % 45 === 0;
      ctx.strokeStyle = major ? PAL.hudText : 'rgba(244,247,245,0.5)';
      ctx.lineWidth = major ? 2 : 1;
      ctx.beginPath(); ctx.moveTo(x, y + 8); ctx.lineTo(x, y + (major ? -4 : 2)); ctx.stroke();
      if (major) {
        var label = hd === 0 ? 'N' : hd === 90 ? 'E' : hd === 180 ? 'S' : hd === 270 ? 'W' : String(hd);
        text(label, x, y - 8, 11, PAL.hudText, 'center', true);
      }
    }
    ctx.restore();
    ctx.fillStyle = '#ffd23e';
    ctx.beginPath(); ctx.moveTo(cx - 6, y + 12); ctx.lineTo(cx + 6, y + 12); ctx.lineTo(cx, y + 18); ctx.closePath(); ctx.fill();
    text(String(Math.round(headingDeg)).padStart(3, '0') + '°', cx, y + 34, 13, PAL.hudText, 'center', true);
  }

  function drawMinimap(state, x, y, size) {
    var s = state, p = s.plane;
    var half = cfg.WORLD.half;
    function mx(wx) { return x + ((wx + half) / (half * 2)) * size; }
    function mz(wz) { return y + ((wz + half) / (half * 2)) * size; }
    panel(x - 6, y - 6, size + 12, size + 12, 0.4);
    // Lake.
    ctx.fillStyle = 'rgba(63,143,191,0.9)';
    ctx.beginPath(); ctx.arc(mx(cfg.LAKE.x), mz(cfg.LAKE.z), (cfg.LAKE.radius / (half * 2)) * size, 0, Math.PI * 2); ctx.fill();
    // Runway.
    ctx.strokeStyle = '#f2f2e8'; ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(mx(-cfg.RUNWAY.length / 2), mz(0)); ctx.lineTo(mx(cfg.RUNWAY.length / 2), mz(0));
    ctx.stroke();
    // Rings.
    s.rings.forEach(function (r, i) {
      ctx.fillStyle = r.passed ? PAL.hudGood : (i === s.ringIndex ? PAL.hudWarn : 'rgba(255,90,60,0.8)');
      ctx.beginPath(); ctx.arc(mx(r.x), mz(r.z), i === s.ringIndex ? 5 : 3.5, 0, Math.PI * 2); ctx.fill();
    });
    // Plane triangle, pointing along its heading.
    var a = -p.yaw;
    ctx.fillStyle = '#ffd23e';
    ctx.beginPath();
    ctx.moveTo(mx(p.x) + Math.cos(a) * 8, mz(p.z) + Math.sin(a) * 8);
    ctx.lineTo(mx(p.x) + Math.cos(a + 2.5) * 6, mz(p.z) + Math.sin(a + 2.5) * 6);
    ctx.lineTo(mx(p.x) + Math.cos(a - 2.5) * 6, mz(p.z) + Math.sin(a - 2.5) * 6);
    ctx.closePath(); ctx.fill();
  }

  function drawFlight(state, screen) {
    var W = canvas.width, H = canvas.height;
    var p = state.plane;
    var knots = Math.round(p.speed * 1.944);
    var feet = Math.round(p.y * 3.281);
    var headingDeg = ((-(p.yaw * 180 / Math.PI) % 360) + 360) % 360;
    var m = cfg.MISSIONS[state.missionIndex];

    // Top-left: speed, altitude, vertical speed.
    panel(16, 16, 168, 104);
    text(knots + ' KT', 30, 48, 26, PAL.hudText, 'left', true);
    text('AIRSPEED', 30, 68, 11, PAL.hudDim, 'left', true);
    text(feet + ' FT', 30, 96, 26, PAL.hudText, 'left', true);
    text('ALTITUDE', 30, 112, 11, PAL.hudDim, 'left', true);

    // Top-centre: compass tape.
    panel(W / 2 - 130, 16, 260, 56, 0.45);
    drawCompass(W / 2, 30, 240, headingDeg);

    // Top-right: throttle, fuel, score, time, mission.
    panel(W - 216, 16, 200, 132);
    text('THR', W - 202, 40, 11, PAL.hudDim, 'left', true);
    bar(W - 202, 46, 172, 10, p.throttle, '#ffd23e');
    text('FUEL', W - 202, 76, 11, state.fuel < 25 ? PAL.hudBad : PAL.hudDim, 'left', true);
    bar(W - 202, 82, 172, 10, state.fuel / 100, state.fuel < 25 ? PAL.hudBad : PAL.hudGood);
    text('SCORE ' + state.score, W - 202, 116, 15, PAL.hudText, 'left', true);
    var t = Math.floor(state.elapsed);
    text('TIME ' + Math.floor(t / 60) + ':' + String(t % 60).padStart(2, '0') + '   LIVES ' + state.lives, W - 202, 138, 13, PAL.hudText, 'left', true);

    // Mission line under the compass, on a dark strip so it reads against the sky.
    panel(W / 2 - 260, 84, 520, 44, 0.4);
    text(m.name + '  —  ' + m.brief, W / 2, 102, 14, PAL.hudText, 'center', true);
    if (m.id !== 'land') {
      text('RINGS ' + state.ringsDone + ' / ' + state.rings.length, W / 2, 122, 13, PAL.hudWarn, 'center', true);
    }

    // Artificial horizon, bottom centre.
    drawHorizon(W / 2, H - 78, 44, p.pitch, p.roll);

    // Next-ring pointer: an arrow at the screen edge toward the next ring + distance.
    var target = null;
    if (m.id !== 'land' && state.ringIndex < state.rings.length) target = state.rings[state.ringIndex];
    else if (m.id === 'land') target = { x: 0, y: 2, z: 0 };
    if (target && screen === SKY.SCREEN_PLAY) {
      var dx = target.x - p.x, dy = target.y - p.y, dz = target.z - p.z;
      var dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
      // Bearing relative to the nose, in screen space.
      var bearing = Math.atan2(-dz, dx) - (-p.yaw);
      var sx = W / 2 + Math.sin(bearing) * 150;
      var sy = H / 2 - 40 + (-Math.sin(Math.atan2(dy, Math.sqrt(dx * dx + dz * dz))) * 90);
      sx = Math.max(60, Math.min(W - 60, sx));
      sy = Math.max(120, Math.min(H - 180, sy));
      ctx.save();
      ctx.translate(sx, sy);
      ctx.rotate(bearing);
      ctx.fillStyle = '#ff9d2e';
      ctx.beginPath(); ctx.moveTo(16, 0); ctx.lineTo(-8, -9); ctx.lineTo(-8, 9); ctx.closePath(); ctx.fill();
      ctx.restore();
      text(Math.round(dist) + ' m', sx, sy + 26, 13, '#ff9d2e', 'center', true);
    }

    // Minimap, bottom left.
    drawMinimap(state, 22, H - 172, 150);

    // Stall / fuel warnings.
    if (state.stalled) text('STALL — NOSE DOWN, ADD POWER', W / 2, H - 150, 18, PAL.hudBad, 'center', true);
    else if (state.fuel < 25 && state.fuel > 0) text('LOW FUEL — LAND ON THE RUNWAY TO REFUEL', W / 2, H - 150, 16, PAL.hudBad, 'center', true);
    else if (state.fuel <= 0) text('OUT OF FUEL — GLIDING', W / 2, H - 150, 18, PAL.hudBad, 'center', true);

    // Transient centre message.
    if (state.message && state.messageTime > 0) {
      ctx.globalAlpha = Math.min(1, state.messageTime);
      text(state.message, W / 2, H * 0.3, 24, '#ffd23e', 'center', true);
      ctx.globalAlpha = 1;
    }
  }

  function drawTitle(state, best) {
    var W = canvas.width, H = canvas.height;
    ctx.fillStyle = 'rgba(8, 14, 20, 0.45)';
    ctx.fillRect(0, 0, W, H);
    text('SKYLARK VALLEY', W / 2, H * 0.32, 54, PAL.hudText, 'center', true);
    text('a little bush-plane game in a big valley', W / 2, H * 0.32 + 34, 18, PAL.hudDim, 'center');
    text('Fly the rings. Tour the lake. Bring her home.', W / 2, H * 0.32 + 66, 16, '#ffd23e', 'center');
    var lines = [
      '↑ / ↓  pitch      ← / →  bank & turn',
      'W / S  throttle    hold mouse + move  steer',
      'C  chase / cockpit camera      P  pause      R  restart      M  sound',
    ];
    lines.forEach(function (ln, i) { text(ln, W / 2, H * 0.52 + i * 26, 15, PAL.hudText, 'center'); });
    text('PRESS SPACE OR CLICK TO FLY', W / 2, H * 0.68, 20, '#ffd23e', 'center', true);
    if (best > 0) text('BEST SCORE ' + best, W / 2, H * 0.68 + 30, 14, PAL.hudDim, 'center', true);
  }

  function drawOverlay(title, lines, accent) {
    var W = canvas.width, H = canvas.height;
    ctx.fillStyle = 'rgba(8, 14, 20, 0.55)';
    ctx.fillRect(0, 0, W, H);
    text(title, W / 2, H * 0.4, 44, accent || PAL.hudText, 'center', true);
    lines.forEach(function (ln, i) { text(ln, W / 2, H * 0.4 + 40 + i * 26, 16, PAL.hudText, 'center'); });
    text('PRESS SPACE TO CONTINUE', W / 2, H * 0.4 + 40 + lines.length * 26 + 24, 16, '#ffd23e', 'center', true);
  }

  function draw(state, screen, best) {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (screen === SKY.SCREEN_TITLE) { drawFlight(state, screen); drawTitle(state, best); }
    else if (screen === SKY.SCREEN_PLAY) drawFlight(state, screen);
    else if (screen === SKY.SCREEN_PAUSED) {
      drawFlight(state, screen);
      drawOverlay('PAUSED', ['Take a breath. The valley will wait.'], PAL.hudText);
    } else if (screen === SKY.SCREEN_OVER) {
      drawFlight(state, screen);
      drawOverlay('OUT OF LIVES', ['Score ' + state.score + '   •   Best ' + Math.max(best, state.score)], PAL.hudBad);
    } else if (screen === SKY.SCREEN_COMPLETE) {
      drawFlight(state, screen);
      var t = Math.floor(state.elapsed);
      drawOverlay('ALL MISSIONS CLEAR', [
        'Score ' + state.score + '   •   Time ' + Math.floor(t / 60) + ':' + String(t % 60).padStart(2, '0'),
        'Best ' + Math.max(best, state.score),
      ], PAL.hudGood);
    }
  }

  return { draw: draw, resize: resize };
};
