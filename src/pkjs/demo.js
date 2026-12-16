// Fake printers that move over time, for trying the app without hardware.

var m = require('./model');

// Progress of a `total`-second print that advances in real time but loops
// between `from` and `to`, so the demo always looks mid-print.
function progressBetween(now, total, from, to) {
  return from + (now % Math.round((to - from) * total)) / total;
}

function wobble(now, base, spread) {
  return base + Math.round(Math.sin(now / 37) * spread);
}

function fetch(src, cb) {
  var now = Math.floor(Date.now() / 1000);
  var printers = [];

  var voronLength = 2 * 3600 + 1800;
  var voron = progressBetween(now, voronLength, 0.3, 0.9);
  printers.push(m.printer({
    name: 'Voron 2.4', kind: m.KIND.klipper, state: m.STATE.PRINTING,
    file: 'stealthburner_main_body', progress: m.permille(voron),
    timeLeft: Math.round(voronLength * (1 - voron)), elapsed: Math.round(voronLength * voron),
    nozzle: wobble(now, 245, 1), nozzleTarget: 245, bed: 110, bedTarget: 110,
    layer: Math.round(voron * 312), layerTotal: 312
  }));

  var x1Length = 95 * 60;
  var x1 = progressBetween(now, x1Length, 0.55, 0.95);
  printers.push(m.printer({
    name: 'X1 Carbon', kind: m.KIND.bambu, state: m.STATE.PRINTING,
    file: 'Benchy_PLA_0.20mm', progress: m.permille(x1),
    timeLeft: Math.round(x1Length * (1 - x1)), elapsed: Math.round(x1Length * x1),
    nozzle: wobble(now, 220, 1), nozzleTarget: 220, bed: 55, bedTarget: 55,
    layer: Math.round(x1 * 240), layerTotal: 240
  }));

  printers.push(m.printer({
    name: 'Ender-3 S1', kind: m.KIND.klipper, state: m.STATE.PAUSED,
    file: 'gridfinity_base_4x3', progress: 372, timeLeft: 2 * 3600 + 14 * 60, elapsed: 80 * 60,
    message: 'Filament runout', nozzle: 210, nozzleTarget: 210, bed: 60, bedTarget: 60,
    layer: 41, layerTotal: 110
  }));

  printers.push(m.printer({
    name: 'MK4S', kind: m.KIND.prusa, state: m.STATE.IDLE,
    nozzle: 24, nozzleTarget: 0, bed: 23, bedTarget: 0
  }));

  printers.push(m.printer({
    name: 'P1S', kind: m.KIND.bambu, state: m.STATE.COMPLETE,
    file: 'cable_clips_x12', progress: 1000, elapsed: 3 * 3600 + 12 * 60,
    nozzle: 41, nozzleTarget: 0, bed: 38, bedTarget: 0, layer: 180, layerTotal: 180
  }));

  // Demo-only entries for the gabbro (Round 2) layout: placeholder values in
  // the demo shape, not claims about the real printers' temperatures.
  // The X2D entry also carries deputy-nozzle placeholders (215/215) so
  // the dual-nozzle display can be exercised in the emulator.
  var x2dLength = 95 * 60;
  var x2d = progressBetween(now, x2dLength, 0.60, 0.64);
  printers.push(m.printer({
    name: 'X2D', kind: m.KIND.bambu, state: m.STATE.PRINTING,
    file: 'benchy_dual_0.20mm', progress: m.permille(x2d),
    timeLeft: Math.round(x2dLength * (1 - x2d)), elapsed: Math.round(x2dLength * x2d),
    nozzle: wobble(now, 220, 1), nozzleTarget: 220,
    nozzle2: wobble(now, 215, 1), nozzle2Target: 215, bed: 55, bedTarget: 55,
    layer: Math.round(x2d * 240), layerTotal: 240
  }));

  var bearLength = 2 * 3600;
  var bear = progressBetween(now, bearLength, 0.38, 0.44);
  printers.push(m.printer({
    name: 'Bear 3.5', kind: m.KIND.prusa, state: m.STATE.PRINTING,
    file: 'spool_petg_orange', progress: m.permille(bear),
    timeLeft: Math.round(bearLength * (1 - bear)), elapsed: Math.round(bearLength * bear),
    nozzle: wobble(now, 250, 1), nozzleTarget: 250, bed: 85, bedTarget: 85,
    layer: Math.round(bear * 180), layerTotal: 180
  }));

  printers.forEach(function (p, i) {
    p.uid = m.hash(src.id + ':demo' + i);
  });
  cb(null, printers);
}

function control(src, opts, action, cb) {
  // Demo printers only pretend; the watch still gets a success toast.
  setTimeout(function () { cb(null); }, 200);
}

module.exports = { fetch: fetch, control: control, minInterval: 0 };
