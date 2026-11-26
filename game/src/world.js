// The game's rules and state, with no drawing and no browser in it: the plane's
// flight model, rings, missions, fuel, lives and score. step() advances one fixed
// step and returns what happened as bit flags, so the caller can react without the
// world knowing about screens or sound. Nothing here allocates after createWorld
// returns (rings and meshes are built once).
window.SKY = window.SKY || {};
SKY.EVENT_RING = 1;
SKY.EVENT_LANDED = 2;
SKY.EVENT_CRASH = 4;
SKY.EVENT_MISSION = 8;
SKY.EVENT_COMPLETE = 16;
SKY.EVENT_FUEL_LOW = 32;
SKY.EVENT_STALL = 64;

SKY.createWorld = function (random) {
  var cfg = SKY.config;
  var P = cfg.PLANE;
  var terrain = SKY.createTerrain(random);
  var trees = terrain.buildTrees();
  var town = terrain.buildTown();
  var clouds = terrain.buildClouds();

  var plane = {
    x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0,
    speed: 0, throttle: 0, onGround: true, prop: 0,
  };
  var state = {
    plane: plane, terrain: terrain, trees: trees, town: town, clouds: clouds,
    missionIndex: 0, ringIndex: 0, rings: [], ringsDone: 0,
    score: 0, lives: cfg.LIVES, fuel: P.fuelMax, elapsed: 0,
    landed: false, crashed: false, complete: false,
    message: '', messageTime: 0, lastLanding: null, stalled: false,
    cameraMode: 0, // 0 chase, 1 cockpit
  };

  function mission() { return cfg.MISSIONS[state.missionIndex]; }

  function loadMission(index) {
    state.missionIndex = index;
    state.ringIndex = 0;
    state.ringsDone = 0;
    var m = cfg.MISSIONS[index];
    state.rings = m.rings.map(function (r) { return { x: r.x, y: r.y, z: r.z, passed: false }; });
    // Each ring faces the direction of travel, fixed when the mission loads: from
    // the runway for the first ring, from the previous ring after that. (It must be
    // fixed — deriving it from the plane's live position makes the approach axis
    // spin, and the crossing test can then never trigger.)
    var px = -cfg.RUNWAY.length / 2 + 40, pz = cfg.RUNWAY.z;
    state.ringNormals = state.rings.map(function (r) {
      var dx = r.x - px, dz = r.z - pz;
      var len = Math.sqrt(dx * dx + dz * dz) || 1;
      px = r.x; pz = r.z;
      return { x: dx / len, z: dz / len };
    });
    state._prevAlong = undefined;
  }

  function resetPlaneToRunway() {
    plane.x = -cfg.RUNWAY.length / 2 + 40;
    plane.z = cfg.RUNWAY.z;
    plane.y = 1.2;
    plane.yaw = 0; plane.pitch = 0; plane.roll = 0;
    plane.speed = 0; plane.throttle = 0;
    plane.onGround = true; plane.prop = 0;
  }

  function reset() {
    resetPlaneToRunway();
    state.score = 0; state.lives = cfg.LIVES; state.fuel = P.fuelMax;
    state.elapsed = 0; state.landed = false; state.crashed = false; state.complete = false;
    state.message = ''; state.messageTime = 0; state.lastLanding = null; state.stalled = false;
    loadMission(0);
  }

  function say(text, seconds) {
    state.message = text;
    state.messageTime = seconds || 3;
  }

  function step(dt, input, autopilot) {
    var events = 0;
    state.elapsed += dt;
    if (state.messageTime > 0) state.messageTime -= dt;

    var ctl = autopilot || input;
    var pitchIn = ctl.pitch || 0, rollIn = ctl.roll || 0, thrIn = ctl.throttle || 0;

    // --- throttle & fuel ----------------------------------------------------
    plane.throttle = Math.max(0, Math.min(1, plane.throttle + thrIn * dt * 0.9));
    if (state.fuel <= 0) plane.throttle = 0;
    state.fuel = Math.max(0, state.fuel - (P.fuelIdle + plane.throttle * P.fuelBurn) * dt);
    if (state.fuel < 25 && state.fuel > 0 && Math.floor(state.elapsed * 2) !== Math.floor((state.elapsed - dt) * 2)) {
      events |= SKY.EVENT_FUEL_LOW;
    }

    // --- attitude -----------------------------------------------------------
    var targetRoll = rollIn * P.maxBank;
    var targetPitch = pitchIn * P.maxPitch;
    plane.roll += (targetRoll - plane.roll) * Math.min(1, P.rollRate * dt * 2.2);
    plane.pitch += (targetPitch - plane.pitch) * Math.min(1, P.pitchRate * dt * 2.2);
    // Coordinated turn: bank turns the nose.
    var turnRate = -Math.tan(plane.roll) * 9.81 / Math.max(plane.speed, 12) * P.turnCoord;
    plane.yaw += turnRate * dt;

    // --- speed ----------------------------------------------------------------
    var thrust = plane.throttle * P.accel * 9;
    var drag = P.drag * plane.speed * plane.speed;
    var slope = -Math.sin(plane.pitch) * 9.81 * 0.55; // climbing costs speed
    plane.speed += (thrust - drag + slope) * dt;
    if (plane.onGround) {
      plane.speed = Math.max(0, plane.speed - (plane.throttle < 0.15 ? 6 : 0.4) * dt);
    }
    plane.speed = Math.max(0, Math.min(P.maxSpeed + 12, plane.speed));

    // --- vertical -------------------------------------------------------------
    var stalled = plane.speed < P.stallSpeed && !plane.onGround;
    if (stalled !== state.stalled) {
      state.stalled = stalled;
      if (stalled) events |= SKY.EVENT_STALL;
    }
    var climb;
    if (plane.onGround) {
      climb = 0;
      if (plane.speed > P.takeoffSpeed && plane.pitch > 0.06) {
        plane.onGround = false;
        plane.y += 0.5;
      }
    } else if (stalled) {
      // The wing quits: the nose drops and the plane sinks.
      plane.pitch += (0.35 - plane.pitch) * Math.min(1, dt * 1.5);
      climb = -9;
    } else {
      climb = Math.sin(plane.pitch) * plane.speed;
      climb = Math.max(-P.maxClimb * 1.6, Math.min(P.maxClimb, climb));
    }

    var fx = Math.cos(plane.yaw), fz = -Math.sin(plane.yaw);
    plane.x += fx * plane.speed * Math.cos(plane.pitch) * dt;
    plane.z += fz * plane.speed * Math.cos(plane.pitch) * dt;
    plane.y += climb * dt;
    plane.prop += (4 + plane.throttle * 40) * dt;

    // Keep the plane inside the valley: a soft wall turns it back.
    var edge = cfg.WORLD.half - 60;
    if (Math.abs(plane.x) > edge || Math.abs(plane.z) > edge) {
      plane.yaw += Math.PI * dt * 0.4;
      say('Turning back — edge of the valley', 1.5);
    }

    // --- ground -----------------------------------------------------------------
    var ground = terrain.heightAt(plane.x, plane.z);
    var onRunway = Math.abs(plane.x - cfg.RUNWAY.x) < cfg.RUNWAY.length / 2 &&
                   Math.abs(plane.z - cfg.RUNWAY.z) < cfg.RUNWAY.width / 2;
    if (!plane.onGround && plane.y <= ground + 1.2) {
      var vspeed = climb;
      var aligned = Math.abs(plane.roll) < 0.25 && Math.abs(((plane.yaw % (Math.PI * 2)) + Math.PI * 3) % (Math.PI * 2) - Math.PI) < 0.5;
      if (onRunway && plane.speed < 58 && vspeed > -4.5 && aligned) {
        // Touchdown.
        plane.onGround = true;
        plane.y = 1.2;
        plane.pitch = 0; plane.roll = 0;
        var quality = Math.max(0, Math.round(500 + vspeed * 55 - Math.abs(plane.z - cfg.RUNWAY.z) * 4 - Math.abs(plane.speed - 40) * 2));
        state.lastLanding = { quality: quality, speed: plane.speed };
        state.score += quality;
        state.fuel = P.fuelMax;
        events |= SKY.EVENT_LANDED;
        say('TOUCHDOWN  +' + quality + '  — fuel topped up', 4);
        if (mission().id === 'land') {
          state.complete = true;
          events |= SKY.EVENT_COMPLETE;
        }
      } else {
        // Crash: terrain, water, or a runway arrival too fast, too hard, or sideways.
        state.crashed = true;
        events |= SKY.EVENT_CRASH;
      }
    }
    if (plane.onGround && !state.crashed) {
      plane.y = Math.max(plane.y, ground + 1.2);
      if (plane.speed < 0.5 && plane.throttle < 0.1) plane.speed = 0;
    }

    // --- rings ------------------------------------------------------------------
    var m = mission();
    if (m.id !== 'land' && state.ringIndex < state.rings.length && !state.crashed) {
      var ring = state.rings[state.ringIndex];
      var n = state.ringNormals[state.ringIndex];
      var rx = plane.x - ring.x, ry = plane.y - ring.y, rz = plane.z - ring.z;
      var along = rx * n.x + rz * n.z;
      var prevAlong = (state._prevAlong === undefined) ? along : state._prevAlong;
      state._prevAlong = along;
      var dist = Math.sqrt(rx * rx + ry * ry + rz * rz);
      if (prevAlong < 0 && along >= 0 && dist < cfg.RING_RADIUS + 4) {
        ring.passed = true;
        state.ringIndex += 1;
        state.ringsDone += 1;
        state.score += 100;
        events |= SKY.EVENT_RING;
        say('RING ' + state.ringsDone + '/' + state.rings.length + '  +100', 2);
        if (state.ringIndex >= state.rings.length) {
          var bonus = Math.max(0, Math.round(600 - state.elapsed * 2));
          state.score += bonus;
          events |= SKY.EVENT_MISSION;
          say(m.name + ' CLEAR  +' + bonus + ' bonus', 4);
          if (state.missionIndex < cfg.MISSIONS.length - 1) {
            loadMission(state.missionIndex + 1);
            say(cfg.MISSIONS[state.missionIndex].name + ' — ' + cfg.MISSIONS[state.missionIndex].brief, 5);
          }
        }
      }
    }

    // --- crash recovery -----------------------------------------------------------
    if (state.crashed) {
      state.lives -= 1;
      state.crashed = false;
      if (state.lives <= 0) return events | SKY.EVENT_CRASH;
      resetPlaneToRunway();
      state.fuel = P.fuelMax;
      loadMission(state.missionIndex);
      say(state.lives === 1 ? 'Crashed! 1 life left — back on the runway' : 'Crashed! ' + state.lives + ' lives left — back on the runway', 4);
    }

    return events;
  }

  reset();

  return { state: state, step: step, reset: reset, loadMission: loadMission, say: say, terrain: terrain };
};
