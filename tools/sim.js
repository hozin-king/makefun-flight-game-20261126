// Node harness: run the real game logic (world + autopilot) headless and log the
// landing attempt second by second, so a broken approach shows up as numbers.
global.window = { SKY: {} };
global.SKY = global.window.SKY;
require('/home/hatch/workspace/flight-game-build/game/src/config.js');
require('/home/hatch/workspace/flight-game-build/game/src/random.js');
require('/home/hatch/workspace/flight-game-build/game/src/terrain.js');
require('/home/hatch/workspace/flight-game-build/game/src/world.js');
require('/home/hatch/workspace/flight-game-build/game/src/shots.js');
const SKY = global.window.SKY;
const world = SKY.createWorld(SKY.createRandom(1));
const shots = SKY.createShots();
const p = world.state.plane;

function simulate(name, setup, seconds) {
  world.reset();
  setup();
  console.log('--- ' + name + ' ---');
  for (let i = 0; i < seconds * 60; i += 1) {
    const ev = world.step(1 / 60, shots.autopilot(world.state));
    if (i % 60 === 0) {
      console.log((i / 60) + 's x=' + p.x.toFixed(0) + ' y=' + p.y.toFixed(0) + ' z=' + p.z.toFixed(0) +
        ' spd=' + p.speed.toFixed(0) + ' yaw=' + (p.yaw * 180 / Math.PI).toFixed(0) +
        ' roll=' + (p.roll * 180 / Math.PI).toFixed(0) + ' pitch=' + (p.pitch * 180 / Math.PI).toFixed(0) +
        ' lives=' + world.state.lives + ' score=' + world.state.score + ' fuel=' + world.state.fuel.toFixed(0));
    }
    if (ev & SKY.EVENT_LANDED) { console.log('LANDED at ' + (i / 60) + 's, score=' + world.state.score); return; }
    if (ev & SKY.EVENT_CRASH) console.log('CRASH at ' + (i / 60) + 's, lives now ' + world.state.lives);
    if (ev & SKY.EVENT_RING) console.log('RING at ' + (i / 60) + 's, rings=' + world.state.ringsDone);
    if (ev & SKY.EVENT_COMPLETE) { console.log('COMPLETE at ' + (i / 60) + 's'); return; }
  }
  console.log('end of run: lives=' + world.state.lives + ' score=' + world.state.score);
}

simulate('end (landing)', () => {
  world.loadMission(2);
  p.x = -1400; p.z = 260; p.y = 150; p.yaw = 0; p.speed = 54; p.throttle = 0.6; p.onGround = false;
}, 240);

simulate('play (rings)', () => {}, 40);
