// Turns a camera picture into what the watch can draw: cropped to the size it
// asked for and reduced to 16 of its 64 colours, two pixels to a byte.

// The watch has four levels each of red, green and blue.
function nearest(v) {
  return v <= 42 ? 0 : v <= 127 ? 1 : v <= 212 ? 2 : 3;
}

// Fill width x height, cropping whichever sides stick out. `view` can hold the
// camera's rotation (clockwise degrees), flipX and flipY.
function sample(source, width, height, view) {
  var planes = source.planes, grey = planes.length === 1;
  var turn = ((view.rotation || 0) % 360 + 360) % 360;
  var sideways = turn === 90 || turn === 270;
  var sw = sideways ? source.height : source.width, sh = sideways ? source.width : source.height;
  var zoom = Math.max(width / sw, height / sh);
  var spanX = width / (sw * zoom), spanY = height / (sh * zoom);
  var rgb = new Float32Array(width * height * 3);
  var lum = planes[0];

  function read(plane, u, v) {
    var x = Math.min(plane.width - 1, u * plane.width | 0), y = Math.min(plane.height - 1, v * plane.height | 0);
    return plane.data[y * plane.stride + x];
  }

  for (var y = 0, o = 0; y < height; y++) {
    for (var x = 0; x < width; x++, o += 3) {
      var light = 0, mu = 0, mv = 0;
      for (var s = 0; s < 4; s++) {  // average four points to avoid jagged edges
        var u = 0.5 + ((x + (s & 1 ? 0.75 : 0.25)) / width - 0.5) * spanX;
        var v = 0.5 + ((y + (s & 2 ? 0.75 : 0.25)) / height - 0.5) * spanY;
        // Undo the rotation, then the flips, to land on the camera's own pixels.
        var t = u;
        if (turn === 90) { u = v; v = 1 - t; }
        else if (turn === 180) { u = 1 - u; v = 1 - v; }
        else if (turn === 270) { u = 1 - v; v = t; }
        if (view.flipX) u = 1 - u;
        if (view.flipY) v = 1 - v;
        light += read(lum, u, v);
        mu += u;
        mv += v;
      }
      light /= 4;
      var cb = grey ? 0 : read(planes[1], mu / 4, mv / 4) - 128, cr = grey ? 0 : read(planes[2], mu / 4, mv / 4) - 128;
      rgb[o] = light + 1.402 * cr;
      rgb[o + 1] = light - 0.344 * cb - 0.714 * cr;
      rgb[o + 2] = light + 1.772 * cb;
    }
  }
  return rgb;
}

// Printer cameras often look into a dark box: stretch the darkest and lightest
// parts apart so four levels per colour are enough to see something.
function stretch(rgb) {
  var counts = new Uint32Array(256), pixels = rgb.length / 3, i;
  for (i = 0; i < rgb.length; i += 3) {
    var l = 0.3 * rgb[i] + 0.59 * rgb[i + 1] + 0.11 * rgb[i + 2];
    counts[Math.max(0, Math.min(255, l | 0))]++;
  }
  var low = 0, high = 255, seen = 0;
  for (; low < 255 && (seen += counts[low]) < pixels * 0.01; low++);
  for (seen = 0; high > low && (seen += counts[high]) < pixels * 0.01; high--);
  var gain = Math.min(3, 255 / Math.max(1, high - low));
  low = Math.min(low, 96);  // leave a pale scene pale
  for (i = 0; i < rgb.length; i++) rgb[i] = (rgb[i] - low) * gain;
}

// Floyd-Steinberg: pass each pixel's rounding error on to its neighbours.
// pick(r, g, b) returns an entry of `colours`; visit(pixel, entry) records it.
function dither(rgb, width, height, colours, pick, visit) {
  var work = new Float32Array(rgb);
  for (var y = 0, p = 0; y < height; y++) {
    for (var x = 0; x < width; x++, p++) {
      var o = p * 3, chosen, c, error;
      for (c = 0; c < 3; c++) work[o + c] = work[o + c] < 0 ? 0 : work[o + c] > 255 ? 255 : work[o + c];
      chosen = pick(work[o], work[o + 1], work[o + 2]);
      visit(p, chosen);
      for (c = 0; c < 3; c++) {
        error = (work[o + c] - colours[chosen][c]) / 16;
        if (x + 1 < width) work[o + 3 + c] += error * 7;
        if (y + 1 < height) {
          var below = o + width * 3 + c;
          if (x) work[below - 3] += error * 3;
          work[below] += error * 5;
          if (x + 1 < width) work[below + 3] += error;
        }
      }
    }
  }
}

// -> { width, height, palette: 16 watch colours, data: rows of 4-bit pixels }
function forWatch(source, width, height, view) {
  var rgb = sample(source, width, height, view || {});
  stretch(rgb);

  var all = [];
  for (var i = 0; i < 64; i++) all.push([(i >> 4) * 85, (i >> 2 & 3) * 85, (i & 3) * 85]);
  var used = new Uint32Array(64);
  dither(rgb, width, height, all, function (r, g, b) {
    return nearest(r) << 4 | nearest(g) << 2 | nearest(b);
  }, function (p, colour) {
    used[colour]++;
  });

  // Keep the 16 most used, always with black and white for contrast.
  used[0] = used[63] = 0xffffffff;
  var keep = all.map(function (_, colour) { return colour; }).sort(function (a, b) {
    return used[b] - used[a] || a - b;
  }).slice(0, 16).sort(function (a, b) { return a - b; });
  var colours = keep.map(function (colour) { return all[colour]; });

  // Nearest kept colour, worked out once per 16-step cell and remembered.
  var cache = new Int8Array(4096);
  for (i = 0; i < cache.length; i++) cache[i] = -1;
  var stride = width + 1 >> 1;
  var data = new Uint8Array(stride * height);
  dither(rgb, width, height, colours, function (r, g, b) {
    var cell = r >> 4 << 8 | g >> 4 << 4 | b >> 4;
    if (cache[cell] < 0) {
      var best = Infinity;
      for (var k = 0; k < colours.length; k++) {
        var dr = r - colours[k][0], dg = g - colours[k][1], db = b - colours[k][2];
        var distance = 3 * dr * dr + 6 * dg * dg + db * db;
        if (distance < best) {
          best = distance;
          cache[cell] = k;
        }
      }
    }
    return cache[cell];
  }, function (p, entry) {
    var x = p % width, row = (p - x) / width;
    data[row * stride + (x >> 1)] |= x & 1 ? entry : entry << 4;
  });
  return { width: width, height: height, palette: keep.map(function (c) { return 0xc0 | c; }), data: data };
}

module.exports = { forWatch: forWatch };
