// Widget feed: publishes printer status to other watchfaces and apps through the
// Pebble app's plugin system (https://developer.repebble.com/guides/plugins).
// Runs on the phone in its own sandbox, sharing the app's saved connections, so
// there is nothing extra to set up. Started fresh for every request.
//
//   printing/next_print  the one print that matters most right now
//   printing/printer     every printer, in the order they were added

var m = require('./model');
var store = require('./store');
var sources = require('./sources');

var REFRESH_MS = 60 * 1000;
var FETCH_TIMEOUT = 12000;  // the Pebble app gives a request about 20 s
var S = m.STATE;

// Status in the seven-or-so characters a small widget has room for.
var SHORT_STATUS = {};
SHORT_STATUS[S.UNKNOWN] = '--';
SHORT_STATUS[S.OFFLINE] = 'Offline';
SHORT_STATUS[S.IDLE] = 'Ready';
SHORT_STATUS[S.PREPARING] = 'Heating';
SHORT_STATUS[S.PRINTING] = 'Printing';
SHORT_STATUS[S.PAUSED] = 'Paused';
SHORT_STATUS[S.ATTENTION] = 'Alert';
SHORT_STATUS[S.COMPLETE] = 'Done';
SHORT_STATUS[S.CANCELLED] = 'Stopped';
SHORT_STATUS[S.ERROR] = 'Error';

function text(shortText, longText) {
  return { shortText: { text: shortText }, longText: { text: longText || shortText } };
}

function duration(seconds) {
  var min = Math.max(1, Math.round(seconds / 60));
  if (min < 60) return min + 'm';
  if (min < 24 * 60) return Math.floor(min / 60) + 'h ' + ('0' + min % 60).slice(-2) + 'm';
  return Math.floor(min / 1440) + 'd ' + Math.floor(min % 1440 / 60) + 'h';
}

function clock(epoch, use12h) {
  var d = new Date(epoch * 1000);
  var minutes = ('0' + d.getMinutes()).slice(-2);
  if (!use12h) return ('0' + d.getHours()).slice(-2) + ':' + minutes;
  return (d.getHours() % 12 || 12) + ':' + minutes + (d.getHours() < 12 ? 'am' : 'pm');
}

function temperature(degrees, max) {
  var reading = text(degrees + '°', degrees + '°C');
  reading.numericValue = { value: degrees, unit: '°C', min: 0, max: max };
  return reading;
}

function isRunning(p) {
  return p.state === S.PRINTING || p.state === S.PREPARING || p.state === S.PAUSED || p.state === S.ATTENTION;
}

// Time left counts down from when it was read, so a cached reading stays right.
function timeLeft(p, now) {
  if (p.timeLeft < 0) return -1;
  return p.state === S.PRINTING ? Math.max(0, p.timeLeft - Math.max(0, now - p.stamp)) : p.timeLeft;
}

// Readings a printer can't give right now are left out, as the plugin API asks.
function properties(p, now, use12h) {
  var out = {
    name: text(p.name),
    status: text(SHORT_STATUS[p.state] || '--', m.STATE_LABEL[p.state])
  };
  if (p.progress >= 0 && (isRunning(p) || p.state === S.COMPLETE)) {
    var percent = Math.round(p.progress / 10);
    out.progress = text((p.flags & m.FLAG.ESTIMATED ? '~' : '') + percent + '%');
    out.progress.numericValue = { value: percent, unit: '%', min: 0, max: 100 };
  }
  var left = isRunning(p) ? timeLeft(p, now) : -1;
  if (left >= 0) {
    out.time_left = text(duration(left), duration(left) + ' left');
    out.time_left.numericValue = { value: Math.round(left / 60), unit: 'min' };
    if (p.state === S.PRINTING) {
      out.finish_time = text(clock(now + left, use12h));
      out.finish_time.timestamp = { value: now + left };
    }
  }
  if (p.nozzle !== m.TEMP_NONE) out.nozzle_temperature = temperature(p.nozzle, 300);
  if (p.bed !== m.TEMP_NONE) out.bed_temperature = temperature(p.bed, 120);
  if (p.layer >= 0 && isRunning(p)) {
    var total = p.layerTotal > 0;
    out.layer = text(p.layer + (total ? '/' + p.layerTotal : ''));
    out.layer.numericValue = total ? { value: p.layer, min: 0, max: p.layerTotal } : { value: p.layer };
  }
  return out;
}

// A stopped print needs the user, then whatever finishes soonest, then the rest.
// Connections that only need setting up come last so they can't hide a print.
var BY_IMPORTANCE = [S.PRINTING, S.PREPARING, S.PAUSED, S.ERROR, S.COMPLETE, S.CANCELLED, S.IDLE];

function rank(p) {
  if (p.state === S.ATTENTION && p.progress >= 0) return -1;
  var i = BY_IMPORTANCE.indexOf(p.state);
  return i < 0 ? BY_IMPORTANCE.length : i;
}

function nextPrint(printers, now) {
  var best = null;
  printers.forEach(function (p) {
    var left = timeLeft(p, now);
    var key = { p: p, rank: rank(p), left: left < 0 ? Infinity : left };
    if (!best || key.rank < best.rank || (key.rank === best.rank && key.left < best.left)) best = key;
  });
  return best && best.p;
}

// The user's 12/24-hour choice from the Pebble app; 24-hour if it won't say.
function prefers12h() {
  if (typeof Pebble.readSource !== 'function') return Promise.resolve(false);
  return Pebble.readSource({ category: 'preferences', item: 'units', properties: ['clock'] }).then(function (reply) {
    return reply.instances[0].properties.clock.shortText.text === '12h';
  }).catch(function () {
    return false;
  });
}

function readPrinters() {
  var state = { cfg: store.load(), status: {}, lastGood: store.loadLastGood(), fresh: {}, readOnly: true };
  // Reuse what the app or an earlier request fetched within the driver's limit.
  for (var id in state.lastGood) state.fresh[id] = state.lastGood[id].at * 1000;
  return new Promise(function (resolve) {
    sources.fetchAll(state, { timeout: FETCH_TIMEOUT }, function (printers) {
      store.saveLastGood(state.lastGood);
      resolve(printers);
    });
  });
}

Pebble.registerSourceHandler(function (request, respond) {
  if (request.category !== 'printing' || (request.item !== 'next_print' && request.item !== 'printer')) {
    respond.error('PLUGIN_UNAVAILABLE', 'unknown item');
    return;
  }
  return Promise.all([readPrinters(), prefers12h()]).then(function (results) {
    var printers = results[0];
    var now = Math.floor(Date.now() / 1000);
    var instances;
    if (request.item === 'printer') {
      instances = printers.map(function (p) {
        return { instanceId: String(p.uid), properties: properties(p, now, results[1]) };
      });
    } else {
      var next = nextPrint(printers, now);
      instances = next ? [{ instanceId: 'next', properties: properties(next, now, results[1]) }] : [];
    }
    respond.data({ validUntilMs: Date.now() + REFRESH_MS, instances: instances });
  });
});
