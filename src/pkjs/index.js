// PrintPulse phone side: polls each configured printer, normalises the data
// and streams it to the watch over AppMessage. Also serves the settings page.

var keys = require('message_keys');
var m = require('./model');
var store = require('./store');
var sources = require('./sources');
var camera = require('./camera');
var version = require('./version');
var configPage = require('./config_page');

var state = { cfg: null, status: {}, lastGood: {}, fresh: {} };  // see sources.js
var lastSent = [];     // watch slot -> signature of what it holds
var live = [];         // last published printers (keeps srcId/deviceId for actions)
var updateInfo = null; // { version, url, message } when a newer release exists
var pollTimer = null;
var polling = false;
var pollAgain = null;
var acting = false;
var queue = [];
var sending = false;

var CAMERA_CHUNK = 3800;  // fits the watch's inbox, see CAMERA_INBOX in src/c/comm.c
var viewing = null;       // Seq of the camera request the watch is waiting for

var ACTION_NAME = {};
ACTION_NAME[m.ACTION.PAUSE] = 'pause';
ACTION_NAME[m.ACTION.RESUME] = 'resume';
ACTION_NAME[m.ACTION.STOP] = 'stop';

// ---- AppMessage queue ----------------------------------------------------

function send(dict, onFail) {
  queue.push({ dict: dict, tries: 0, onFail: onFail });
  pump();
}

// Drops camera messages still waiting; the one being sent can't be recalled.
function dropPicture() {
  queue = queue.filter(function (item, i) {
    return (i === 0 && sending) || item.dict.Seq === undefined;
  });
}

function pump() {
  if (sending || !queue.length) return;
  sending = true;
  var item = queue[0];
  Pebble.sendAppMessage(item.dict, function () {
    queue.shift();
    sending = false;
    pump();
  }, function () {
    sending = false;
    item.tries += 1;
    if (item.tries >= 3) {
      queue.shift();
      if (item.onFail) item.onFail();
    }
    setTimeout(pump, 300 * item.tries);
  });
}

function toDict(p, index, count) {
  return {
    Cmd: m.CMD.PRINTER,
    Index: index,
    Count: count,
    Uid: p.uid,
    Name: m.clip(p.name, m.NAME_MAX),
    Kind: p.kind,
    State: p.state,
    Flags: p.flags,
    Progress: p.progress,
    TimeLeft: p.timeLeft,
    Elapsed: p.elapsed,
    Stamp: p.stamp,
    File: m.clip(p.file, m.TEXT_MAX),
    Message: m.clip(p.message, m.TEXT_MAX),
    Nozzle: p.nozzle,
    NozzleTarget: p.nozzleTarget,
    Bed: p.bed,
    BedTarget: p.bedTarget,
    Layer: p.layer,
    LayerTotal: p.layerTotal
  };
}

// The stamp alone changing doesn't need a resend: the watch only uses it to
// count down, and time left changes whenever that matters.
function signature(dict) {
  var copy = {};
  for (var k in dict) {
    if (k !== 'Stamp') copy[k] = dict[k];
  }
  return JSON.stringify(copy);
}

function sendSettings() {
  var s = state.cfg.settings;
  send({
    Cmd: m.CMD.SETTINGS,
    Theme: s.theme,
    VibeOnDone: s.vibe ? 1 : 0,
    WakeOnDone: s.wake ? 1 : 0,
    Interval: s.interval
  });
}

// ---- polling -------------------------------------------------------------

function publish(printers) {
  printers = printers.slice(0, m.MAX_PRINTERS);
  live = printers;
  printers.forEach(function (p, i) {
    var dict = toDict(p, i, printers.length);
    var sig = signature(dict);
    if (lastSent[i] === sig) return;
    lastSent[i] = sig;
    send(dict, function () {
      lastSent[i] = null;  // dropped, resend next time
    });
  });
  lastSent.length = printers.length;
  send({ Cmd: m.CMD.SYNC_DONE, Count: printers.length });
}

function notice(text) {
  send({ Cmd: m.CMD.NOTICE, Message: m.clip(text, m.TEXT_MAX) });
}

function handleAction(index, actionCode) {
  var action = ACTION_NAME[actionCode];
  if (!action) return;
  if (acting) {
    notice('Busy, try again');
    return;
  }
  var p = live[index];
  if (!p) {
    notice('Printer gone');
    return;
  }
  var src = sources.find(state.cfg, p.srcId);
  var driver = src && sources.DRIVERS[src.type];
  if (!driver || typeof driver.control !== 'function') {
    notice("Can't control this printer");
    return;
  }
  acting = true;
  driver.control(src, { deviceId: p.deviceId }, action, function (err) {
    acting = false;
    if (err) {
      notice(err.message || 'Action failed');
      return;
    }
    notice(action === 'stop' ? 'Stopping' : action === 'pause' ? 'Paused' : 'Resumed');
    lastSent = [];
    poll({ manual: true, fresh: true });
  });
}

