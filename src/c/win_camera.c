#include "app.h"
#include "comm.h"
#include "draw.h"
#include "model.h"
#include "theme.h"
#include "ui.h"

#if defined(HAS_CAMERA)

// Still pictures from a printer's camera. The phone shrinks each one to 16 of the
// watch's colours and sends it in pieces, which are drawn as they arrive.

#define PICTURE_H 160         // rectangular screens; round ones use all of it
#define REPLY_TIMEOUT_MS 40000  // some cameras need a while to start

static Window *s_window;
static Layer *s_canvas;
static GBitmap *s_bitmap;
static GColor s_palette[16];
static AppTimer *s_timeout;
static int s_index;           // printer
static int s_camera;          // which of its cameras
static int s_cameras;
static int32_t s_seq;         // request we are waiting for; older replies are ignored
static bool s_loading;
static int s_received;
static int s_total;
static time_t s_taken;
static char s_error[48];

static GRect picture_frame(GRect b) {
  return PBL_IF_ROUND_ELSE(b, GRect(0, HEADER_HEIGHT, b.size.w, PICTURE_H));
}

static void finish(void) {
  s_loading = false;
  if (s_timeout) {
    app_timer_cancel(s_timeout);
    s_timeout = NULL;
  }
  if (s_canvas) {
    layer_mark_dirty(s_canvas);
  }
}

static void fail(const char *message) {
  strncpy(s_error, message, sizeof(s_error) - 1);
  s_error[sizeof(s_error) - 1] = '\0';
  s_seq++;  // whatever still arrives for this request is unwanted
  finish();
}

static void reply_timeout(void *context) {
  s_timeout = NULL;
  fail("No answer from phone");
}

static void request_picture(void) {
  s_error[0] = '\0';
  s_received = s_total = 0;
  s_loading = true;
  s_seq++;
  GRect frame = picture_frame(layer_get_bounds(s_canvas));
  if (!comm_request_camera(s_index, s_camera, frame.size, s_seq)) {
    fail("Phone not connected");
    return;
  }
  if (s_timeout) {
    app_timer_reschedule(s_timeout, REPLY_TIMEOUT_MS);
  } else {
    s_timeout = app_timer_register(REPLY_TIMEOUT_MS, reply_timeout, NULL);
  }
  layer_mark_dirty(s_canvas);
}

// ---- replies from the phone ----------------------------------------------

void camera_on_head(int32_t seq, int camera, int count, GSize size, const uint8_t *palette) {
  if (!s_canvas || seq != s_seq) {
    return;
  }
  GSize wanted = picture_frame(layer_get_bounds(s_canvas)).size;
  if (!gsize_equal(&size, &wanted)) {
    fail("Unexpected picture");
    return;
  }
  if (!s_bitmap) {
    s_bitmap = gbitmap_create_blank_with_palette(size, GBitmapFormat4BitPalette, s_palette, false);
    if (!s_bitmap) {
      fail("Not enough memory");
      return;
    }
  }
  memcpy(s_palette, palette, sizeof(s_palette));
  memset(gbitmap_get_data(s_bitmap), 0, gbitmap_get_bytes_per_row(s_bitmap) * size.h);  // entry 0 is black
  s_camera = camera;
  s_cameras = count;
  s_total = (size.w + 1) / 2 * size.h;
  layer_mark_dirty(s_canvas);
}

void camera_on_data(int32_t seq, int offset, const uint8_t *data, int length) {
  if (!s_canvas || seq != s_seq || !s_bitmap || offset < 0 || offset + length > s_total) {
    return;
  }
  // Rows arrive packed; the bitmap may pad its own.
  int packed = (gbitmap_get_bounds(s_bitmap).size.w + 1) / 2;
  int stride = gbitmap_get_bytes_per_row(s_bitmap);
  uint8_t *pixels = gbitmap_get_data(s_bitmap);
  for (int done = 0; done < length;) {
    int column = (offset + done) % packed;
    int run = packed - column < length - done ? packed - column : length - done;
    memcpy(pixels + (offset + done) / packed * stride + column, data + done, run);
    done += run;
  }
  s_received += length;
  if (s_received >= s_total) {
    s_taken = time(NULL);
    finish();
  } else {
    layer_mark_dirty(s_canvas);
  }
}

