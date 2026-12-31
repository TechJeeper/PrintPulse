// Generated from src/plugin/main.js and src/pkjs by wscript. Do not edit.
(function () {
var modules = {};
var loaded = {};
function require(name) {
  if (!loaded[name]) {
    loaded[name] = { exports: {} };
    modules[name](loaded[name], loaded[name].exports, require);
  }
  return loaded[name].exports;
}
modules['./model'] = function (module, exports, require) {
// Shared constants and helpers. Enums must match src/c/model.h and src/c/comm.h.

var KIND = { klipper: 0, bambu: 1, prusa: 2 };

var STATE = {
  UNKNOWN: 0,
  OFFLINE: 1,
  IDLE: 2,
  PREPARING: 3,
  PRINTING: 4,
  PAUSED: 5,
  ATTENTION: 6,
  COMPLETE: 7,
  CANCELLED: 8,
  ERROR: 9
};

var STATE_LABEL = ['Waiting', 'Offline', 'Ready', 'Preparing', 'Printing', 'Paused',
  'Needs attention', 'Complete', 'Cancelled', 'Error'];

var FLAG = { ESTIMATED: 1, STALE: 2, CAMERA: 4 };

var CMD = {
  SYNC_BEGIN: 1, PRINTER: 2, SYNC_DONE: 3, SETTINGS: 4, REFRESH: 5, NOTICE: 6, ACTION: 7,
  CAMERA: 8, CAMERA_HEAD: 9, CAMERA_DATA: 10, CAMERA_ERROR: 11
};
var ACTION = { PAUSE: 1, RESUME: 2, STOP: 3 };

var TEMP_NONE = -999;
var MAX_PRINTERS = 8;
var NAME_MAX = 23;
var TEXT_MAX = 47;

function printer(fields) {
  var p = {
    uid: 0,
    name: '',
    kind: KIND.klipper,
    state: STATE.UNKNOWN,
    flags: 0,
    progress: -1,       // 0..1000
    timeLeft: -1,       // seconds
    elapsed: -1,        // seconds
    file: '',
    message: '',
    nozzle: TEMP_NONE,
    nozzleTarget: 0,
    bed: TEMP_NONE,
    bedTarget: 0,
    layer: -1,
    layerTotal: -1,
    stamp: 0
  };
  for (var k in fields) {
    if (fields.hasOwnProperty(k)) p[k] = fields[k];
  }
  return p;
}

function num(v) {
  var n = typeof v === 'string' ? parseFloat(v) : v;
  return typeof n === 'number' && isFinite(n) ? n : null;
}

function temp(v) {
  var n = num(v);
  return n === null ? TEMP_NONE : Math.round(n);
}

function seconds(v) {
  var n = num(v);
  return n === null || n < 0 ? -1 : Math.round(n);
}

function permille(fraction) {
  var n = num(fraction);
  if (n === null) return -1;
  return Math.max(0, Math.min(1000, Math.round(n * 1000)));
}

// "gcodes/parts/Voron_Benchy_0.2mm_PLA.gcode" -> "Voron_Benchy_0.2mm_PLA"
function cleanFileName(path) {
  if (!path) return '';
  var name = String(path).split('/').pop();
  return name.replace(/\.(gcode\.3mf|bgcode|gcode|gco|g|3mf)$/i, '');
}

function firstLine(text) {
  return text ? String(text).split('\n')[0].trim() : '';
}

// Accepts "192.168.1.5", "voron.local:7125" or a full URL.
function baseUrl(host) {
  var h = String(host || '').trim().replace(/\/+$/, '');
  if (!/^[a-z]+:\/\//i.test(h)) h = 'http://' + h;
  return h;
}

function hasPort(host) {
  return /^([a-z]+:\/\/)?(\[[^\]]+\]|[^\/:]+):\d+/i.test(String(host || '').trim());
}

// Stable 31-bit id so the watch can follow a printer across list changes.
function hash(text) {
  var h = 5381;
  for (var i = 0; i < text.length; i++) {
    h = ((h << 5) + h + text.charCodeAt(i)) | 0;
  }
  return (h & 0x7fffffff) || 1;
}

function utf8Length(text) {
  return unescape(encodeURIComponent(text)).length;
}

// Shorten to fit the watch's fixed-size UTF-8 buffers without splitting a
// character.
function clip(text, maxBytes) {
  text = text ? String(text) : '';
  if (utf8Length(text) <= maxBytes) return text;
  while (text.length && utf8Length(text) + 3 > maxBytes) {
    text = text.slice(0, -1);
    var last = text.charCodeAt(text.length - 1);
    if (last >= 0xd800 && last <= 0xdbff) text = text.slice(0, -1);
  }
  return text + '…';
}

// An error the user fixes in settings (sign-in, password, API key).
function setupError(message) {
  var e = new Error(message);
  e.setup = true;
  return e;
}

// setTimeout that copes with sandboxes that don't have one (plugins aren't
// promised timers); there the caller simply goes without a deadline.
function after(ms, fn) {
  var id = typeof setTimeout === 'function' ? setTimeout(fn, ms) : null;
  return {
    cancel: function () {
      if (id !== null) clearTimeout(id);
    }
  };
}

function describe(p) {
  var label = STATE_LABEL[p.state] || 'Waiting';
  if (p.progress >= 0 && (p.state === STATE.PRINTING || p.state === STATE.PAUSED)) {
    return label + ' ' + Math.round(p.progress / 10) + '%';
  }
  return label;
}

module.exports = {
  KIND: KIND,
  STATE: STATE,
  STATE_LABEL: STATE_LABEL,
  FLAG: FLAG,
  CMD: CMD,
  ACTION: ACTION,
  TEMP_NONE: TEMP_NONE,
  MAX_PRINTERS: MAX_PRINTERS,
  NAME_MAX: NAME_MAX,
  TEXT_MAX: TEXT_MAX,
  printer: printer,
  num: num,
  temp: temp,
  seconds: seconds,
  permille: permille,
  cleanFileName: cleanFileName,
  firstLine: firstLine,
  baseUrl: baseUrl,
  hasPort: hasPort,
  hash: hash,
  clip: clip,
  setupError: setupError,
  after: after,
  describe: describe
};
};
modules['./md5'] = function (module, exports, require) {
// Small MD5 (RFC 1321) for HTTP digest auth (PrusaLink). Returns lowercase hex.

var S = [7, 12, 17, 22, 5, 9, 14, 20, 4, 11, 16, 23, 6, 10, 15, 21];
var K = [
  0xd76aa478, 0xe8c7b756, 0x242070db, 0xc1bdceee, 0xf57c0faf, 0x4787c62a, 0xa8304613, 0xfd469501,
  0x698098d8, 0x8b44f7af, 0xffff5bb1, 0x895cd7be, 0x6b901122, 0xfd987193, 0xa679438e, 0x49b40821,
  0xf61e2562, 0xc040b340, 0x265e5a51, 0xe9b6c7aa, 0xd62f105d, 0x02441453, 0xd8a1e681, 0xe7d3fbc8,
  0x21e1cde6, 0xc33707d6, 0xf4d50d87, 0x455a14ed, 0xa9e3e905, 0xfcefa3f8, 0x676f02d9, 0x8d2a4c8a,
  0xfffa3942, 0x8771f681, 0x6d9d6122, 0xfde5380c, 0xa4beea44, 0x4bdecfa9, 0xf6bb4b60, 0xbebfbc70,
  0x289b7ec6, 0xeaa127fa, 0xd4ef3085, 0x04881d05, 0xd9d4d039, 0xe6db99e5, 0x1fa27cf8, 0xc4ac5665,
  0xf4292244, 0x432aff97, 0xab9423a7, 0xfc93a039, 0x655b59c3, 0x8f0ccc92, 0xffeff47d, 0x85845dd1,
  0x6fa87e4f, 0xfe2ce6e0, 0xa3014314, 0x4e0811a1, 0xf7537e82, 0xbd3af235, 0x2ad7d2bb, 0xeb86d391
];

function utf8(text) {
  return unescape(encodeURIComponent(text));
}

function md5(text) {
  var str = utf8(String(text));
  var n = str.length;
  var words = [];
  var i;
  for (i = 0; i < n; i++) {
    words[i >> 2] |= str.charCodeAt(i) << ((i % 4) * 8);
  }
  words[n >> 2] |= 0x80 << ((n % 4) * 8);
  var total = (((n + 8) >> 6) + 1) * 16;
  for (i = 0; i < total; i++) {
    words[i] = words[i] | 0;
  }
  words[total - 2] = n * 8;

  var a0 = 0x67452301, b0 = 0xefcdab89, c0 = 0x98badcfe, d0 = 0x10325476;
  for (var chunk = 0; chunk < total; chunk += 16) {
    var a = a0, b = b0, c = c0, d = d0;
    for (i = 0; i < 64; i++) {
      var f, g;
      if (i < 16) {
        f = (b & c) | (~b & d);
        g = i;
      } else if (i < 32) {
        f = (d & b) | (~d & c);
        g = (5 * i + 1) % 16;
      } else if (i < 48) {
        f = b ^ c ^ d;
        g = (3 * i + 5) % 16;
      } else {
        f = c ^ (b | ~d);
        g = (7 * i) % 16;
      }
      var tmp = d;
      d = c;
      c = b;
      var x = (a + f + K[i] + words[chunk + g]) | 0;
      var s = S[(i >> 4) * 4 + (i % 4)];
      b = (b + ((x << s) | (x >>> (32 - s)))) | 0;
      a = tmp;
    }
    a0 = (a0 + a) | 0;
    b0 = (b0 + b) | 0;
    c0 = (c0 + c) | 0;
    d0 = (d0 + d) | 0;
  }

  var out = '';
  var parts = [a0, b0, c0, d0];
  for (i = 0; i < 4; i++) {
    for (var j = 0; j < 4; j++) {
      var byte = (parts[i] >>> (j * 8)) & 0xff;
      out += (byte < 16 ? '0' : '') + byte.toString(16);
    }
  }
  return out;
}

module.exports = md5;
};
modules['./http'] = function (module, exports, require) {
// HTTP helper: timeouts, JSON, and HTTP digest auth (PrusaLink). Uses
// XMLHttpRequest in the app and fetch in the widget plugin, which has no XHR.

var md5 = require('./md5');
var m = require('./model');

var DEFAULT_TIMEOUT = 8000;
var challenges = {};  // origin -> last digest challenge

function originOf(url) {
  var m = /^([a-z]+:\/\/[^\/]+)/i.exec(url);
  return m ? m[1].toLowerCase() : url;
}

function pathOf(url) {
  return url.replace(/^[a-z]+:\/\/[^\/]+/i, '') || '/';
}

function reply(status, text, getHeader) {
  return {
    status: status,
    text: text || '',
    header: function (name) {
      try {
        return getHeader(name);
      } catch (e) {
        return null;
      }
    },
    json: function () {
      try {
        return JSON.parse(text);
      } catch (e) {
        return null;
      }
    }
  };
}

function bodyText(body) {
  if (body === undefined || body === null) return null;
  return typeof body === 'string' ? body : JSON.stringify(body);
}

// A failed binary request still answers with a short text or JSON explanation.
function errorText(bytes) {
  return bytes.length > 2000 ? '' : String.fromCharCode.apply(null, bytes);
}

function sendWithFetch(opts, authorization, cb) {
  var finished = false;
  var timer = m.after(opts.timeout || DEFAULT_TIMEOUT, function () {
    finish(new Error('Timed out'));
  });
  function finish(err, res) {
    if (finished) return;
    finished = true;
    timer.cancel();
    cb(err, res);
  }

  var headers = {};
  for (var name in opts.headers || {}) {
    if (opts.headers[name] !== undefined && opts.headers[name] !== '') headers[name] = opts.headers[name];
  }
  if (authorization) headers.Authorization = authorization;
  var options = { method: opts.method || 'GET', headers: headers };
  var body = bodyText(opts.body);
  if (body !== null) options.body = body;

  fetch(opts.url, options).then(function (res) {
    return res.text().then(function (text) {
      finish(null, reply(res.status, text, function (header) { return res.headers.get(header); }));
    });
  }).catch(function (e) {
    finish(new Error(e && e.name === 'NotAllowedError' ? 'Allow access in Pebble app' : "Can't connect"));
  });
}

function send(opts, authorization, cb) {
  if (typeof XMLHttpRequest === 'undefined') return sendWithFetch(opts, authorization, cb);
  var xhr = new XMLHttpRequest();
  var finished = false;
  var timer = setTimeout(function () {
    if (finished) return;
    finished = true;
    try {
      xhr.abort();
    } catch (e) {}
    cb(new Error('Timed out'));
  }, opts.timeout || DEFAULT_TIMEOUT);

  xhr.onreadystatechange = function () {
    if (xhr.readyState !== 4 || finished) return;
    finished = true;
    clearTimeout(timer);
    if (xhr.status === 0) {
      cb(new Error("Can't connect"));
    } else {
      var bytes = opts.binary ? new Uint8Array(xhr.response || 0) : null;
      var res = reply(xhr.status, bytes ? errorText(bytes) : xhr.responseText, function (name) {
        return xhr.getResponseHeader(name);
      });
      res.bytes = bytes;
      cb(null, res);
    }
  };

  try {
    xhr.open(opts.method || 'GET', opts.url, true);
    if (opts.binary) xhr.responseType = 'arraybuffer';
    var headers = opts.headers || {};
    for (var name in headers) {
      if (headers.hasOwnProperty(name) && headers[name] !== undefined && headers[name] !== '') {
        try {
          xhr.setRequestHeader(name, headers[name]);
        } catch (e) {
          // Some runtimes refuse headers like User-Agent; carry on without them.
        }
      }
    }
    if (authorization) xhr.setRequestHeader('Authorization', authorization);
    xhr.send(bodyText(opts.body));
  } catch (e) {
    if (!finished) {
      finished = true;
      clearTimeout(timer);
      cb(new Error("Can't connect"));
    }
  }
}

function parseChallenge(header) {
  if (!header || !/^\s*digest\s/i.test(header)) return null;
  var out = { nc: 0 };
  var re = /(\w+)=("([^"]*)"|[^,\s]*)/g;
  var m;
  while ((m = re.exec(header))) {
    out[m[1].toLowerCase()] = m[3] !== undefined ? m[3] : m[2];
  }
  return out.nonce ? out : null;
}

function digestHeader(opts, ch) {
  var user = opts.digest.user;
  var method = opts.method || 'GET';
  var uri = pathOf(opts.url);
  var ha1 = md5(user + ':' + ch.realm + ':' + opts.digest.pass);
  var ha2 = md5(method + ':' + uri);
  var parts = [
    'username="' + user + '"',
    'realm="' + ch.realm + '"',
    'nonce="' + ch.nonce + '"',
    'uri="' + uri + '"'
  ];
  var response;
  if (ch.qop && /(^|,)\s*auth\s*(,|$)/.test(ch.qop)) {
    ch.nc += 1;
    var nc = ('0000000' + ch.nc.toString(16)).slice(-8);
    var cnonce = md5(String(Math.random()) + Date.now()).slice(0, 16);
    response = md5(ha1 + ':' + ch.nonce + ':' + nc + ':' + cnonce + ':auth:' + ha2);
    parts.push('qop=auth', 'nc=' + nc, 'cnonce="' + cnonce + '"');
  } else {
    response = md5(ha1 + ':' + ch.nonce + ':' + ha2);
  }
  parts.push('response="' + response + '"');
  if (ch.opaque) parts.push('opaque="' + ch.opaque + '"');
  if (ch.algorithm) parts.push('algorithm=' + ch.algorithm);
  return 'Digest ' + parts.join(', ');
}

// opts: { url, method, headers, body, timeout, digest: { user, pass } }
// cb(err, res) where res has status, text, json(), header(name)
function request(opts, cb) {
  if (!opts.digest) {
    send(opts, null, cb);
    return;
  }
  var origin = originOf(opts.url);
  var known = challenges[origin];
  send(opts, known ? digestHeader(opts, known) : null, function (err, res) {
    if (err || res.status !== 401) {
      cb(err, res);
      return;
    }
    var fresh = parseChallenge(res.header('WWW-Authenticate'));
    // Same nonce rejected twice means the password itself is wrong.
    if (!fresh || (known && known.nonce === fresh.nonce && !/true/i.test(fresh.stale || ''))) {
      cb(null, res);
      return;
    }
    challenges[origin] = fresh;
    send(opts, digestHeader(opts, fresh), cb);
  });
}

function getJson(opts, cb) {
  request(opts, function (err, res) {
    if (err) return cb(err);
    if (res.status === 401 || res.status === 403) return cb(httpError(res), null, res);
    if (res.status < 200 || res.status >= 300) return cb(httpError(res), null, res);
    var data = res.json();
    if (data === null && res.status !== 204) return cb(new Error('Unexpected reply'), null, res);
    cb(null, data, res);
  });
}

// cb(err, bytes) for pictures. The server's own { "error": ... } wins over "HTTP 502".
function getBytes(opts, cb) {
  opts.binary = true;
  request(opts, function (err, res) {
    if (err) return cb(err);
    if (res.status >= 200 && res.status < 300) return cb(null, res.bytes);
    var said = res.json();
    var failure = httpError(res);
    if (said && typeof said.error === 'string') failure.message = said.error;
    cb(failure);
  });
}

function httpError(res) {
  var e = new Error(res.status === 401 || res.status === 403 ? 'Access denied' : 'HTTP ' + res.status);
  e.status = res.status;
  return e;
}

module.exports = {
  request: request,
  getJson: getJson,
  getBytes: getBytes,
  httpError: httpError,
  _parseChallenge: parseChallenge,
  _digestHeader: digestHeader
};
};
modules['./store'] = function (module, exports, require) {
// Settings and printer connections, kept in the phone app's localStorage.
// Secrets (API keys, passwords, tokens) never go back into the settings page;
// the page only learns whether one is saved.

var CONFIG_KEY = 'printpulse.config';
var STATUS_KEY = 'printpulse.status';
var LASTGOOD_KEY = 'printpulse.lastgood';
var SECRET_FIELDS = ['apiKey', 'password', 'token', 'code'];
var TYPES = ['klipper', 'prusa', 'bambu'];
var MAX_SOURCES = 8;

var DEFAULT_SETTINGS = { interval: 30, theme: 0, vibe: true, wake: true, demo: false };

function read(key) {
  try {
    var raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch (e) {
    return null;
  }
}

function write(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch (e) {}
}

function withDefaults(settings) {
  var out = {};
  for (var k in DEFAULT_SETTINGS) {
    out[k] = settings && settings[k] !== undefined ? settings[k] : DEFAULT_SETTINGS[k];
  }
  out.interval = Math.max(15, Math.min(300, parseInt(out.interval, 10) || 30));
  out.theme = out.theme === 1 ? 1 : 0;
  out.vibe = !!out.vibe;
  out.wake = !!out.wake;
  out.demo = !!out.demo;
  return out;
}

function load() {
  var saved = read(CONFIG_KEY);
  return {
    isNew: !saved,
    settings: withDefaults(saved && saved.settings),
    sources: (saved && saved.sources) || []
  };
}

function save(cfg) {
  write(CONFIG_KEY, { settings: cfg.settings, sources: cfg.sources });
}

function loadStatus() {
  return read(STATUS_KEY) || {};
}

function saveStatus(status) {
  write(STATUS_KEY, status);
}

// Last successful reading per connection. The widget plugin shares it.
function loadLastGood() {
  return read(LASTGOOD_KEY) || {};
}

function saveLastGood(lastGood) {
  write(LASTGOOD_KEY, lastGood);
}

function text(value, max) {
  return value === undefined || value === null ? '' : String(value).trim().slice(0, max || 200);
}

// Merge what the settings page sent back into the stored config.
function applyPage(cfg, page) {
  var previous = {};
  cfg.sources.forEach(function (s) {
    previous[s.id] = s;
  });

  var sources = [];
  (page.sources || []).forEach(function (ps) {
    if (!ps || TYPES.indexOf(ps.type) < 0 || sources.length >= MAX_SOURCES) return;
    var prev = previous[ps.id] || {};
    var secrets = {};
    var k;
    for (k in prev.secrets || {}) secrets[k] = prev.secrets[k];
    (ps.clear || []).forEach(function (field) {
      delete secrets[field];
    });
    var given = ps.secrets || {};
    SECRET_FIELDS.forEach(function (field) {
      if (given[field]) secrets[field] = text(given[field], 4000);
    });

    var src = {
      id: text(ps.id, 40) || 's' + Date.now().toString(36) + sources.length,
      type: ps.type,
      mode: ps.type === 'bambu' && ps.mode === 'bridge' ? 'bridge' : (ps.type === 'bambu' ? 'cloud' : ''),
      name: text(ps.name, 40),
      host: text(ps.host),
      user: text(ps.user, 60),
      email: text(ps.email, 120),
      region: ps.region === 'china' ? 'china' : 'global',
      hidden: (ps.hidden || []).map(String),
      needsCode: !!prev.needsCode,
      secrets: secrets
    };

    var accountChanged = prev.id && (prev.email !== src.email || prev.region !== src.region || prev.mode !== src.mode);
    if (src.type === 'bambu' && src.mode === 'cloud' && !given.token &&
        (given.password || given.code || accountChanged)) {
      delete secrets.token;  // signing in again
    }
    if (accountChanged && !given.code) {
      src.needsCode = false;
    }
    sources.push(src);
  });

  return { isNew: false, settings: withDefaults(page.settings), sources: sources };
}

function pageState(cfg, status, update) {
  return {
    settings: cfg.settings,
    sources: cfg.sources.map(function (s) {
      var secrets = s.secrets || {};
      return {
        id: s.id,
        type: s.type,
        mode: s.mode,
        name: s.name,
        host: s.host,
        user: s.user,
        email: s.email,
        region: s.region,
        hidden: s.hidden || [],
        needsCode: !!s.needsCode,
        has: { apiKey: !!secrets.apiKey, password: !!secrets.password, token: !!secrets.token }
      };
    }),
    status: status,
    update: update || null
  };
}

module.exports = {
  load: load,
  save: save,
  loadStatus: loadStatus,
  saveStatus: saveStatus,
  loadLastGood: loadLastGood,
  saveLastGood: saveLastGood,
  applyPage: applyPage,
  pageState: pageState
};
};
modules['./klipper'] = function (module, exports, require) {
// Klipper via the Moonraker API (also what Mainsail and Fluidd talk to).
// https://moonraker.readthedocs.io/en/latest/web_api/

var http = require('./http');
var m = require('./model');

var QUERY = '/printer/objects/query?webhooks&print_stats&virtual_sdcard&display_status&extruder&heater_bed';

var runtime = {};  // source id -> { base, metaFile, meta, cameras }

function headers(src) {
  return src.secrets && src.secrets.apiKey ? { 'X-Api-Key': src.secrets.apiKey } : {};
}

// Mainsail/Fluidd proxy Moonraker on port 80; plain Moonraker listens on 7125.
function candidates(src) {
  var base = m.baseUrl(src.host);
  return m.hasPort(src.host) ? [base] : [base, base + ':7125'];
}

function query(src, cb) {
  var state = runtime[src.id] || (runtime[src.id] = {});
  var bases = state.base ? [state.base] : candidates(src);
  var firstError = null;
  (function next(i) {
    if (i >= bases.length) {
      state.base = null;
      cb(firstError);
      return;
    }
    http.getJson({ url: bases[i] + QUERY, headers: headers(src) }, function (err, data) {
      if (!err && data && data.result && data.result.status) {
        state.base = bases[i];
        cb(null, data.result.status, state);
        return;
      }
      if (err && err.status === 401) {
        cb(m.setupError('API key needed'));
        return;
      }
      firstError = firstError || err || new Error('Not a Moonraker server');
      next(i + 1);
    });
  })(0);
}

function withMetadata(src, state, filename, cb) {
  if (!filename) return cb(null);
  if (state.metaFile === filename) return cb(state.meta);
  var url = state.base + '/server/files/metadata?filename=' + encodeURIComponent(filename);
  http.getJson({ url: url, headers: headers(src) }, function (err, data) {
    state.metaFile = filename;
    state.meta = !err && data && data.result ? data.result : null;
    cb(state.meta);
  });
}

function estimateTimeLeft(progress, printDuration, meta) {
  var slicer = meta && m.num(meta.estimated_time) ? meta.estimated_time - printDuration : null;
  var byFile = progress > 0.01 && printDuration > 0 ? printDuration / progress - printDuration : null;
  var left;
  if (slicer !== null && byFile !== null) {
    // Trust the slicer early on and the measured pace as the print goes on.
    left = slicer * (1 - progress) + byFile * progress;
  } else {
    left = slicer !== null ? slicer : byFile;
  }
  return left === null ? -1 : Math.max(0, Math.round(left));
}

var STATES = {
  standby: m.STATE.IDLE,
  printing: m.STATE.PRINTING,
  paused: m.STATE.PAUSED,
  complete: m.STATE.COMPLETE,
  cancelled: m.STATE.CANCELLED,
  error: m.STATE.ERROR
};

function parse(src, status, meta) {
  var wh = status.webhooks || {};
  var ps = status.print_stats || {};
  var vsd = status.virtual_sdcard || {};
  var ds = status.display_status || {};
  var ext = status.extruder || {};
  var bed = status.heater_bed || {};

  var p = m.printer({
    name: src.name || 'Klipper',
    kind: m.KIND.klipper,
    nozzle: m.temp(ext.temperature),
    nozzleTarget: Math.round(m.num(ext.target) || 0),
    bed: m.temp(bed.temperature),
    bedTarget: Math.round(m.num(bed.target) || 0)
  });

  if (wh.state && wh.state !== 'ready') {
    p.state = wh.state === 'startup' ? m.STATE.PREPARING : m.STATE.ERROR;
    p.message = m.firstLine(wh.state_message) || (wh.state === 'startup' ? 'Starting up' : 'Klipper ' + wh.state);
    return p;
  }

  p.state = STATES[ps.state] !== undefined ? STATES[ps.state] : m.STATE.UNKNOWN;
  p.file = m.cleanFileName(ps.filename);
  var progress = m.num(ds.progress);
  if (progress === null) progress = m.num(vsd.progress) || 0;
  var printDuration = m.num(ps.print_duration) || 0;

  if (p.state === m.STATE.PRINTING && printDuration === 0 && !(m.num(ps.filament_used) > 0)) {
    p.state = m.STATE.PREPARING;
    p.message = 'Heating up';
  }
  if (p.state === m.STATE.COMPLETE) progress = 1;
  if (p.state !== m.STATE.IDLE) {
    p.progress = m.permille(progress);
    p.elapsed = m.seconds(ps.total_duration);
  }
  if (p.state === m.STATE.PRINTING || p.state === m.STATE.PAUSED || p.state === m.STATE.PREPARING) {
    p.timeLeft = estimateTimeLeft(progress, printDuration, meta);
  }

  var info = ps.info || {};
  if (m.num(info.current_layer) !== null) p.layer = info.current_layer;
  if (m.num(info.total_layer) !== null) {
    p.layerTotal = info.total_layer;
  } else if (meta && m.num(meta.layer_count) !== null) {
    p.layerTotal = meta.layer_count;
  }
  if (p.state === m.STATE.IDLE) {
    p.layer = -1;
    p.layerTotal = -1;
  }

  if (p.state === m.STATE.ERROR) {
    p.message = m.firstLine(ps.message) || 'Print error';
  } else if (!p.message && ds.message && p.state !== m.STATE.IDLE) {
    p.message = m.firstLine(ds.message);
  }
  return p;
}

// Webcams as set up in Mainsail or Fluidd. Looked up once per session.
function withCameras(src, state, cb) {
  if (state.cameras) return cb(state.cameras);
  http.getJson({ url: state.base + '/server/webcams/list', headers: headers(src), timeout: 4000 }, function (err, data) {
    var list = (data && data.result && data.result.webcams) || [];
    var found = list.filter(function (w) {
      return w && w.enabled !== false && snapshotUrl(state.base, w);
    });
    if (!err || err.status) state.cameras = found;  // no reply at all: ask again next time
    cb(found);
  });
}

function snapshotUrl(base, webcam) {
  var url = webcam.snapshot_url || '';
  if (!url && /action=stream/.test(webcam.stream_url || '')) url = webcam.stream_url.replace('action=stream', 'action=snapshot');
  if (!url) return '';
  if (/^https?:\/\//i.test(url)) {
    // "localhost" means the printer's own computer, not the phone.
    var host = base.replace(/^[a-z]+:\/\//i, '').replace(/:\d+$/, '');
    return url.replace(/^(https?:\/\/)(localhost|127\.0\.0\.1)(?=[:\/]|$)/i, function (_, scheme) { return scheme + host; });
  }
  // Paths belong to the web interface's server, not to Moonraker's own port.
  return base.replace(/:7125$/, '') + (url.charAt(0) === '/' ? '' : '/') + url;
}

function camera(src, opts, cb) {
  query(src, function (err, status, state) {
    if (err) return cb(err);
    withCameras(src, state, function (cameras) {
      if (!cameras.length) return cb(new Error('No camera found'));
      var index = Math.max(0, opts.index) % cameras.length;
      var webcam = cameras[index];
      http.getBytes({ url: snapshotUrl(state.base, webcam), timeout: 12000 }, function (shotErr, bytes) {
        if (shotErr) return cb(shotErr.status ? new Error('Camera is not answering') : shotErr);
        cb(null, {
          bytes: bytes,
          index: index,
          count: cameras.length,
          view: { rotation: m.num(webcam.rotation) || 0, flipX: webcam.flip_horizontal, flipY: webcam.flip_vertical }
        });
      });
    });
  });
}

function fetch(src, cb, ctx) {
  query(src, function (err, status, state) {
    if (err) return cb(err);
    var ps = status.print_stats || {};
    var active = ps.state === 'printing' || ps.state === 'paused';
    var go = function (meta) {
      var p = parse(src, status, meta);
      p.uid = m.hash(src.id);
      if (ctx && ctx.readOnly) return cb(null, [p]);  // widgets have no camera view
      withCameras(src, state, function (cameras) {
        if (cameras.length) p.flags |= m.FLAG.CAMERA;
        cb(null, [p]);
      });
    };
    if (active) {
      withMetadata(src, state, ps.filename, go);
    } else {
      go(null);
    }
  });
}

var CONTROL = {
  pause: '/printer/print/pause',
  resume: '/printer/print/resume',
  stop: '/printer/print/cancel'
};

function control(src, opts, action, cb) {
  var path = CONTROL[action];
  if (!path) return cb(new Error('Unknown action'));
  query(src, function (err, status, state) {
    if (err) return cb(err);
    http.request({
      method: 'POST',
      url: state.base + path,
      headers: headers(src),
      body: {}
    }, function (reqErr, res) {
      if (reqErr) return cb(reqErr);
      if (res.status === 401 || res.status === 403) return cb(m.setupError('API key needed'));
      if (res.status < 200 || res.status >= 300) return cb(http.httpError(res));
      cb(null);
    });
  });
}

module.exports = {
  fetch: fetch,
  control: control,
  camera: camera,
  minInterval: 0,
  _parse: parse,
  _snapshotUrl: snapshotUrl
};
};
modules['./prusa'] = function (module, exports, require) {
// Prusa printers via PrusaLink (MK4/MK4S, MK3.9, XL, MINI+, CORE One, MK3S with
// PrusaLink). Uses the v1 API with digest auth, falling back to the older
// OctoPrint-style endpoints and API keys.
// https://github.com/prusa3d/Prusa-Link-Web/blob/master/spec/openapi.yaml

var http = require('./http');
var m = require('./model');

var runtime = {};  // source id -> { jobId, file }

var STATES = {
  IDLE: m.STATE.IDLE,
  READY: m.STATE.IDLE,
  BUSY: m.STATE.PREPARING,
  PRINTING: m.STATE.PRINTING,
  PAUSED: m.STATE.PAUSED,
  FINISHED: m.STATE.COMPLETE,
  STOPPED: m.STATE.CANCELLED,
  ERROR: m.STATE.ERROR,
  ATTENTION: m.STATE.ATTENTION
};

function auth(src) {
  var s = src.secrets || {};
  var opts = {};
  if (s.password) {
    opts.digest = { user: src.user || 'maker', pass: s.password };
  }
  if (s.apiKey) {
    opts.headers = { 'X-Api-Key': s.apiKey };
  }
  return opts;
}

function get(src, path, cb) {
  var opts = auth(src);
  opts.url = m.baseUrl(src.host) + path;
  http.getJson(opts, cb);
}

function req(src, method, path, body, cb) {
  var opts = auth(src);
  opts.method = method;
  opts.url = m.baseUrl(src.host) + path;
  if (body !== undefined) opts.body = body;
  http.request(opts, function (err, res) {
    if (err) return cb(err);
    if (denied({ status: res.status })) {
      return cb(m.setupError('Wrong password or key'));
    }
    if (res.status < 200 || res.status >= 300) return cb(http.httpError(res));
    cb(null);
  });
}

function denied(err) {
  return err && (err.status === 401 || err.status === 403);
}

function fileFor(src, jobId, cb) {
  var state = runtime[src.id] || (runtime[src.id] = {});
  if (jobId === undefined || jobId === null) return cb('');
  if (state.jobId === jobId) return cb(state.file);
  get(src, '/api/v1/job', function (err, job) {
    var file = !err && job && job.file ? (job.file.display_name || job.file.name || '') : '';
    state.jobId = jobId;
    state.file = m.cleanFileName(file);
    cb(state.file);
  });
}

function parseV1(src, st, file) {
  var printer = st.printer || {};
  var job = st.job || {};
  var p = m.printer({
    name: src.name || 'Prusa',
    kind: m.KIND.prusa,
    state: STATES[printer.state] !== undefined ? STATES[printer.state] : m.STATE.UNKNOWN,
    nozzle: m.temp(printer.temp_nozzle),
    nozzleTarget: Math.round(m.num(printer.target_nozzle) || 0),
    bed: m.temp(printer.temp_bed),
    bedTarget: Math.round(m.num(printer.target_bed) || 0),
    file: file
  });
  var progress = m.num(job.progress);
  if (progress !== null) p.progress = m.permille(progress / 100);
  if (p.state === m.STATE.COMPLETE) p.progress = 1000;
  p.timeLeft = m.seconds(job.time_remaining);
  p.elapsed = m.seconds(job.time_printing);
  if (p.state === m.STATE.ATTENTION) p.message = 'Check the printer';
  if (p.state === m.STATE.ERROR) p.message = 'Printer error';
  if (p.state === m.STATE.PREPARING) p.message = 'Busy';
  return p;
}

// PrusaLink 0.7 on MK3: OctoPrint-compatible /api/printer + /api/job.
function legacy(src, cb) {
  get(src, '/api/printer', function (err, pr) {
    if (err) return cb(denied(err) ? m.setupError('Wrong password or key') : err);
    get(src, '/api/job', function (err2, job) {
      job = job || {};
      var flags = (pr.state && pr.state.flags) || {};
      var temps = pr.temperature || {};
      var tool = temps.tool0 || {};
      var bed = temps.bed || {};
      var state = m.STATE.IDLE;
      if (flags.error) state = m.STATE.ERROR;
      else if (flags.paused || flags.pausing) state = m.STATE.PAUSED;
      else if (flags.printing) state = m.STATE.PRINTING;
      else if (flags.cancelling) state = m.STATE.CANCELLED;

      var progress = job.progress || {};
      var completion = m.num(progress.completion);
      var p = m.printer({
        name: src.name || 'Prusa',
        kind: m.KIND.prusa,
        state: state,
        nozzle: m.temp(tool.actual),
        nozzleTarget: Math.round(m.num(tool.target) || 0),
        bed: m.temp(bed.actual),
        bedTarget: Math.round(m.num(bed.target) || 0),
        file: m.cleanFileName(job.job && job.job.file ? (job.job.file.display || job.job.file.name) : ''),
        timeLeft: m.seconds(progress.printTimeLeft),
        elapsed: m.seconds(progress.printTime)
      });
      if (completion !== null && state !== m.STATE.IDLE) {
        p.progress = m.permille(completion > 1 ? completion / 100 : completion);
      }
      if (state === m.STATE.ERROR) p.message = (pr.state && pr.state.text) || 'Printer error';
      p.uid = m.hash(src.id);
      cb(null, [p]);
    });
  });
}

function fetch(src, cb) {
  get(src, '/api/v1/status', function (err, st) {
    if (err && err.status === 404) return legacy(src, cb);
    if (denied(err)) {
      var s = src.secrets || {};
      return cb(m.setupError(s.password || s.apiKey ? 'Wrong password' : 'Password needed'));
    }
    if (err) return cb(err);
    if (!st || !st.printer) return cb(new Error('Not a PrusaLink printer'));
    var jobId = st.job ? st.job.id : null;
    fileFor(src, jobId, function (file) {
      var p = parseV1(src, st, file);
      p.uid = m.hash(src.id);
      cb(null, [p]);
    });
  });
}

function controlLegacy(src, action, cb) {
  var command = action === 'stop' ? 'cancel' : action;
  req(src, 'POST', '/api/job', { command: command }, cb);
}

function control(src, opts, action, cb) {
  get(src, '/api/v1/status', function (err, st) {
    if (err && err.status === 404) return controlLegacy(src, action, cb);
    if (denied(err)) {
      var s = src.secrets || {};
      return cb(m.setupError(s.password || s.apiKey ? 'Wrong password' : 'Password needed'));
    }
    if (err) return cb(err);
    var jobId = st && st.job ? st.job.id : null;
    if (jobId === undefined || jobId === null) {
      return get(src, '/api/v1/job', function (jobErr, job) {
        if (jobErr && jobErr.status === 404) return controlLegacy(src, action, cb);
        if (jobErr) return cb(jobErr);
        if (!job || job.id === undefined || job.id === null) {
          return cb(new Error('No active job'));
        }
        controlV1(src, job.id, action, cb);
      });
    }
    controlV1(src, jobId, action, cb);
  });
}

function controlV1(src, jobId, action, cb) {
  if (action === 'stop') return req(src, 'DELETE', '/api/v1/job/' + jobId, undefined, cb);
  if (action === 'pause') return req(src, 'PUT', '/api/v1/job/' + jobId + '/pause', undefined, cb);
  if (action === 'resume') return req(src, 'PUT', '/api/v1/job/' + jobId + '/resume', undefined, cb);
  cb(new Error('Unknown action'));
}

module.exports = {
  fetch: fetch,
  control: control,
  minInterval: 0,
  _parseV1: parseV1
};
};
modules['./bambu'] = function (module, exports, require) {
// Bambu Lab printers, two ways:
//
//  cloud  - signs in to the Bambu Lab account and reads every printer on it
//           from the (unofficial) cloud HTTP API. Device state comes from
//           /user/bind (print_status). Job name/progress come from /user/print
//           when present; otherwise /user-service/my/tasks supplies title,
//           start time and slicer estimate (endTime ≈ startTime ⇒ in progress).
//           Live temps/layers travel over MQTT only, so progress/time may be
//           estimated and flagged; use the LAN bridge for exact numbers.
//  bridge - reads tools/bambu_bridge.py on the local network, which relays the
//           printers' own LAN MQTT reports (works in LAN-only mode, exact data).

var http = require('./http');
var m = require('./model');

var HOSTS = { global: 'https://api.bambulab.com', china: 'https://api.bambulab.cn' };
var CLIENT_HEADERS = {
  'Content-Type': 'application/json',
  'Accept': 'application/json',
  'X-BBL-Client-Type': 'slicer',
  'X-BBL-Client-Name': 'OrcaSlicer',
  'X-BBL-Client-Version': '01.09.05.51',
  'X-BBL-OS-Type': 'linux',
  'X-BBL-Language': 'en'
};
var CANCELLED_BY_USER = 50348044;  // 0x0300400C

// ---- cloud ---------------------------------------------------------------

function call(src, method, path, body, token, cb) {
  var headers = {};
  for (var k in CLIENT_HEADERS) headers[k] = CLIENT_HEADERS[k];
  if (token) headers.Authorization = 'Bearer ' + token;
  http.request({
    method: method,
    url: (HOSTS[src.region] || HOSTS.global) + path,
    headers: headers,
    body: body,
    timeout: 12000
  }, function (err, res) {
    if (err) return cb(err);
    if (res.status === 403 && /cloudflare/i.test(res.text)) {
      return cb(new Error('Bambu Cloud busy, retrying'));
    }
    cb(null, res.status, res.json() || {});
  });
}

function sendCode(src) {
  call(src, 'POST', '/v1/user-service/user/sendemail/code', { email: src.email, type: 'codeLogin' }, null,
    function () {});
}

function signIn(src, ctx, cb) {
  var s = src.secrets || {};
  if (s.token) return cb(null, s.token);
  if (!src.email) return cb(m.setupError('Sign in from settings'));

  if (s.code) {
    var code = String(s.code).replace(/\s+/g, '');
    call(src, 'POST', '/v1/user-service/user/login', { account: src.email, code: code }, null,
      function (err, status, data) {
        if (err) return cb(err);
        if (data.accessToken) {
          ctx.update({ secrets: { token: data.accessToken, code: null, password: null }, needsCode: false });
          return cb(null, data.accessToken);
        }
        ctx.update({ secrets: { code: null }, needsCode: true });
        if (data.code === 1) {
          sendCode(src);
          return cb(m.setupError('Code expired, new one sent'));
        }
        cb(m.setupError('Wrong code, try again'));
      });
    return;
  }

  if (!s.password) {
    return cb(m.setupError(src.needsCode ? 'Enter the emailed code' : 'Sign in from settings'));
  }
  call(src, 'POST', '/v1/user-service/user/login', { account: src.email, password: s.password, apiError: '' }, null,
    function (err, status, data) {
      if (err) return cb(err);
      if (data.accessToken) {
        ctx.update({ secrets: { token: data.accessToken, password: null }, needsCode: false });
        return cb(null, data.accessToken);
      }
      // The password is never kept beyond this attempt.
      if (data.loginType === 'verifyCode') {
        sendCode(src);
        ctx.update({ secrets: { password: null }, needsCode: true });
        return cb(m.setupError('Enter the emailed code'));
      }
      ctx.update({ secrets: { password: null } });
      if (data.loginType === 'tfa') return cb(m.setupError('2FA/social: paste an access token'));
      cb(m.setupError(status === 400 || status === 401 ? 'Wrong email or password' : 'Sign-in failed'));
    });
}

function cloudState(status) {
  var s = String(status || '').toUpperCase();
  if (/RUNNING|PRINTING|ACTIVE/.test(s)) return m.STATE.PRINTING;
  if (/PAUSE/.test(s)) return m.STATE.PAUSED;
  if (/PREPARE|SLICING|INIT/.test(s)) return m.STATE.PREPARING;
  if (/FINISH/.test(s)) return m.STATE.COMPLETE;
  // SUCCESS is Bambu's sticky "last job ok" / ready, not an in-progress finish screen.
  if (/SUCCESS/.test(s)) return m.STATE.IDLE;
  if (/CANCEL/.test(s)) return m.STATE.CANCELLED;
  if (/FAIL/.test(s)) return m.STATE.ERROR;
  return m.STATE.IDLE;
}

function cloudPrinter(src, d, now) {
  var reported = m.num(d.progress);
  var state = d.online ? cloudState(d.status) : m.STATE.OFFLINE;
  // Print endpoint still carrying a finished job → Complete (so the watch can buzz once).
  if (state === m.STATE.IDLE && /SUCCESS/i.test(String(d.status || '')) &&
      (d.task || (reported !== null && reported >= 100))) {
    state = m.STATE.COMPLETE;
  }
  // Job fields without a usable status still mean an active print.
  if (state === m.STATE.IDLE && d.task && reported !== null && reported > 0 && reported < 100) {
    state = m.STATE.PRINTING;
  }
  var p = m.printer({
    uid: m.hash(src.id + ':' + d.id),
    name: d.name || 'Bambu Lab',
    kind: m.KIND.bambu,
    state: state,
    file: m.cleanFileName(d.task)
  });
  p.deviceId = d.id;
  if (!d.online) {
    p.message = 'Printer is offline';
    return p;
  }
  var active = p.state === m.STATE.PRINTING || p.state === m.STATE.PAUSED || p.state === m.STATE.PREPARING;
  var start = d.start ? Date.parse(d.start) / 1000 : NaN;
  var elapsed = isFinite(start) ? Math.max(0, now - start) : null;
  var prediction = m.num(d.prediction);
  if (active) {
    if (elapsed !== null) p.elapsed = Math.round(elapsed);
    if (reported !== null && reported > 0) {
      p.progress = m.permille(reported / 100);
    } else if (prediction > 0 && elapsed !== null) {
      p.progress = m.permille(Math.min(0.99, elapsed / prediction));
      p.flags |= m.FLAG.ESTIMATED;
    }
    if (prediction > 0 && elapsed !== null) {
      p.timeLeft = Math.max(0, Math.round(prediction - elapsed));
      p.flags |= m.FLAG.ESTIMATED;
    }
  } else {
    p.file = p.state === m.STATE.IDLE ? '' : p.file;
  }
  if (p.state === m.STATE.COMPLETE) p.progress = 1000;
  if (p.state === m.STATE.ERROR) p.message = 'Print failed';
  return p;
}

// /user/print has progress and task name, but task_status is often null during a
// local/SD print. /user/bind's print_status (RUNNING/SUCCESS/…) stays accurate, so
// always merge both: bind for state, print for live job fields when present.
function mergeCloudDevices(printDevices, bindDevices) {
  var byId = {};
  var order = [];
  function ensure(id) {
    if (!byId[id]) {
      byId[id] = { id: id, name: '', online: true, status: '' };
      order.push(id);
    }
    return byId[id];
  }
  (bindDevices || []).forEach(function (d) {
    var cur = ensure(d.dev_id);
    cur.name = d.name || cur.name;
    cur.online = d.online !== false;
    cur.status = d.print_status || cur.status;
  });
  (printDevices || []).forEach(function (d) {
    var cur = ensure(d.dev_id);
    cur.name = d.dev_name || cur.name;
    if (d.dev_online !== undefined && d.dev_online !== null) {
      cur.online = d.dev_online !== false;
    }
    if (d.task_status) cur.status = d.task_status;
    // Keep prior values when print returns nulls for an active local/SD job.
    if (d.task_name) cur.task = d.task_name;
    if (d.start_time) cur.start = d.start_time;
    if (d.prediction != null && d.prediction !== '') cur.prediction = d.prediction;
    if (d.progress != null && d.progress !== '') cur.progress = d.progress;
  });
  return order.map(function (id) { return byId[id]; });
}

// In-progress tasks keep endTime within ~1 minute of startTime (Bambu placeholder).
function isActiveCloudTask(task) {
  var start = Date.parse(task && task.startTime);
  var end = Date.parse(task && task.endTime);
  return isFinite(start) && isFinite(end) && (end - start) <= 60000;
}

function needsCloudJobDetails(d) {
  if (!d || !d.online) return false;
  var s = String(d.status || '').toUpperCase();
  if (!/RUNNING|PRINTING|ACTIVE|PAUSE|PREPARE|SLICING|INIT/.test(s)) return false;
  return !d.task || !d.start || d.prediction == null || d.prediction === '';
}

// Fill gaps from /user-service/my/tasks when /user/print has no job row.
function applyCloudTasks(devices, hits) {
  var activeByDev = {};
  (hits || []).forEach(function (t) {
    if (!t || !t.deviceId || activeByDev[t.deviceId] || !isActiveCloudTask(t)) return;
    activeByDev[t.deviceId] = t;
  });
  (devices || []).forEach(function (d) {
    var t = activeByDev[d.id];
    if (!t) return;
    if (!d.task && t.title) d.task = t.title;
    if (!d.start && t.startTime) d.start = t.startTime;
    if ((d.prediction == null || d.prediction === '') && t.costTime != null) {
      d.prediction = t.costTime;
    }
  });
  return devices;
}

function listDevices(src, token, ctx, cb) {
  var unauthorized = function () {
    ctx.update({ secrets: { token: null } });
    cb(m.setupError('Sign in again in settings'));
  };
  call(src, 'GET', '/v1/iot-service/api/user/print?force=true', null, token, function (err, status, data) {
    if (err) return cb(err);
    if (status === 401) return unauthorized();
    var printDevices = (status === 200 && data && data.devices) ? data.devices : null;

    call(src, 'GET', '/v1/iot-service/api/user/bind', null, token, function (err2, status2, data2) {
      if (err2) return cb(err2);
      if (status2 === 401) return unauthorized();
      var bindDevices = (status2 === 200 && data2 && data2.devices) ? data2.devices : null;
      if (!printDevices && !bindDevices) {
        return cb(new Error('Bambu Cloud error ' + (status2 || status)));
      }
      var devices = mergeCloudDevices(printDevices, bindDevices);
      var missing = devices.some(needsCloudJobDetails);
      if (!missing) return cb(null, devices);

      call(src, 'GET', '/v1/user-service/my/tasks?limit=20', null, token, function (err3, status3, data3) {
        if (err3 || status3 === 401) {
          // Details are best-effort; status from bind is still useful.
          return cb(null, devices);
        }
        cb(null, applyCloudTasks(devices, (data3 && data3.hits) || []));
      });
    });
  });
}

function fetchCloud(src, cb, ctx) {
  signIn(src, ctx, function (err, token) {
    if (err) return cb(err);
    listDevices(src, token, ctx, function (err2, devices) {
      if (err2) return cb(err2);
      ctx.setDevices(devices.map(function (d) { return { id: d.id, name: d.name }; }));
      var now = Date.now() / 1000;
      var hidden = src.hidden || [];
      cb(null, devices.filter(function (d) {
        return hidden.indexOf(d.id) < 0;
      }).map(function (d) {
        return cloudPrinter(src, d, now);
      }));
    });
  });
}

// ---- LAN bridge ----------------------------------------------------------

function errorCode(err) {
  var hi = ('0000' + (err >>> 16).toString(16)).slice(-4);
  var lo = ('0000' + (err & 0xffff).toString(16)).slice(-4);
  return (hi + '-' + lo).toUpperCase();
}

function lanPrinter(src, d) {
  var r = d.report || {};
  var p = m.printer({
    uid: m.hash(src.id + ':' + d.id),
    name: d.name || 'Bambu Lab',
    kind: m.KIND.bambu,
    stamp: m.num(d.updated) || 0
  });
  p.deviceId = d.id;
  if (d.camera) p.flags |= m.FLAG.CAMERA;
  if (!d.online) {
    p.state = m.STATE.OFFLINE;
    p.message = d.error || 'Printer offline';
    return p;
  }
  var gs = String(r.gcode_state || '').toUpperCase();
  var err = m.num(r.print_error) || 0;
  switch (gs) {
    case 'RUNNING': p.state = m.STATE.PRINTING; break;
    case 'PREPARE':
    case 'SLICING':
    case 'INIT': p.state = m.STATE.PREPARING; break;
    case 'PAUSE': p.state = err ? m.STATE.ATTENTION : m.STATE.PAUSED; break;
    case 'FINISH': p.state = m.STATE.COMPLETE; break;
    case 'FAILED': p.state = err === CANCELLED_BY_USER ? m.STATE.CANCELLED : m.STATE.ERROR; break;
    case 'IDLE': p.state = m.STATE.IDLE; break;
    default: p.state = m.STATE.UNKNOWN;
  }
  p.nozzle = m.temp(r.nozzle_temper);
  p.nozzleTarget = Math.round(m.num(r.nozzle_target_temper) || 0);
  p.bed = m.temp(r.bed_temper);
  p.bedTarget = Math.round(m.num(r.bed_target_temper) || 0);
  if (p.state !== m.STATE.IDLE) {
    p.file = m.cleanFileName(r.subtask_name || r.gcode_file);
    var percent = m.num(r.mc_percent);
    if (percent !== null) p.progress = m.permille(percent / 100);
    if (p.state === m.STATE.COMPLETE) p.progress = 1000;
    if (m.num(r.layer_num) !== null) p.layer = r.layer_num;
    if (m.num(r.total_layer_num) > 0) p.layerTotal = r.total_layer_num;
  }
  if (p.state === m.STATE.PRINTING || p.state === m.STATE.PAUSED || p.state === m.STATE.ATTENTION ||
      p.state === m.STATE.PREPARING) {
    var minutes = m.num(r.mc_remaining_time);
    if (minutes !== null) p.timeLeft = Math.round(minutes * 60);
  }
  if (err && (p.state === m.STATE.ERROR || p.state === m.STATE.ATTENTION)) {
    p.message = 'Error ' + errorCode(err);
  }
  return p;
}

function fetchBridge(src, cb, ctx) {
  var token = src.secrets && src.secrets.token;
  http.getJson({
    url: m.baseUrl(src.host) + '/status',
    headers: token ? { 'X-Bridge-Token': token } : {}
  }, function (err, data) {
    if (err) return cb(err.status === 401 ? m.setupError('Bridge token is wrong') : err);
    var list = (data && data.printers) || [];
    ctx.setDevices(list.map(function (d) { return { id: d.id, name: d.name }; }));
    var hidden = src.hidden || [];
    cb(null, list.filter(function (d) {
      return hidden.indexOf(d.id) < 0;
    }).map(function (d) {
      return lanPrinter(src, d);
    }));
  });
}

function controlBridge(src, deviceId, action, cb) {
  if (!deviceId) return cb(new Error('Unknown printer'));
  var token = src.secrets && src.secrets.token;
  http.request({
    method: 'POST',
    url: m.baseUrl(src.host) + '/command',
    headers: token ? { 'X-Bridge-Token': token, 'Content-Type': 'application/json' }
      : { 'Content-Type': 'application/json' },
    body: { id: deviceId, command: action }
  }, function (err, res) {
    if (err) return cb(err);
    if (res.status === 401) return cb(m.setupError('Bridge token is wrong'));
    if (res.status === 404) return cb(new Error('Printer not on bridge'));
    if (res.status < 200 || res.status >= 300) {
      var data = res.json() || {};
      return cb(new Error(data.error || ('HTTP ' + res.status)));
    }
    cb(null);
  });
}

// Only the bridge can reach Bambu cameras: the printers don't offer pictures over
// HTTP, and the cloud relays video through a private system.
function camera(src, opts, cb) {
  if (src.mode !== 'bridge') return cb(new Error('Camera needs the LAN bridge'));
  var token = src.secrets && src.secrets.token;
  http.getBytes({
    url: m.baseUrl(src.host) + '/camera?id=' + encodeURIComponent(opts.deviceId || ''),
    headers: token ? { 'X-Bridge-Token': token } : {},
    timeout: 25000  // X1 and H2 cameras take a while to start their stream
  }, function (err, bytes) {
    if (err) return cb(err.status === 401 ? m.setupError('Bridge token is wrong') : err);
    cb(null, { bytes: bytes, index: 0, count: 1, view: {} });
  });
}

function control(src, opts, action, cb) {
  if (src.mode === 'bridge') {
    return controlBridge(src, opts && opts.deviceId, action, cb);
  }
  // Cloud control needs MQTT, which the phone app can't open.
  cb(new Error('Bambu pause/stop needs the LAN bridge'));
}

module.exports = {
  fetch: function (src, cb, ctx) {
    (src.mode === 'bridge' ? fetchBridge : fetchCloud)(src, cb, ctx);
  },
  control: control,
  camera: camera,
  // Be gentle with Bambu's cloud; the local bridge can be polled freely.
  minInterval: function (src) {
    return src.mode === 'bridge' ? 0 : 60;
  },
  _cloudPrinter: cloudPrinter,
  _lanPrinter: lanPrinter,
  _mergeCloudDevices: mergeCloudDevices,
  _applyCloudTasks: applyCloudTasks,
  _isActiveCloudTask: isActiveCloudTask
};
};
modules['./demo'] = function (module, exports, require) {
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

  printers.forEach(function (p, i) {
    p.uid = m.hash(src.id + ':demo' + i);
    if (p.state !== m.STATE.IDLE) p.flags |= m.FLAG.CAMERA;
  });
  cb(null, printers);
}

function control(src, opts, action, cb) {
  // Demo printers only pretend; the watch still gets a success toast.
  setTimeout(function () { cb(null); }, 200);
}

module.exports = { fetch: fetch, control: control, minInterval: 0 };
};
modules['./sources'] = function (module, exports, require) {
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
};
modules['./main'] = function (module, exports, require) {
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
};
require('./main');
})();
