// Keyboard and pointer input. Held keys give pitch/roll/throttle; one-shot presses
// (start, pause, camera, restart, mute) are queued as bit flags and taken once by the
// loop, so a press between two frames is never lost and never counted twice.
// Mouse: hold the left button and move to steer (roll with X, pitch with Y).
window.SKY = window.SKY || {};
SKY.ACTION_CONFIRM = 1;
SKY.ACTION_PAUSE = 2;
SKY.ACTION_CAMERA = 4;
SKY.ACTION_RESTART = 8;
SKY.ACTION_MUTE = 16;

SKY.createInput = function (target) {
  var keys = {};
  var actions = 0;
  var mouse = { active: false, dx: 0, dy: 0 };

  function codeOf(e) { return e.code; }

  window.addEventListener('keydown', function (event) {
    var c = codeOf(event);
    if (c === 'Space' || c === 'Enter') {
      if (!event.repeat) actions |= SKY.ACTION_CONFIRM;
    } else if (c === 'KeyP' || c === 'Escape') {
      if (!event.repeat) actions |= SKY.ACTION_PAUSE;
    } else if (c === 'KeyC') {
      if (!event.repeat) actions |= SKY.ACTION_CAMERA;
    } else if (c === 'KeyR') {
      if (!event.repeat) actions |= SKY.ACTION_RESTART;
    } else if (c === 'KeyM') {
      if (!event.repeat) actions |= SKY.ACTION_MUTE;
    } else if (c === 'ArrowUp' || c === 'ArrowDown' || c === 'ArrowLeft' || c === 'ArrowRight' ||
               c === 'KeyW' || c === 'KeyA' || c === 'KeyS' || c === 'KeyD' ||
               c === 'ShiftLeft' || c === 'ShiftRight' || c === 'ControlLeft' || c === 'ControlRight') {
      keys[c] = true;
    } else return;
    event.preventDefault();
  });
  window.addEventListener('keyup', function (event) { keys[codeOf(event)] = false; });
  // A key released while the tab is hidden never sends keyup: let go of everything on blur.
  window.addEventListener('blur', function () {
    for (var k in keys) keys[k] = false;
    mouse.active = false; mouse.dx = 0; mouse.dy = 0;
  });

  target.addEventListener('pointerdown', function (event) {
    if (event.button === 0) { mouse.active = true; mouse.dx = 0; mouse.dy = 0; }
    actions |= SKY.ACTION_CONFIRM;
  });
  window.addEventListener('pointerup', function () { mouse.active = false; mouse.dx = 0; mouse.dy = 0; });
  window.addEventListener('pointermove', function (event) {
    if (!mouse.active) return;
    mouse.dx += event.movementX || 0;
    mouse.dy += event.movementY || 0;
  });

  function held() {
    var out = { pitch: 0, roll: 0, throttle: 0 };
    if (keys.ArrowUp) out.pitch += 1;
    if (keys.ArrowDown) out.pitch -= 1;
    if (keys.ArrowLeft || keys.KeyA) out.roll -= 1;
    if (keys.ArrowRight || keys.KeyD) out.roll += 1;
    if (keys.KeyW || keys.ShiftLeft || keys.ShiftRight) out.throttle += 1;
    if (keys.KeyS || keys.ControlLeft || keys.ControlRight) out.throttle -= 1;
    if (mouse.active) {
      out.roll += Math.max(-1, Math.min(1, mouse.dx / 120));
      out.pitch -= Math.max(-1, Math.min(1, mouse.dy / 120));
      mouse.dx *= 0.8; mouse.dy *= 0.8;
    }
    out.pitch = Math.max(-1, Math.min(1, out.pitch));
    out.roll = Math.max(-1, Math.min(1, out.roll));
    out.throttle = Math.max(-1, Math.min(1, out.throttle));
    return out;
  }

  return {
    held: held,
    /** The one-shot presses since the last call, as ACTION_* flags. */
    takeActions: function () { var t = actions; actions = 0; return t; },
  };
};