void camera_on_error(int32_t seq, const char *message) {
  if (s_canvas && seq == s_seq) {
    fail(message[0] ? message : "No picture");
  }
}

// ---- drawing -------------------------------------------------------------

// "84% · just now", or what is going on instead
static const char *caption(const Printer *p) {
  static char text[48];
  if (s_error[0]) {
    return s_error;
  }
  if (s_loading) {
    return s_bitmap && s_taken ? "Updating…" : "Taking picture…";
  }
  static char age[16];
  fmt_since(age, sizeof(age), s_taken);
  if (p && state_is_active(p->state) && p->progress >= 0) {
    snprintf(text, sizeof(text), "%d%% · %s", p->progress / 10, age);
  } else {
    snprintf(text, sizeof(text), "%s", age);
  }
  return text;
}

static bool has_picture(void) {
  return s_bitmap && (s_taken || s_received > 0);
}

// Before the first picture: an icon and the caption where it will appear
static void draw_placeholder(GContext *ctx, GRect frame, const Printer *p) {
  const Theme *th = theme();
  GPoint c = grect_center_point(&frame);
  draw_camera_glyph(ctx, GPoint(c.x, c.y - 22), s_error[0] ? theme_state_color(PS_ERROR, false) : th->muted, th->surface);
  graphics_context_set_text_color(ctx, th->text);
  graphics_draw_text(ctx, caption(p), fonts_get_system_font(FONT_KEY_GOTHIC_18_BOLD), GRect(c.x - 90, c.y + 2, 180, 44),
                     GTextOverflowModeWordWrap, GTextAlignmentCenter, NULL);
}

static void canvas_update(Layer *layer, GContext *ctx) {
  const Theme *th = theme();
  GRect b = layer_get_bounds(layer);
  GRect frame = picture_frame(b);
  const Printer *p = model_get(s_index);
  GColor accent = theme_state_color(PS_PRINTING, false);
  int permille = s_total > 0 ? s_received * 1000 / s_total : 0;
  graphics_context_set_fill_color(ctx, th->surface);
  graphics_fill_rect(ctx, b, 0, GCornerNone);
  if (has_picture()) {
    graphics_context_set_compositing_mode(ctx, GCompOpAssign);
    graphics_draw_bitmap_in_rect(ctx, s_bitmap, frame);
  } else {
    draw_placeholder(ctx, frame, p);
  }

#if defined(PBL_ROUND)
  if (s_loading) {
    draw_ring(ctx, grect_inset(b, GEdgeInsets(2)), 6, permille, accent, th->track);
  }
  if (has_picture()) {
    // A solid pill keeps the caption readable over any picture
    GFont font = fonts_get_system_font(FONT_KEY_GOTHIC_18_BOLD);
    int w = text_width(caption(p), font) + 24;
    int most = 2 * round_half_width(b.size.w, 208, 234) - 16;
    GRect pill = GRect(b.size.w / 2 - (w < most ? w : most) / 2, 208, w < most ? w : most, 26);
    graphics_context_set_fill_color(ctx, GColorBlack);
    graphics_fill_rect(ctx, pill, 13, GCornersAll);
    draw_text_fit(ctx, caption(p), font, GRect(pill.origin.x + 8, pill.origin.y - 1, pill.size.w - 16, 24),
                  GTextAlignmentCenter, s_error[0] ? GColorSunsetOrange : GColorWhite);
  }
  GRect dots = grect_inset(b, GEdgeInsets(16));
#else
  ui_draw_header(ctx, GRect(0, 0, b.size.w, HEADER_HEIGHT), p ? p->name : "Camera", th->text, p ? p->kind : -1,
                 th->surface, true);
  if (s_loading) {
    draw_bar(ctx, GRect(0, frame.origin.y + frame.size.h, b.size.w, 4), permille, accent, th->track);
  }
  int y = frame.origin.y + frame.size.h + 8;
  if (has_picture()) {
    draw_text_fit(ctx, caption(p), fonts_get_system_font(FONT_KEY_GOTHIC_24_BOLD), GRect(8, y - 4, b.size.w - 16, 30),
                  GTextAlignmentCenter, s_error[0] ? theme_state_color(PS_ERROR, false) : th->text);
  }
#endif

  // One dot per camera, when there is a choice
  for (int i = 0; s_cameras > 1 && i < s_cameras; i++) {
#if defined(PBL_ROUND)
    int32_t angle = DEG_TO_TRIGANGLE(90) + (2 * i - (s_cameras - 1)) * DEG_TO_TRIGANGLE(5) / 2;
    GPoint at = gpoint_from_polar(dots, GOvalScaleModeFitCircle, angle);
#else
    GPoint at = GPoint(b.size.w - 9, frame.origin.y + frame.size.h / 2 + (2 * i - (s_cameras - 1)) * 6);
#endif
    graphics_context_set_fill_color(ctx, GColorBlack);
    graphics_fill_circle(ctx, at, 5);
    graphics_context_set_fill_color(ctx, i == s_camera ? GColorWhite : GColorDarkGray);
    graphics_fill_circle(ctx, at, 3);
  }
}

