// Procedural sound, no audio files: an engine drone that follows the throttle, wind
// that follows the airspeed, a chime for each ring, a thud for touchdown and a beep
// for warnings. Everything is made with oscillators and filtered noise, and it only
// starts after the first user gesture (browsers demand that).
window.SKY = window.SKY || {};
SKY.createAudio = function () {
  var ctx = null, master = null, muted = false;
  var engineOsc = null, engineOsc2 = null, engineGain = null, engineFilter = null;
  var windSrc = null, windGain = null, windFilter = null;

  function ensure() {
    if (ctx) return true;
    try {
      var AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return false;
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = 0.5;
      master.connect(ctx.destination);
      // Engine: two detuned saws through a lowpass.
      engineOsc = ctx.createOscillator(); engineOsc.type = 'sawtooth';
      engineOsc2 = ctx.createOscillator(); engineOsc2.type = 'sawtooth';
      engineFilter = ctx.createBiquadFilter(); engineFilter.type = 'lowpass'; engineFilter.frequency.value = 420;
      engineGain = ctx.createGain(); engineGain.gain.value = 0;
      engineOsc.connect(engineFilter); engineOsc2.connect(engineFilter);
      engineFilter.connect(engineGain); engineGain.connect(master);
      engineOsc.start(); engineOsc2.start();
      // Wind: looped noise through a bandpass.
      var len = ctx.sampleRate * 2;
      var buf = ctx.createBuffer(1, len, ctx.sampleRate);
      var data = buf.getChannelData(0);
      for (var i = 0; i < len; i += 1) data[i] = Math.random() * 2 - 1;
      windSrc = ctx.createBufferSource(); windSrc.buffer = buf; windSrc.loop = true;
      windFilter = ctx.createBiquadFilter(); windFilter.type = 'bandpass'; windFilter.frequency.value = 500; windFilter.Q.value = 0.6;
      windGain = ctx.createGain(); windGain.gain.value = 0;
      windSrc.connect(windFilter); windFilter.connect(windGain); windGain.connect(master);
      windSrc.start();
      return true;
    } catch (e) { ctx = null; return false; }
  }

  function tone(freq, dur, type, vol, when) {
    if (!ctx || muted) return;
    var t0 = ctx.currentTime + (when || 0);
    var o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type || 'sine'; o.frequency.value = freq;
    g.gain.setValueAtTime(0, t0);
    g.gain.linearRampToValueAtTime(vol || 0.25, t0 + 0.015);
    g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
    o.connect(g); g.connect(master);
    o.start(t0); o.stop(t0 + dur + 0.05);
  }

  return {
    unlock: function () { if (ensure() && ctx.state === 'suspended') ctx.resume(); },
    setMuted: function (m) { muted = m; if (master) master.gain.value = m ? 0 : 0.5; },
    isMuted: function () { return muted; },
    update: function (state) {
      if (!ctx || muted) return;
      var p = state.plane;
      var rpm = 55 + p.throttle * 75 + p.speed * 0.35;
      engineOsc.frequency.value = rpm;
      engineOsc2.frequency.value = rpm * 1.5 + 3;
      engineFilter.frequency.value = 300 + p.throttle * 500;
      engineGain.gain.value = p.onGround && p.speed < 1 ? 0.05 : 0.05 + p.throttle * 0.1 + p.speed * 0.0006;
      windGain.gain.value = Math.min(0.22, p.speed * 0.0022);
      windFilter.frequency.value = 350 + p.speed * 9;
    },
    ring: function () { tone(880, 0.35, 'sine', 0.3); tone(1318, 0.4, 'sine', 0.22, 0.09); },
    mission: function () { tone(523, 0.3, 'sine', 0.25); tone(659, 0.3, 'sine', 0.25, 0.12); tone(784, 0.5, 'sine', 0.28, 0.24); },
    land: function () {
      if (!ctx || muted) return;
      var t0 = ctx.currentTime;
      var o = ctx.createOscillator(), g = ctx.createGain();
      o.type = 'sine'; o.frequency.setValueAtTime(120, t0); o.frequency.exponentialRampToValueAtTime(45, t0 + 0.18);
      g.gain.setValueAtTime(0.5, t0); g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.25);
      o.connect(g); g.connect(master); o.start(t0); o.stop(t0 + 0.3);
    },
    crash: function () {
      if (!ctx || muted) return;
      var t0 = ctx.currentTime;
      var len = ctx.sampleRate * 0.4, buf = ctx.createBuffer(1, len, ctx.sampleRate);
      var d = buf.getChannelData(0);
      for (var i = 0; i < len; i += 1) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
      var src = ctx.createBufferSource(); src.buffer = buf;
      var f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 500;
      var g = ctx.createGain(); g.gain.value = 0.6;
      src.connect(f); f.connect(g); g.connect(master); src.start(t0);
    },
    warn: function () { tone(1100, 0.12, 'square', 0.12); },
  };
};
