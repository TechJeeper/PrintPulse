// Small baseline JPEG decoder for camera pictures. Cameras send far more pixels
// than a watch can show, so blocks are decoded straight to 1/2, 1/4 or 1/8 size
// when that is still at least as big as asked for.
//
// decode(bytes, minWidth, minHeight) ->
//   { width, height, planes: [{ width, height, data }] }  one plane (grey) or
//   three (Y, Cb, Cr), each covering the whole picture at its own resolution.

var ZIGZAG = [
  0, 1, 8, 16, 9, 2, 3, 10, 17, 24, 32, 25, 18, 11, 4, 5, 12, 19, 26, 33, 40, 48, 41, 34, 27, 20, 13, 6, 7, 14, 21,
  28, 35, 42, 49, 56, 57, 50, 43, 36, 29, 22, 15, 23, 30, 37, 44, 51, 58, 59, 52, 45, 38, 31, 39, 46, 53, 60, 61,
  54, 47, 55, 62, 63
];
var LOOKUP_BITS = 9;

function fail(why) {
  throw new Error(why);
}

// A table indexed by the next 9 bits gives (length << 8 | symbol) for short
// codes; longer ones are found with the usual max-code search.
function huffmanTable(counts, symbols) {
  var lookup = new Uint16Array(1 << LOOKUP_BITS);
  var maxCode = new Int32Array(18), offset = new Int32Array(17);
  var code = 0, k = 0;
  for (var len = 1; len <= 16; len++) {
    offset[len] = k - code;
    for (var i = 0; i < counts[len - 1]; i++, k++, code++) {
      if (len > LOOKUP_BITS) continue;
      var first = code << (LOOKUP_BITS - len);
      for (var j = 0; j < 1 << (LOOKUP_BITS - len); j++) lookup[first + j] = len << 8 | symbols[k];
    }
    maxCode[len] = counts[len - 1] ? code - 1 : -1;
    code <<= 1;
  }
  return { lookup: lookup, maxCode: maxCode, offset: offset, symbols: symbols };
}

// Inverse DCT from the lowest n x n coefficients to n x n pixels.
function idctBasis(n) {
  var basis = new Float32Array(n * n);
  for (var x = 0; x < n; x++) {
    for (var k = 0; k < n; k++) {
      basis[x * n + k] = Math.sqrt((k ? 2 : 1) / n) * Math.cos((2 * x + 1) * k * Math.PI / (2 * n));
    }
  }
  return basis;
}

function decode(bytes, minWidth, minHeight) {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) fail('Not a JPEG picture');
  var quant = [], dc = [], ac = [], frame = null, restart = 0;
  var pos = 2;

  function word() {
    pos += 2;
    return bytes[pos - 2] << 8 | bytes[pos - 1];
  }

  for (;;) {
    while (pos < bytes.length && bytes[pos] !== 0xff) pos++;
    while (pos < bytes.length && bytes[pos] === 0xff) pos++;
    if (pos >= bytes.length) fail('Picture is incomplete');
    var marker = bytes[pos++];
    if (marker === 0xd9) fail('Picture is empty');
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) continue;
    var end = pos + (bytes[pos] << 8 | bytes[pos + 1]);
    pos += 2;
    if (end > bytes.length) fail('Picture is incomplete');

    if (marker === 0xdb) {
      while (pos < end) {
        var q = bytes[pos++], table = new Float32Array(64);
        for (var i = 0; i < 64; i++) table[ZIGZAG[i]] = q >> 4 ? word() : bytes[pos++];
        quant[q & 15] = table;
      }
    } else if (marker === 0xc4) {
      while (pos < end) {
        var id = bytes[pos++], counts = bytes.subarray(pos, pos + 16), total = 0;
        for (var c = 0; c < 16; c++) total += counts[c];
        pos += 16;
        (id >> 4 ? ac : dc)[id & 15] = huffmanTable(counts, bytes.subarray(pos, pos + total));
        pos += total;
      }
    } else if (marker === 0xc0 || marker === 0xc1) {
      if (bytes[pos++] !== 8) fail('Unsupported picture');
      frame = { height: word(), width: word(), comps: [] };
      var n = bytes[pos++];
      if (!frame.width || !frame.height || (n !== 1 && n !== 3)) fail('Unsupported picture');
      for (var f = 0; f < n; f++, pos += 3) {
        frame.comps.push({ id: bytes[pos], h: bytes[pos + 1] >> 4, v: bytes[pos + 1] & 15, tq: bytes[pos + 2] });
      }
    } else if (marker >= 0xc2 && marker <= 0xcf && marker !== 0xc8 && marker !== 0xcc) {
      fail('Unsupported picture');  // progressive, lossless or arithmetic
    } else if (marker === 0xdd) {
      restart = word();
    } else if (marker === 0xda) {
      if (!frame || bytes[pos++] !== frame.comps.length) fail('Unsupported picture');
      frame.comps.forEach(function (comp) {
        if (bytes[pos] !== comp.id) fail('Unsupported picture');
        comp.dc = dc[bytes[pos + 1] >> 4];
        comp.ac = ac[bytes[pos + 1] & 15];
        comp.quant = quant[comp.tq];
        if (!comp.dc || !comp.ac || !comp.quant) fail('Unsupported picture');
        pos += 2;
      });
      return decodeScan(bytes, end, frame, restart, minWidth, minHeight);
    }
    pos = end;
  }
}