// ---- window --------------------------------------------------------------

static void select_click(ClickRecognizerRef recognizer, void *context) {
  app_note_user_activity();
  if (!s_loading) {
    request_picture();
  }
}

static void change_camera(int step) {
  app_note_user_activity();
  if (s_cameras > 1) {
    s_camera = (s_camera + step + s_cameras) % s_cameras;
    s_taken = 0;  // don't pass the last camera's picture off as this one's
    request_picture();
  }
}

static void up_click(ClickRecognizerRef recognizer, void *context) {
  change_camera(-1);
}

static void down_click(ClickRecognizerRef recognizer, void *context) {
  change_camera(1);
}

static void click_config(void *context) {
  window_single_click_subscribe(BUTTON_ID_SELECT, select_click);
  window_single_click_subscribe(BUTTON_ID_UP, up_click);
  window_single_click_subscribe(BUTTON_ID_DOWN, down_click);
}

static void window_load(Window *window) {
  Layer *root = window_get_root_layer(window);
  s_canvas = layer_create(layer_get_bounds(root));
  layer_set_update_proc(s_canvas, canvas_update);
  layer_add_child(root, s_canvas);
  s_taken = 0;
  s_camera = s_cameras = 0;
  request_picture();
}

static void window_unload(Window *window) {
  if (s_loading) {
    comm_request_camera(-1, 0, GSizeZero, s_seq);  // stop sending
  }
  layer_destroy(s_canvas);
  s_canvas = NULL;
  finish();
  if (s_bitmap) {
    gbitmap_destroy(s_bitmap);
    s_bitmap = NULL;
  }
}

void camera_window_push(int index) {
  s_index = index;
  if (!s_window) {
    s_seq = (int32_t)time(NULL);  // differs from requests of an earlier run
    s_window = window_create();
    window_set_click_config_provider(s_window, click_config);
    window_set_window_handlers(s_window, (WindowHandlers){
      .load = window_load,
      .unload = window_unload,
    });
  }
  window_stack_push(s_window, true);
}

void camera_window_refresh(void) {
  if (s_canvas) {
    layer_mark_dirty(s_canvas);
  }
}

void camera_window_destroy(void) {
  if (s_window) {
    window_destroy(s_window);
    s_window = NULL;
  }
}

#endif
