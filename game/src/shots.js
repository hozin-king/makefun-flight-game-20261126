// The screenshot scenes behind ?shot=start|play|end|cockpit. Each one plays the real
// rules forward from a fresh world for a fixed number of steps, steered by a simple
// autopilot (bank toward the next ring, hold altitude, mind the terrain, flare for
// landing), so the frame is what a short game really looks like and the same seed
// always gives the same frame.
window.SKY = window.SKY || {};
SKY.createShots = function () {
  var cfg = SKY.config;
  var STEP = cfg.STEP;

  function wrapAngle(a) {
    while (a > Math.PI) a -= Math.PI * 2;
    while (a < -Math.PI) a += Math.PI * 2;
    return a;
  }

  /** Steer the plane toward (tx, ty, tz) at the given speed; returns {pitch, roll, throttle}.
   * `noFloor` skips the terrain-clearance floor (used on final approach, where the
   * plane must be allowed to descend to the runway). */
  function steerTo(state, tx, ty, tz, speed, noFloor) {
    var p = state.plane;
    var dx = tx - p.x, dz = tz - p.z;
    var desiredYaw = Math.atan2(-dz, dx);
    var yawErr = wrapAngle(desiredYaw - p.yaw);
    var roll = Math.max(-1, Math.min(1, -yawErr * 1.6));
    // Terrain clearance: look 160 m ahead; climb if the ground rises toward us.
    var ahead = state.terrain.heightAt(p.x + Math.cos(p.yaw) * 160, p.z - Math.sin(p.yaw) * 160);
    var targetAlt = ty;
    if (!noFloor && p.y < ahead + 45) targetAlt = Math.max(targetAlt, ahead + 55);
    var pitch = Math.max(-0.6, Math.min(0.7, (targetAlt - p.y) * 0.03));
    if (p.speed < 34 && !p.onGround) pitch = Math.max(pitch, 0.15);
    var thrTarget = Math.max(0, Math.min(1, 0.4 + (speed - p.speed) * 0.02));
    var throttle = Math.max(-1, Math.min(1, (thrTarget - p.throttle) * 2.5));
    return { pitch: pitch, roll: roll, throttle: throttle };
  }

  /** The autopilot for one step: what to aim at, then steer there. */
  function autopilot(state) {
    var p = state.plane;
    var m = cfg.MISSIONS[state.missionIndex];
    if (m.id === 'land') {
      // Final approach on a 3-degree glide path to the touchdown zone, 100 m into
      // the runway. If the plane flies past the zone without landing, it goes
      // around: climb wings-level to 140 m first (never turn low over the hills),
      // then rejoin from the west.
      var td = { x: -100, z: 0 };
      if (p.x > 150) {
        if (p.y < 140) return { pitch: 0.5, roll: 0, throttle: 1 };
        return steerTo(state, -900, 140, 0, 50);
      }
      if (p.x < -700) return steerTo(state, -650, 70, 0, 52);
      // Final, from 700 m out: the lateral error is fixed by a cross-track
      // controller (bank against both the offset from the centreline and the
      // drift across it), so the plane arrives aligned instead of crossing the
      // line at an angle. Vertically it follows the glide path, which reaches
      // the ground 30 m short of the zone; west of the flat runway shelf the
      // terrain floor still applies, so it never descends into a hill. In the
      // last 2.5 m the descent is capped at 1 m/s — a flare that softens the
      // touchdown instead of levelling the plane off above the runway.
      var distToTd = Math.sqrt((td.x - p.x) * (td.x - p.x) + (td.z - p.z) * (td.z - p.z));
      var glideAlt = Math.max(0, (distToTd - 30) * 0.055);
      var aheadH = state.terrain.heightAt(p.x + Math.cos(p.yaw) * 160, p.z - Math.sin(p.yaw) * 160);
      var targetAlt = glideAlt;
      if (p.x < -550 && p.y < aheadH + 45) targetAlt = Math.max(targetAlt, aheadH + 55);
      var lateralVel = -Math.sin(p.yaw) * p.speed;
      var roll = Math.max(-1, Math.min(1, -(p.z * 0.012 + lateralVel * 0.02)));
      var pitch = Math.max(-0.6, Math.min(0.7, (targetAlt - p.y) * 0.03));
      var thrTarget = Math.max(0, Math.min(1, 0.4 + (44 - p.speed) * 0.02));
      var throttle = Math.max(-1, Math.min(1, (thrTarget - p.throttle) * 2.5));
      if (p.y < 2.5) {
        var flarePitch = Math.asin(Math.max(-1, Math.min(1, -1 / Math.max(p.speed, 20))));
        pitch = Math.max(pitch, flarePitch);
      }
      return { pitch: pitch, roll: roll, throttle: throttle };
    }
    if (state.ringIndex < state.rings.length) {
      var r = state.rings[state.ringIndex];
      return steerTo(state, r.x, r.y, r.z, 50);
    }
    return steerTo(state, 0, 90, 0, 50);
  }

  function stageShot(name, world) {
    var state = world.state;
    var p = state.plane;
    world.reset();
    state.cameraMode = 0;
    state.shotCamera = null;
    if (name === 'start') {
      // Parked on the runway, title screen: a low three-quarter view from the front
      // side, the plane big in frame with the valley behind it. The camera looks a
      // little above the plane, so it sits in the lower half, clear of the title.
      state.shotCamera = {
        pos: [p.x + 11, p.y + 3.5, p.z - 9],
        target: [p.x - 2, p.y + 5, p.z],
      };
      return { screen: SKY.SCREEN_TITLE, best: 0 };
    }
    if (name === 'cockpit') {
      state.cameraMode = 1;
      p.x = 650; p.z = 420; p.y = 110; p.yaw = -0.5; p.speed = 56; p.throttle = 0.65; p.onGround = false;
      for (var i = 0; i < 16 / STEP; i += 1) world.step(STEP, autopilot(state));
      return { screen: SKY.SCREEN_PLAY, best: 0 };
    }
    if (name === 'end') {
      // Start high west of the field and fly the landing in.
      p.x = -1400; p.z = 260; p.y = 150; p.yaw = 0; p.speed = 54; p.throttle = 0.6; p.onGround = false;
      world.loadMission(2);
      var landed = false;
      for (var j = 0; j < 240 / STEP; j += 1) {
        var ev = world.step(STEP, autopilot(state));
        if (ev & SKY.EVENT_LANDED) { landed = true; break; }
        if (ev & SKY.EVENT_CRASH) break;
      }
      state.shotCamera = {
        pos: [p.x - 16, p.y + 6, p.z + 12],
        target: [p.x + 2, p.y + 1, p.z],
      };
      // The touchdown frame, not the completion overlay: the plane on the runway
      // with the TOUCHDOWN message and the score still in the HUD.
      return { screen: SKY.SCREEN_PLAY, best: state.score };
    }
    // play: take off and fly the rings for a while.
    for (var k = 0; k < 26 / STEP; k += 1) {
      world.step(STEP, autopilot(state));
      if (state.lives < cfg.LIVES) break;
    }
    return { screen: SKY.SCREEN_PLAY, best: state.score };
  }

  return { stageShot: stageShot, autopilot: autopilot };
};
