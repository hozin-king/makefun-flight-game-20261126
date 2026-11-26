// A small seeded random number generator (mulberry32): the same seed gives the same
// valley, which is what makes the screenshot scenes repeatable.
window.SKY = window.SKY || {};
SKY.createRandom = function (seed) {
  var a = seed | 0;
  return function random() {
    a = (a + 0x6d2b79f5) | 0;
    var t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};
