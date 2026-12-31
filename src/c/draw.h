#pragma once
#include <pebble.h>

typedef enum {
  ICON_CLOCK,
  ICON_FLAG,
  ICON_NOZZLE,
  ICON_BED,
  ICON_LAYERS,
  ICON_HOURGLASS,
  ICON_PHONE_OFF,
  ICON_REFRESH,
  ICON_CAMERA,
} IconId;

#define ICON_SIZE 12

void draw_bar(GContext *ctx, GRect rect, int permille, GColor fill, GColor track);
void draw_ring(GContext *ctx, GRect rect, int thickness, int permille, GColor fill, GColor track);
void draw_chip(GContext *ctx, GRect rect, uint8_t kind, bool highlighted);
void draw_icon(GContext *ctx, IconId icon, GPoint origin, GColor color);
void draw_state_glyph(GContext *ctx, uint8_t state, GPoint center, int size, GColor color);
void draw_camera_glyph(GContext *ctx, GPoint center, GColor color, GColor background);
void draw_printer_art(GContext *ctx, GPoint center, GColor frame, GColor accent);

// Stack space: apps only get a couple of kilobytes, and the firmware's text layout
// needs a good share of it below the list's already deep draw calls. Running out
// crashes or hangs the app (seen on flint), so buffers in drawing code are static.
// Drawing never re-enters itself, which is what makes that safe.

// Text helpers. Text is shortened with "…" by us and laid out in word-wrap mode.
int text_width(const char *text, GFont font);
void draw_text_fit(GContext *ctx, const char *text, GFont font, GRect box, GTextAlignment align, GColor color);
// Draws `text` on one line and returns the x just past it.
int draw_text_run(GContext *ctx, const char *text, GFont font, GColor color, int x, int y, int max_w);

// On a round screen `d` pixels across: half the width that is visible over the
// whole band from y0 to y1.
int round_half_width(int d, int y0, int y1);

void fmt_duration(char *buf, size_t size, int32_t seconds);
void fmt_clock(char *buf, size_t size, time_t when);
void fmt_since(char *buf, size_t size, time_t when);
void fmt_temp(char *buf, size_t size, int16_t current, int16_t target, bool with_target);