// The watch asks for one picture at a time and stops listening to older ones, so
// a new request (or index -1, when it leaves the camera) cancels the last.
function handleCamera(index, cameraIndex, width, height, seq) {
  dropPicture();
  viewing = index < 0 ? null : seq;
  if (viewing === null) return;

  function failed(message) {
    send({ Cmd: m.CMD.CAMERA_ERROR, Seq: seq, Message: m.clip(message, m.TEXT_MAX) });
  }
  if (!live[index]) return failed('Printer gone');
  camera.capture(state.cfg, live[index], cameraIndex, width, height, function (err, shot) {
    if (viewing !== seq) return;
    if (err) return failed(err.message || 'No picture');
    var lost = function () {
      if (viewing !== seq) return;
      dropPicture();
      failed('Connection lost');
    };
    send({
      Cmd: m.CMD.CAMERA_HEAD, Seq: seq, Camera: shot.index, Count: shot.count,
      Width: shot.width, Height: shot.height, Palette: shot.palette
    }, lost);
    for (var at = 0; at < shot.data.length; at += CAMERA_CHUNK) {
      send({
        Cmd: m.CMD.CAMERA_DATA, Seq: seq, Offset: at,
        Data: Array.prototype.slice.call(shot.data.subarray(at, at + CAMERA_CHUNK))
      }, lost);
    }
  });
}

function poll(opts) {
  opts = opts || {};
  if (polling) {
    pollAgain = opts;  // e.g. settings saved mid-poll
    return;
  }
  polling = true;
  send({ Cmd: m.CMD.SYNC_BEGIN });

  sources.fetchAll(state, opts, function (printers) {
    polling = false;
    publish(printers);
    store.saveStatus(state.status);
    store.saveLastGood(state.lastGood);
    if (pollAgain) {
      var next = pollAgain;
      pollAgain = null;
      poll(next);
    }
  });
}

function schedule() {
  if (pollTimer) clearInterval(pollTimer);
  pollTimer = setInterval(function () {
    poll();
  }, state.cfg.settings.interval * 1000);
}

// ---- settings page -------------------------------------------------------

function configUrl() {
  var json = JSON.stringify(store.pageState(state.cfg, state.status, updateInfo)).replace(/</g, '\\u003c');
  var returnTo = Pebble.platform === 'pypkjs' ? '$$$RETURN_TO$$$' : 'pebblejs://close#';
  var html = configPage
    .replace('"__PRINTPULSE_STATE__"', function () { return json; })
    .replace('__RETURN_TO__', function () { return returnTo; });
  return 'data:text/html;charset=utf-8,' + encodeURIComponent(html);
}

function checkForUpdate() {
  version.check(function (info) {
    updateInfo = info;
    if (!info) return;
    if (version.toastShown() === info.version) return;
    version.markToast(info.version);
    send({
      Cmd: m.CMD.NOTICE,
      Message: m.clip('Update ' + info.version + ' available', m.TEXT_MAX)
    });
  });
}

function parseResponse(response) {
  try {
    return JSON.parse(response);
  } catch (e) {
    try {
      return JSON.parse(decodeURIComponent(response));
    } catch (e2) {
      return null;
    }
  }
}

// ---- events --------------------------------------------------------------

Pebble.addEventListener('ready', function () {
  state.cfg = store.load();
  if (state.cfg.isNew && Pebble.platform === 'pypkjs') {
    state.cfg.settings.demo = true;  // the emulator shows demo printers until set up
  }
  state.status = store.loadStatus();
  state.lastGood = store.loadLastGood();
  sendSettings();
  poll();
  schedule();
  checkForUpdate();
});

Pebble.addEventListener('appmessage', function (e) {
  var payload = e.payload || {};
  function value(name) {
    return payload[name] !== undefined ? payload[name] : payload[keys[name]];
  }
  switch (value('Cmd')) {
    case m.CMD.REFRESH:
      poll({ manual: true });
      break;
    case m.CMD.ACTION:
      handleAction(value('Index'), value('Action'));
      break;
    case m.CMD.CAMERA:
      handleCamera(value('Index'), value('Camera'), value('Width'), value('Height'), value('Seq'));
      break;
  }
});

Pebble.addEventListener('showConfiguration', function () {
  if (!state.cfg) state.cfg = store.load();
  Pebble.openURL(configUrl());
});

Pebble.addEventListener('webviewclosed', function (e) {
  var page = e && e.response ? parseResponse(e.response) : null;
  if (!page) return;
  if (page.dismissVersion) {
    version.dismiss(page.dismissVersion);
    if (updateInfo && updateInfo.version === page.dismissVersion) updateInfo = null;
  }
  if (!page.sources) return;
  state.cfg = store.applyPage(state.cfg, page);
  store.save(state.cfg);
  var kept = {};
  state.cfg.sources.forEach(function (s) {
    kept[s.id] = true;
  });
  for (var id in state.lastGood) {
    if (!kept[id]) delete state.lastGood[id];
  }
  for (var sid in state.status) {
    if (!kept[sid]) delete state.status[sid];
  }
  lastSent = [];
  sendSettings();
  poll({ fresh: true });
  schedule();
});
