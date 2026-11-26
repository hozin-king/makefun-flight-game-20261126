// Skylark Valley — every tuning number and colour in one place.
// Units: metres, seconds, degrees where noted. Speeds in m/s (HUD shows knots/feet).
window.SKY = window.SKY || {};
SKY.config = (function () {
  var C = {};

  /** The simulation's fixed step, in seconds: 60 updates a second whatever the display's rate. */
  C.STEP = 1 / 60;

  /** World: a 4000 x 4000 m valley, origin at the runway centre. */
  C.WORLD = { size: 4000, half: 2000 };

  /** Runway: along +X (east), centred at origin, flattened terrain beneath it. */
  C.RUNWAY = { x: 0, z: 0, length: 620, width: 34, heading: 0 };

  /** The lake: a bowl in the terrain with a water plane on top. */
  C.LAKE = { x: 950, z: 750, radius: 360, waterY: 1.5 };

  C.PLANE = {
    cruiseSpeed: 55,      // m/s the autopilot and trim aim for
    maxSpeed: 88,         // flat-out, full throttle, level
    stallSpeed: 30,       // below this the wing quits and the nose drops
    takeoffSpeed: 34,     // wheels leave the ground above this
    maxClimb: 14,         // m/s best climb
    accel: 1.4,            // thrust factor: level-flight equilibrium is 55 m/s at ~0.4 throttle, 88 m/s flat out
    drag: 0.0016,         // quadratic drag coefficient
    rollRate: 1.9,        // rad/s toward the commanded bank
    maxBank: 1.15,        // rad (~66 deg)
    pitchRate: 1.1,       // rad/s toward the commanded pitch
    maxPitch: 0.55,       // rad up/down
    turnCoord: 1.0,       // coordinated-turn factor
    fuelBurn: 0.32,       // fuel units/s at full throttle
    fuelIdle: 0.05,       // fuel units/s at idle
    fuelMax: 100,
  };

  C.LIVES = 3;

  /** Missions, in order. Rings are {x, y, z} centres; the ring faces the previous ring. */
  C.MISSIONS = [
    {
      id: 'rings', name: 'MISSION 1 — RING RUN',
      brief: 'Fly through all 6 rings over the valley.',
      rings: [
        { x: 350, y: 90, z: -260 }, { x: 750, y: 120, z: -650 }, { x: 1150, y: 110, z: -350 },
        { x: 1250, y: 140, z: 250 }, { x: 850, y: 100, z: 650 }, { x: 350, y: 90, z: 420 },
      ],
    },
    {
      id: 'lake', name: 'MISSION 2 — LAKE TOUR',
      brief: 'Thread the 5 rings low over the lake and river.',
      rings: [
        { x: 700, y: 60, z: 500 }, { x: 1000, y: 55, z: 900 }, { x: 1250, y: 70, z: 620 },
        { x: 950, y: 50, z: 1050 }, { x: 550, y: 70, z: 950 },
      ],
    },
    {
      id: 'land', name: 'MISSION 3 — FINAL APPROACH',
      brief: 'Bring her home: land on runway 09, gentle and on the centreline.',
      rings: [],
    },
  ];

  C.RING_RADIUS = 18;

  C.PALETTE = {
    skyTop: '#2f6fb2', skyMid: '#7fb2dd', skyLow: '#cfe6f2',
    sun: '#fff3c4',
    grass: '#5d9b4a', grassDry: '#8aa653', fieldWheat: '#c9a94f', fieldCrop: '#4e8a3d',
    sand: '#d9c48f', rock: '#8d8578', water: '#3f8fbf',
    runway: '#3a3d42', runwayLine: '#f2f2e8',
    planeBody: '#e8e0cc', planeRed: '#c23b2e', planeDark: '#2b2f36', propBlur: '#d8d8d8',
    ringNext: '#ff9d2e', ringDone: '#37c978', ringFar: '#ff5a3c',
    townRoof: '#a4553f', townWall: '#e6dcc4',
    treeTrunk: '#6b4a2f', treeLeaf: '#3f7a33', treeLeaf2: '#5d9b3f',
    cloud: '#ffffff',
    hudText: '#f4f7f5', hudDim: '#b9c4bd', hudWarn: '#ffb02e', hudBad: '#ff5a3c', hudGood: '#37c978',
  };

  C.FONT = 'system-ui, -apple-system, "Segoe UI", sans-serif';

  /** Where the best score is kept between visits (this browser only). */
  C.BEST_KEY = 'skylark-valley.best';

  return C;
})();
