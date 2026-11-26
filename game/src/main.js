// Boot and the one loop: input is read every frame, the world advances in fixed 1/60 s
// steps (several in a slow frame, none in a fast one), and the renderer paints what is
// there. The game moves between five screens: title, play, paused, out of lives and
// all missions clear.
//
// ?seed=N fixes the valley. ?shot=start|play|end|cockpit (with &seed=N) stages that
// scene instead of running the loop, paints it twice and sets window.__shotReady for
// a screenshot. Any loading or WebGL failure sets window.__shotError instead.
window.SKY = window.SKY || {};
(function () {
  var cfg = SKY.config;
  var STEP = cfg.STEP;

  /** The longest frame the loop catches up on; a longer stall (a hidden tab) is dropped, not replayed. */
  var MAX_FRAME = 0.25;

  var params = new URLSearchParams(window.location.search);
  var shot = params.get('shot');
  var seedParam = Number.parseInt(params.get('seed') || '', 10);
  var seed = Number.isInteger(seedParam) ? seedParam : Math.floor(Math.random() * 4294967296);

  var glCanvas = document.getElementById('gl');
  var hudCanvas = document.getElementById('hud');
  var status = document.getElementById('status');

  function fail(message) {
    window.__shotError = message;
    if (status) status.textContent = message;
  }

  var world, renderer, hud, audio, shots;
  try {
    world = SKY.createWorld(SKY.createRandom(seed));
    renderer = SKY.createRenderer(glCanvas);
    hud = SKY.createHud(hudCanvas);
    audio = SKY.createAudio();
    shots = SKY.createShots();
  } catch (e) {
    fail('Failed to start: ' + (e && e.message ? e.message : e));
    return;
  }

  function fitHud() {
    hud.resize(glCanvas.clientWidth || window.innerWidth, glCanvas.clientHeight || window.innerHeight);
  }
  window.addEventListener('resize', fitHud);
  fitHud();

  function readBest() {
    try { return Number.parseInt(window.localStorage.getItem(cfg.BEST_KEY) || '0', 10) || 0; } catch (e) { return 0; }
  }
  function saveBest(value) {
    try { window.localStorage.setItem(cfg.BEST_KEY, String(value)); } catch (e) { /* private windows */ }
  }

  // Debug handle (not part of the game): the live world and renderer for inspection.
  window.__sky = { world: world, renderer: renderer };

  function runShot(name) {
    var scene;
    try {
      scene = shots.stageShot(name, world);
    } catch (e) {
      fail('Failed to stage shot: ' + (e && e.message ? e.message : e));
      return;
    }
    // Paint on every frame (not just twice): a resize or a metrics change clears a
    // canvas, and the shot must not depend on paint timing. After two clean paints
    // the scene is ready for a screenshot.
    var painted = 0;
    function paint() {
      requestAnimationFrame(paint);
      try {
        renderer.draw(world.state, scene.screen);
        hud.draw(world.state, scene.screen, scene.best);
      } catch (e) {
        fail('Failed to draw: ' + (e && e.message ? e.message : e));
        return;
      }
      painted += 1;
      if (painted === 2) window.__shotReady = true;
    }
    requestAnimationFrame(paint);
  }

  function runGame() {
    var input = SKY.createInput(glCanvas);
    var screen = SKY.SCREEN_TITLE;
    var best = readBest();
    var accumulator = 0;
    var last = performance.now();

    function announce(message) { status.textContent = message; }

    function startGame() {
      world.reset();
      accumulator = 0;
      screen = SKY.SCREEN_PLAY;
      audio.unlock();
      announce('Flying. Mission 1: ring run.');
    }

    function endGame() {
      screen = SKY.SCREEN_OVER;
      if (world.state.score > best) { best = world.state.score; saveBest(best); }
      announce('Out of lives. Score ' + world.state.score + '. Best ' + best + '.');
    }

    function handleActions() {
      var actions = input.takeActions();
      if (actions & SKY.ACTION_MUTE) audio.setMuted(!audio.isMuted());
      if (actions & SKY.ACTION_CAMERA) {
        world.state.cameraMode = world.state.cameraMode === 0 ? 1 : 0;
      }
      if (actions & SKY.ACTION_RESTART && (screen === SKY.SCREEN_PLAY || screen === SKY.SCREEN_OVER || screen === SKY.SCREEN_COMPLETE)) {
        startGame();
        return;
      }
      if (actions & SKY.ACTION_CONFIRM && (screen === SKY.SCREEN_TITLE || screen === SKY.SCREEN_OVER || screen === SKY.SCREEN_COMPLETE)) {
        startGame();
      } else if (actions & SKY.ACTION_PAUSE && screen === SKY.SCREEN_PLAY) {
        screen = SKY.SCREEN_PAUSED;
        announce('Paused.');
      } else if (actions & (SKY.ACTION_PAUSE | SKY.ACTION_CONFIRM) && screen === SKY.SCREEN_PAUSED) {
        screen = SKY.SCREEN_PLAY;
        announce('Flying.');
      }
    }

    function step() {
      if (screen === SKY.SCREEN_TITLE) {
        world.step(STEP, { pitch: 0, roll: 0, throttle: 0 });
        return;
      }
      var held = input.held();
      var events = world.step(STEP, held);
      if (events & SKY.EVENT_RING) audio.ring();
      if (events & SKY.EVENT_MISSION) audio.mission();
      if (events & SKY.EVENT_LANDED) audio.land();
      if (events & SKY.EVENT_CRASH) {
        audio.crash();
        if (world.state.lives <= 0) endGame();
      }
      if (events & SKY.EVENT_COMPLETE) {
        screen = SKY.SCREEN_COMPLETE;
        audio.mission();
        if (world.state.score > best) { best = world.state.score; saveBest(best); }
        announce('All missions clear. Score ' + world.state.score + '.');
      }
      if (events & SKY.EVENT_STALL) announce('Stall! Nose down, add power.');
      if (events & SKY.EVENT_FUEL_LOW) audio.warn();
    }

    function frame(now) {
      requestAnimationFrame(frame);
      accumulator += Math.min((now - last) / 1000, MAX_FRAME);
      last = now;
      handleActions();
      if (screen === SKY.SCREEN_TITLE || screen === SKY.SCREEN_PLAY) {
        while (accumulator >= STEP && (screen === SKY.SCREEN_TITLE || screen === SKY.SCREEN_PLAY)) {
          step();
          accumulator -= STEP;
        }
      } else {
        accumulator = 0;
      }
      audio.update(world.state);
      try {
        renderer.draw(world.state, screen);
        hud.draw(world.state, screen, best);
      } catch (e) {
        fail('Failed to draw: ' + (e && e.message ? e.message : e));
      }
    }

    // Leaving the tab pauses a running game rather than letting it fly unseen.
    document.addEventListener('visibilitychange', function () {
      if (document.hidden && screen === SKY.SCREEN_PLAY) {
        screen = SKY.SCREEN_PAUSED;
        announce('Paused.');
      }
    });

    announce('Skylark Valley. Press Space or click to fly.');
    requestAnimationFrame(frame);
  }

  if (shot) runShot(shot);
  else runGame();
})();