function decodeScan(bytes, pos, frame, restart, minWidth, minHeight) {
  var comps = frame.comps, hMax = 1, vMax = 1;
  if (comps.length === 1) comps[0].h = comps[0].v = 1;
  comps.forEach(function (c) {
    if (!c.h || !c.v || c.h > 4 || c.v > 4) fail('Unsupported picture');
    hMax = Math.max(hMax, c.h);
    vMax = Math.max(vMax, c.v);
  });
  var mcusX = Math.ceil(frame.width / (8 * hMax)), mcusY = Math.ceil(frame.height / (8 * vMax));

  // Pixels per block side: the smallest that still covers what was asked for.
  var n = 8;
  while (n > 1 && frame.width * n / 16 >= minWidth && frame.height * n / 16 >= minHeight) n /= 2;
  var basis = idctBasis(n), scale = n / 8;
  comps.forEach(function (c) {
    c.stride = mcusX * c.h * n;
    c.data = new Uint8Array(c.stride * mcusY * c.v * n);
    c.pred = 0;
  });

  var hold = 0, bits = 0, length = bytes.length;
  var coef = new Float32Array(64), half = new Float32Array(64);

  function fill() {
    while (bits <= 16) {
      var b = pos < length ? bytes[pos] : 0;
      if (b === 0xff && bytes[pos + 1] !== 0) {
        b = 0;  // a marker: feed zeros and leave it for the restart logic
      } else {
        pos += b === 0xff ? 2 : 1;
      }
      hold = (hold << 8 | b) & 0xffffff;
      bits += 8;
    }
  }

  function symbol(table) {
    if (bits < 16) fill();
    var hit = table.lookup[hold >> (bits - LOOKUP_BITS) & (1 << LOOKUP_BITS) - 1];
    if (hit) {
      bits -= hit >> 8;
      return hit & 255;
    }
    for (var len = LOOKUP_BITS + 1; len <= 16; len++) {
      var code = hold >> (bits - len) & (1 << len) - 1;
      if (code <= table.maxCode[len]) {
        bits -= len;
        return table.symbols[code + table.offset[len]];
      }
    }
    return fail('Picture is damaged');
  }

  function receive(count) {
    if (!count) return 0;
    if (bits < count) fill();
    bits -= count;
    var value = hold >> bits & (1 << count) - 1;
    return value < 1 << (count - 1) ? value - (1 << count) + 1 : value;
  }

  function block(c, out) {
    var i, x, y, k, sum;
    for (i = 0; i < 64; i++) coef[i] = 0;
    c.pred += receive(symbol(c.dc));
    coef[0] = c.pred * c.quant[0] * scale;
    var flat = true;
    for (k = 1; k < 64; k++) {
      var rs = symbol(c.ac), size = rs & 15;
      if (!size) {
        if (rs !== 0xf0) break;
        k += 15;
        continue;
      }
      k += rs >> 4;
      var value = receive(size);
      if (k > 63) break;
      var z = ZIGZAG[k];
      if ((z & 7) < n && z >> 3 < n) {
        coef[z] = value * c.quant[z] * scale;
        flat = false;
      }
    }
    var data = c.data, stride = c.stride;
    if (flat) {
      var level = Math.max(0, Math.min(255, Math.round(coef[0] / n + 128)));
      for (y = 0; y < n; y++) for (x = 0; x < n; x++) data[out + y * stride + x] = level;
      return;
    }
    for (y = 0; y < n; y++) {
      for (x = 0; x < n; x++) {
        for (sum = 0, k = 0; k < n; k++) sum += coef[y * 8 + k] * basis[x * n + k];
        half[y * n + x] = sum;
      }
    }
    for (y = 0; y < n; y++) {
      for (x = 0; x < n; x++) {
        for (sum = 128.5, k = 0; k < n; k++) sum += half[k * n + x] * basis[y * n + k];
        data[out + y * stride + x] = sum < 0 ? 0 : sum > 255 ? 255 : sum;
      }
    }
  }

  var total = mcusX * mcusY;
  for (var mcu = 0; mcu < total; mcu++) {
    if (restart && mcu && mcu % restart === 0) {
      bits = hold = 0;
      while (pos < length - 1 && !(bytes[pos] === 0xff && bytes[pos + 1] >= 0xd0 && bytes[pos + 1] <= 0xd9)) pos++;
      if (bytes[pos + 1] === 0xd9) break;
      pos += 2;
      for (var r = 0; r < comps.length; r++) comps[r].pred = 0;
    }
    var mx = mcu % mcusX, my = (mcu - mx) / mcusX;
    for (var i = 0; i < comps.length; i++) {
      var c = comps[i];
      for (var v = 0; v < c.v; v++) {
        for (var h = 0; h < c.h; h++) block(c, ((my * c.v + v) * c.stride + mx * c.h + h) * n);
      }
    }
  }
  return {
    width: frame.width,
    height: frame.height,
    planes: comps.map(function (c) {
      return {
        stride: c.stride,
        width: Math.max(1, Math.floor(frame.width * c.h / hMax * scale)),
        height: Math.max(1, Math.floor(frame.height * c.v / vMax * scale)),
        data: c.data
      };
    })
  };
}

module.exports = { decode: decode };
