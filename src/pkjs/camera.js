// Camera pictures for the watch: asks the printer's driver for a snapshot and
// converts it to the size and colours the watch can draw.

var jpeg = require('./jpeg');
var picture = require('./picture');
var sources = require('./sources');

// A made-up printer scene, so the camera can be tried without one.
function demoScene(progress, index) {
  var w = 320, h = 240, top = 196 - Math.round(progress / 1000 * 110);
  var planes = [0, 1, 2].map(function () {
    return { width: w, height: h, stride: w, data: new Uint8Array(w * h) };
  });
  for (var y = 0; y < h; y++) {
    for (var x = 0; x < w; x++) {
      var cx = x - 160, half = 34 + (196 - top) * 0.12 + 14 * Math.sin((y + index * 20) / 17);
      var c = [38 + y / 6, 44 + y / 6, 58 + y / 8];                                       // back wall
      if (y >= 196) c = [70 - (y - 196), 74 - (y - 196), 82 - (y - 196)];                  // bed
      if (y >= top && y < 196 && Math.abs(cx) < half) {                                    // the print
        var shade = 1.05 - 0.5 * Math.abs(cx + 10) / half - (y % 4 ? 0 : 0.16);
        c = index ? [70 * shade, 190 * shade, 235 * shade] : [250 * shade, 130 * shade, 45 * shade];
      }
      if (y < top - 14 && y > top - 58 && Math.abs(cx) < 26) c = [165 - Math.abs(cx) * 2, 170 - Math.abs(cx) * 2, 180];
      if (y >= top - 14 && y < top && Math.abs(cx) < 14 - (y - top + 14) * 0.8) c = [205, 165, 80];
      var o = y * w + x, l = 0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2];
      planes[0].data[o] = Math.max(0, Math.min(255, l));
      planes[1].data[o] = 128 + 0.564 * (c[2] - l);
      planes[2].data[o] = 128 + 0.713 * (c[0] - l);
    }
  }
  return { width: w, height: h, planes: planes };
}

// cb(err, { width, height, palette, data, index, count })
function capture(cfg, printer, index, width, height, cb) {
  var src = sources.find(cfg, printer.srcId);
  if (!src) return cb(new Error('Printer gone'));
  if (src.type === 'demo') {
    var frame = picture.forWatch(demoScene(Math.max(0, printer.progress), index), width, height);
    frame.index = index;
    frame.count = 2;
    return cb(null, frame);
  }
  var driver = sources.DRIVERS[src.type];
  if (typeof driver.camera !== 'function') return cb(new Error('No camera support'));
  driver.camera(src, { deviceId: printer.deviceId, index: index }, function (err, shot) {
    if (err) return cb(err);
    var out;
    try {
      // Sideways cameras need their long side to cover the watch's short one.
      var most = Math.max(width, height);
      out = picture.forWatch(jpeg.decode(shot.bytes, most, most), width, height, shot.view);
    } catch (e) {
      console.log('PrintPulse: camera picture failed: ' + e);
      return cb(new Error(e.message || 'Bad picture'));
    }
    out.index = shot.index;
    out.count = shot.count;
    cb(null, out);
  });
}

module.exports = { capture: capture };
