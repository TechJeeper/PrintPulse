// Reads printers from the user's connections. Shared by the app's phone side
// (index.js) and the widget plugin (src/plugin), which each keep a `state`:
//
//   cfg       settings and connections (store.load())
//   status    source id -> { ok, text, at, devices }, for the settings page
//   lastGood  source id -> { at, printers }, shown while a printer is unreachable
//   fresh     source id -> time of last successful fetch (ms)
//   readOnly  set by the plugin: never sign in or change what the app stored

var m = require('./model');
var store = require('./store');

var DRIVERS = {
  klipper: require('./klipper'),
  prusa: require('./prusa'),
  bambu: require('./bambu'),
  demo: require('./demo')
};

var DEMO_SOURCE = { id: 'demo', type: 'demo', name: 'Demo' };
var SOURCE_TIMEOUT = 30000;
var STALE_LIMIT = 12 * 3600;  // show last known data this long when unreachable

function find(cfg, id) {
  if (id === DEMO_SOURCE.id) return DEMO_SOURCE;
  for (var i = 0; i < cfg.sources.length; i++) {
    if (cfg.sources[i].id === id) return cfg.sources[i];
  }
  return null;
}

function active(cfg) {
  var list = cfg.sources.slice();
  if (cfg.settings.demo) list.push(DEMO_SOURCE);
  return list;
}

// Lets a driver persist things it learns (e.g. a Bambu access token).
function contextFor(state, src) {
  if (state.readOnly) {
    return { readOnly: true, update: function () {}, setDevices: function () {} };
  }
  return {
    update: function (patch) {
      var targets = [src];
      var current = find(state.cfg, src.id);
      if (current && current !== src) targets.push(current);
      targets.forEach(function (t) {
        for (var k in patch) {
          if (k !== 'secrets') t[k] = patch[k];
        }
        if (patch.secrets) {
          t.secrets = t.secrets || {};
          for (var s in patch.secrets) {
            if (patch.secrets[s] === null) {
              delete t.secrets[s];
            } else {
              t.secrets[s] = patch.secrets[s];
            }
          }
        }
      });
      store.save(state.cfg);
    },
    setDevices: function (devices) {
      state.status[src.id] = state.status[src.id] || {};
      state.status[src.id].devices = devices;
    }
  };
}

function defaultName(src) {
  if (src.type === 'bambu') return src.mode === 'bridge' ? 'Bambu bridge' : 'Bambu Lab';
  return src.type === 'prusa' ? 'Prusa' : 'Klipper';
}

function summary(printers) {
  if (!printers.length) return 'Connected, no printers';
  return printers.map(function (p) {
    return (printers.length > 1 ? p.name + ': ' : '') + m.describe(p);
  }).join(' · ');
}

// Signing in to Bambu can email the user a code, so only the app may start it.
function needsSignIn(src) {
  return src.type === 'bambu' && src.mode !== 'bridge' && !(src.secrets && src.secrets.token);
}

// cb(printers), always: failures become a stale or offline printer.
// opts: manual (user asked), fresh (skip the cache), timeout (ms)
function fetch(state, src, opts, cb) {
  var driver = DRIVERS[src.type];
  var now = Date.now();
  var min = typeof driver.minInterval === 'function' ? driver.minInterval(src) : driver.minInterval;
  if (opts.manual) min = Math.min(min, 20);
  var good = state.lastGood[src.id];
  if (!opts.fresh && good && state.fresh[src.id] && now - state.fresh[src.id] < min * 1000) {
    return cb(good.printers);
  }

  var done = false;
  var guard = m.after(opts.timeout || SOURCE_TIMEOUT, function () {
    finish(new Error('Timed out'));
  });

  function finish(err, printers) {
    if (done) return;
    done = true;
    guard.cancel();
    var stamp = Math.floor(Date.now() / 1000);
    var prev = state.status[src.id] || {};

    if (!err) {
      printers.forEach(function (p) {
        if (!p.stamp) p.stamp = stamp;
        if (!p.uid) p.uid = m.hash(src.id);
        p.srcId = src.id;
      });
      state.fresh[src.id] = Date.now();
      state.lastGood[src.id] = { at: stamp, printers: printers };
      state.status[src.id] = { ok: true, text: summary(printers), at: Date.now(), devices: prev.devices };
      return cb(printers);
    }

    state.status[src.id] = { ok: false, text: err.message, at: Date.now(), devices: prev.devices };
    if (!err.setup && good && good.printers.length && stamp - good.at < STALE_LIMIT) {
      cb(good.printers.map(function (p) {
        var copy = m.printer(p);
        copy.flags |= m.FLAG.STALE;
        copy.srcId = p.srcId || src.id;
        copy.deviceId = p.deviceId;
        return copy;
      }));
      return;
    }
    cb([m.printer({
      uid: m.hash(src.id),
      name: src.name || defaultName(src),
      kind: m.KIND[src.type] || 0,
      state: err.setup ? m.STATE.ATTENTION : m.STATE.OFFLINE,
      message: err.message,
      stamp: stamp
    })]);
  }

  if (state.readOnly && needsSignIn(src)) {
    return finish(m.setupError('Open PrintPulse to sign in'));
  }
  try {
    driver.fetch(src, finish, contextFor(state, src));
  } catch (e) {
    console.log('PrintPulse: ' + src.type + ' failed: ' + e);
    finish(new Error('Unexpected reply'));
  }
}

// Every active connection at once; cb(printers) in the order they were added.
function fetchAll(state, opts, cb) {
  var list = active(state.cfg);
  var results = [];
  var pending = list.length;
  if (!pending) return cb([]);
  list.forEach(function (src, i) {
    fetch(state, src, opts, function (printers) {
      results[i] = printers;
      if (--pending === 0) cb([].concat.apply([], results));
    });
  });
}

module.exports = {
  DRIVERS: DRIVERS,
  find: find,
  fetchAll: fetchAll
};
