#include "app.h"
#include "comm.h"
#include "draw.h"
#include "model.h"
#include "theme.h"
#include "ui.h"

#define MAX_CELLS 6

typedef struct {
  IconId icon;
  char text[20];
} Cell;

static Window *s_window;
static Layer *s_canvas;
static int s_index;
static ActionMenuLevel *s_action_root;

static bool has_camera(const Printer *p) {
#if defined(HAS_CAMERA)
  return p && (p->flags & PF_CAMERA);
#else
  return false;
#endif
}

static bool can_control(const Printer *p) {
  if (!p || (p->flags & PF_STALE)) {
    return false;
  }
  return p->state == PS_PRINTING || p->state == PS_PAUSED || p->state == PS_PREPARING ||
         p->state == PS_ATTENTION;
}

static void action_sent(ActionMenu *menu, const ActionMenuItem *item, void *context) {
  int action = (int)(intptr_t)context;
  const char *toast = "Sending…";
  switch (action) {
    case ACTION_PAUSE: toast = "Pausing…"; break;
    case ACTION_RESUME: toast = "Resuming…"; break;
    case ACTION_STOP: toast = "Stopping…"; break;
  }
  ui_toast(toast, PBL_IF_COLOR_ELSE(GColorPictonBlue, theme()->text));
  comm_send_action(s_index, action);
}

static void action_closed(ActionMenu *menu, const ActionMenuItem *item, void *context) {
  if (s_action_root) {
    action_menu_hierarchy_destroy(s_action_root, NULL, NULL);
    s_action_root = NULL;
  }
}

static ActionMenuLevel *confirm_level(const char *confirm, const char *abort, int action) {
  ActionMenuLevel *level = action_menu_level_create(2);
  action_menu_level_add_action(level, confirm, action_sent, (void *)(intptr_t)action);
  action_menu_level_add_action(level, abort, NULL, NULL);
  return level;
}

static void open_job_actions(void) {
  Printer *p = model_get(s_index);
  if (!can_control(p)) {
    ui_toast("No job to control", theme()->muted);
    return;
  }

  bool paused = p->state == PS_PAUSED || p->state == PS_ATTENTION;
  ActionMenuLevel *root = action_menu_level_create(2);
  if (paused) {
    action_menu_level_add_action(root, "Resume", action_sent, (void *)(intptr_t)ACTION_RESUME);
  } else {
    action_menu_level_add_child(root, confirm_level("Pause print", "Keep printing", ACTION_PAUSE),
                                "Pause…");
  }
  action_menu_level_add_child(root, confirm_level("Stop print", "Keep printing", ACTION_STOP),
                              "Stop…");

  s_action_root = root;
  ActionMenuConfig cfg = (ActionMenuConfig){
    .root_level = root,
    .colors = {
      .background = theme()->surface,
      .foreground = theme()->text,
    },
    .did_close = action_closed,
  };
  action_menu_open(&cfg);
}

static void fmt_eta(char *buf, size_t size, time_t eta) {
  time_t now = time(NULL);
  int today = localtime(&now)->tm_yday;
  struct tm *t = localtime(&eta);
  char clock[12];
  fmt_clock(clock, sizeof(clock), eta);
  if (t->tm_yday == today) {
    snprintf(buf, size, "%s", clock);
  } else {
    char day[6];
    strftime(day, sizeof(day), "%a", t);
    snprintf(buf, size, "%s %s", day, clock);
  }
}

static int add_cell(Cell *cells, int n, IconId icon, const char *text) {
  if (n >= MAX_CELLS) {
    return n;
  }
  cells[n].icon = icon;
  strncpy(cells[n].text, text, sizeof(cells[n].text) - 1);
  cells[n].text[sizeof(cells[n].text) - 1] = '\0';
  return n + 1;
}

static int build_cells(const Printer *p, Cell *cells, bool compact) {
  static char t[20];
  int n = 0;
  bool active = state_is_active(p->state);
  int32_t elapsed = printer_elapsed_now(p);
  if (active) {
    int32_t left = printer_time_left_now(p);
    if (left >= 0) {
      fmt_duration(t, sizeof(t), left);
      n = add_cell(cells, n, ICON_CLOCK, t);
    }
    time_t eta = printer_eta(p);
    if (eta > 0) {
      fmt_eta(t, sizeof(t), eta);
      n = add_cell(cells, n, ICON_FLAG, t);
    }
  } else if (elapsed > 0 && (p->state == PS_COMPLETE || p->state == PS_CANCELLED || p->state == PS_ERROR)) {
    fmt_duration(t, sizeof(t), elapsed);
    n = add_cell(cells, n, ICON_HOURGLASS, t);
  }
  if (p->nozzle != TEMP_NONE) {
    fmt_temp(t, sizeof(t), p->nozzle, p->nozzle_target, !compact);
    n = add_cell(cells, n, ICON_NOZZLE, t);
  }
  if (p->bed != TEMP_NONE) {
    fmt_temp(t, sizeof(t), p->bed, p->bed_target, !compact);
    n = add_cell(cells, n, ICON_BED, t);
  }
  if (p->layer >= 0) {
    if (p->layer_total > 0) {
      snprintf(t, sizeof(t), "%d/%d", p->layer, p->layer_total);
    } else {
      snprintf(t, sizeof(t), "%d", p->layer);
    }
    n = add_cell(cells, n, ICON_LAYERS, t);
  }
  if (active && elapsed >= 0) {
    fmt_duration(t, sizeof(t), elapsed);
    n = add_cell(cells, n, ICON_HOURGLASS, t);
  }
  return n;
}

// Fonts and vertical offsets (from the centre point) of the big readout.
typedef struct {
  const char *num_font, *pct_font, *label_font, *temp_font;
  int num_h, num_up, pct_up, label_down, temp_up, glyph_up, glyph_size;
} Readout;

#if defined(PBL_ROUND)
static const Readout READOUT_LARGE = {
  FONT_KEY_LECO_42_NUMBERS, FONT_KEY_GOTHIC_24_BOLD, FONT_KEY_GOTHIC_18_BOLD, FONT_KEY_GOTHIC_28_BOLD,
  42, 10, 24, 12, 27, 6, 15,
};
#else
static const Readout READOUT_SMALL = {
  FONT_KEY_LECO_26_BOLD_NUMBERS_AM_PM, FONT_KEY_GOTHIC_14_BOLD, FONT_KEY_GOTHIC_14, FONT_KEY_GOTHIC_24_BOLD,
  26, 8, 14, 6, 22, 7, 9,
};
static const Readout READOUT_MEDIUM = {
  FONT_KEY_LECO_32_BOLD_NUMBERS, FONT_KEY_GOTHIC_18_BOLD, FONT_KEY_GOTHIC_14_BOLD, FONT_KEY_GOTHIC_28_BOLD,
  32, 10, 18, 10, 27, 9, 12,
};
#endif

static void draw_readout(GContext *ctx, GPoint c, int label_w, const Printer *p, GColor accent,
                         const Readout *r) {
  const Theme *th = theme();

  if (state_is_active(p->state) && p->progress >= 0) {
    static char num[6];
    snprintf(num, sizeof(num), "%d", p->progress / 10);
    GFont nf = fonts_get_system_font(r->num_font);
    GFont pf = fonts_get_system_font(r->pct_font);
    int num_w = text_width(num, nf);
    int pct_w = text_width("%", pf);
    int x = c.x - (num_w + pct_w + 1) / 2;
    int y = c.y - r->num_h / 2 - r->num_up;
    graphics_context_set_text_color(ctx, th->text);
    graphics_draw_text(ctx, num, nf, GRect(x, y, num_w + 4, r->num_h + 8), GTextOverflowModeWordWrap,
                       GTextAlignmentLeft, NULL);
    graphics_context_set_text_color(ctx, th->muted);
    int py = y + r->num_h - r->pct_up;
    graphics_draw_text(ctx, "%", pf, GRect(x + num_w + 1, py, pct_w + 4, 30), GTextOverflowModeWordWrap,
                       GTextAlignmentLeft, NULL);
    if (p->flags & PF_ESTIMATED) {
      graphics_draw_text(ctx, "~", pf, GRect(x - 14, py, 14, 30), GTextOverflowModeWordWrap, GTextAlignmentLeft,
                         NULL);
    }
  } else if (p->state == PS_IDLE && p->nozzle != TEMP_NONE) {
    static char temp[12];
    snprintf(temp, sizeof(temp), "%d°", p->nozzle);
    graphics_context_set_text_color(ctx, th->text);
    graphics_draw_text(ctx, temp, fonts_get_system_font(r->temp_font),
                       GRect(c.x - label_w / 2, c.y - r->temp_up, label_w, 34), GTextOverflowModeWordWrap,
                       GTextAlignmentCenter, NULL);
  } else {
    draw_state_glyph(ctx, p->state, GPoint(c.x, c.y - r->glyph_up), r->glyph_size, accent);
  }

  draw_text_fit(ctx, state_label(p->state), fonts_get_system_font(r->label_font),
                GRect(c.x - label_w / 2, c.y + r->label_down, label_w, 22), GTextAlignmentCenter, accent);
}

static int ring_permille(const Printer *p) {
  if (p->state == PS_COMPLETE) {
    return 1000;
  }
  if (p->progress > 0 && (state_is_active(p->state) || p->state == PS_ERROR || p->state == PS_CANCELLED)) {
    return p->progress;
  }
  return 0;
}

#if defined(PBL_RECT)
static void draw_page_dots(GContext *ctx, GRect b, GRect ring) {
  int n = model_count();
  if (n < 2) {
    return;
  }
  const Theme *th = theme();
  int spacing = 9;
  int x = b.size.w - 8;
  int y = ring.origin.y + ring.size.h / 2 - (n - 1) * spacing / 2;
  for (int i = 0; i < n; i++) {
    graphics_context_set_fill_color(ctx, i == s_index ? th->text : th->track);
    graphics_fill_circle(ctx, GPoint(x, y + i * spacing), i == s_index ? 3 : 2);
  }
}
#endif

static const char *kind_name(uint8_t kind) {
  switch (kind) {
    case KIND_KLIPPER: return "Klipper";
    case KIND_BAMBU: return "Bambu Lab";
    case KIND_PRUSA: return "Prusa";
    default: return "Printer";
  }
}

static bool has_problem(const Printer *p) {
  return p->state == PS_ERROR || p->state == PS_OFFLINE || p->state == PS_ATTENTION;
}

// File name (or the problem, when there is one and no file), plus an optional
// second line. `secondary` is left empty when there is nothing to add.
static const char *text_lines(const Printer *p, char *secondary, size_t size) {
  const char *primary = p->file;
  bool message_used = false;
  if (!primary[0]) {
    if (has_problem(p) && p->message[0]) {
      primary = p->message;
      message_used = true;
    } else if (p->state == PS_IDLE) {
      primary = "Ready to print";
    } else {
      primary = kind_name(p->kind);
    }
  }
  secondary[0] = '\0';
  if (p->flags & PF_STALE) {
    static char seen[12];
    fmt_clock(seen, sizeof(seen), p->updated);
    snprintf(secondary, size, "Can't reach printer · seen %s", seen);
  } else if (p->message[0] && !message_used) {
    snprintf(secondary, size, "%s", p->message);
  }
  return primary;
}

#if defined(PBL_ROUND)
// The ring follows the bezel and everything else lives inside it.
static void draw_round(GContext *ctx, GRect b, const Printer *p) {
  const Theme *th = theme();
  const int thickness = 11, margin = 3;
  const int d = b.size.w;
  const int cx = d / 2;
  // Text keeps clear of the ring: widths come from the circle just inside it.
  const int edge = margin + thickness + 7;
  GColor accent = theme_state_color(p->state, false);

  draw_ring(ctx, grect_inset(b, GEdgeInsets(margin)), thickness, ring_permille(p), accent, th->track);

  // Position dots curve along the right-hand edge
  int n = model_count();
  GRect dots = grect_inset(b, GEdgeInsets(margin + thickness + 8));
  for (int i = 0; n > 1 && i < n; i++) {
    int32_t angle = DEG_TO_TRIGANGLE(90) + (2 * i - (n - 1)) * DEG_TO_TRIGANGLE(5) / 2;
    graphics_context_set_fill_color(ctx, i == s_index ? th->text : th->track);
    graphics_fill_circle(ctx, gpoint_from_polar(dots, GOvalScaleModeFitCircle, angle), i == s_index ? 3 : 2);
  }

  if (has_camera(p)) {  // Select opens it
    draw_chip(ctx, GRect(cx - 20, 21, 18, 18), p->kind, false);
    draw_icon(ctx, ICON_CAMERA, GPoint(cx + 5, 24), th->muted);
  } else {
    draw_chip(ctx, GRect(cx - 9, 21, 18, 18), p->kind, false);
  }
  int half = round_half_width(d - 2 * edge, 43 - edge, 57 - edge);
  draw_text_fit(ctx, p->name, fonts_get_system_font(FONT_KEY_GOTHIC_18_BOLD), GRect(cx - half, 37, half * 2, 22),
                GTextAlignmentCenter, th->text);

  draw_readout(ctx, GPoint(cx, 92), 150, p, accent, &READOUT_LARGE);

  static char secondary[MSG_LEN + 24];
  const char *primary = text_lines(p, secondary, sizeof(secondary));
  int y = 123;
  int line = d - 2 * (edge + 10);  // leaves room for the position dots
  draw_text_fit(ctx, primary, fonts_get_system_font(FONT_KEY_GOTHIC_18_BOLD), GRect(cx - line / 2, y, line, 22),
                GTextAlignmentCenter, th->text);
  y += 23;
  if (secondary[0]) {
    draw_text_fit(ctx, secondary, fonts_get_system_font(FONT_KEY_GOTHIC_14), GRect(cx - line / 2, y - 3, line, 18),
                  GTextAlignmentCenter, has_problem(p) || (p->flags & PF_STALE) ? accent : th->muted);
    y += 16;
  }

  // Stats: pairs centred either side of the middle, as many as fit above the
  // clock. They may come closer to the ring than the text above.
  const int clock_y = 212, row_h = 21, near = margin + thickness + 2;
  static Cell cells[MAX_CELLS];
  int count = build_cells(p, cells, false);
  GFont font = fonts_get_system_font(FONT_KEY_GOTHIC_18_BOLD);
  for (int i = 0; i < count && y + row_h <= clock_y + 4; i += 2, y += row_h) {
    int in_row = count - i > 1 ? 2 : 1;
    half = round_half_width(d - 2 * near, y + 3 - near, y + row_h - 4 - near);
    int w[2] = { 0, 0 };
    for (int k = 0; k < in_row; k++) {
      w[k] = ICON_SIZE + 5 + text_width(cells[i + k].text, font);
    }
    // Normally each half holds one stat; a wide one borrows from its neighbour.
    int spare = (2 * half - w[0] - w[1]) / 3;
    bool borrow = in_row == 2 && (w[0] > half - 4 || w[1] > half - 4);
    for (int k = 0; k < in_row; k++) {
      int x = cx - half + k * half + (half - w[k]) / 2;
      if (in_row == 1) {
        x = cx - w[k] / 2;
      } else if (borrow) {
        x = cx - half + spare + k * (w[0] + spare);
      }
      draw_icon(ctx, cells[i + k].icon, GPoint(x, y + (row_h - ICON_SIZE) / 2), th->muted);
      draw_text_fit(ctx, cells[i + k].text, font, GRect(x + ICON_SIZE + 5, y - 3, w[k] - ICON_SIZE - 4, 22),
                    GTextAlignmentLeft, th->text);
    }
  }
  ui_draw_round_clock(ctx, cx, clock_y);
}
#endif

static void canvas_update(Layer *layer, GContext *ctx) {
  const Theme *th = theme();
  GRect b = layer_get_bounds(layer);
  graphics_context_set_fill_color(ctx, th->surface);
  graphics_fill_rect(ctx, b, 0, GCornerNone);

  Printer *p = model_get(s_index);
  if (!p) {
#if defined(PBL_RECT)
    ui_draw_header(ctx, GRect(0, 0, b.size.w, HEADER_HEIGHT), "PrintPulse", th->text, -1, th->surface, true);
#endif
    graphics_context_set_text_color(ctx, th->muted);
    graphics_draw_text(ctx, "This printer was removed.", fonts_get_system_font(FONT_KEY_GOTHIC_18),
                       GRect(10, b.size.h / 2 - 20, b.size.w - 20, 40), GTextOverflowModeWordWrap,
                       GTextAlignmentCenter, NULL);
    return;
  }

#if defined(PBL_ROUND)
  draw_round(ctx, b, p);
#else
  bool compact = b.size.h < 200;
  GColor accent = theme_state_color(p->state, false);
  // Narrow screens give the printer name the clock's space.
  ui_draw_header(ctx, GRect(0, 0, b.size.w, HEADER_HEIGHT), p->name, th->text, p->kind, th->surface,
                 b.size.w >= 180);

  int d = compact ? 76 : 104;
  int t = compact ? 7 : 10;
  GRect ring = GRect((b.size.w - d) / 2, HEADER_HEIGHT + (compact ? 2 : 4), d, d);
  draw_ring(ctx, ring, t, ring_permille(p), accent, th->track);
  draw_readout(ctx, grect_center_point(&ring), d - 2 * t, p, accent, compact ? &READOUT_SMALL : &READOUT_MEDIUM);
  draw_page_dots(ctx, b, ring);
  if (has_camera(p)) {  // next to Select, which opens it
    draw_icon(ctx, ICON_CAMERA, GPoint(b.size.w - 30, ring.origin.y + ring.size.h / 2 - ICON_SIZE / 2), th->muted);
  }

  static char secondary[MSG_LEN + 24];
  const char *primary = text_lines(p, secondary, sizeof(secondary));
  int y = ring.origin.y + d + 2;
  draw_text_fit(ctx, primary, fonts_get_system_font(FONT_KEY_GOTHIC_18_BOLD), GRect(8, y, b.size.w - 16, 22),
                GTextAlignmentCenter, th->text);
  y += 22;

  if (secondary[0]) {
    draw_text_fit(ctx, secondary, fonts_get_system_font(FONT_KEY_GOTHIC_14), GRect(8, y - 2, b.size.w - 16, 18),
                  GTextAlignmentCenter, has_problem(p) || (p->flags & PF_STALE) ? accent : th->muted);
    y += 16;
  }

  // Stats grid, two columns
  static Cell cells[MAX_CELLS];
  int n = build_cells(p, cells, compact);
  int row_h = compact ? 20 : 21;
  int rows = (b.size.h - y - 2) / row_h;
  if (n > rows * 2) {
    n = rows * 2;
  }
  int col_w = (b.size.w - 16) / 2;
  GFont font = fonts_get_system_font(compact ? FONT_KEY_GOTHIC_14_BOLD : FONT_KEY_GOTHIC_18_BOLD);
  for (int i = 0; i < n; i++) {
    int cx = 8 + (i % 2) * col_w + 4;
    int cy = y + (i / 2) * row_h;
    draw_icon(ctx, cells[i].icon, GPoint(cx, cy + (row_h - ICON_SIZE) / 2), th->muted);
    draw_text_fit(ctx, cells[i].text, font,
                  GRect(cx + ICON_SIZE + 5, cy + (compact ? 0 : -3), col_w - ICON_SIZE - 8, 22),
                  GTextAlignmentLeft, th->text);
  }
#endif
}

static void up_click(ClickRecognizerRef recognizer, void *context) {
  app_note_user_activity();
  if (s_index > 0) {
    s_index--;
    layer_mark_dirty(s_canvas);
  }
}

static void down_click(ClickRecognizerRef recognizer, void *context) {
  app_note_user_activity();
  if (s_index < model_count() - 1) {
    s_index++;
    layer_mark_dirty(s_canvas);
  }
}

static void select_click(ClickRecognizerRef recognizer, void *context) {
  app_note_user_activity();
#if defined(HAS_CAMERA)
  if (has_camera(model_get(s_index))) {
    camera_window_push(s_index);
    return;
  }
#endif
  comm_request_refresh();
}

static void select_long_click(ClickRecognizerRef recognizer, void *context) {
  app_note_user_activity();
  open_job_actions();
}

static void click_config(void *context) {
  window_single_click_subscribe(BUTTON_ID_UP, up_click);
  window_single_click_subscribe(BUTTON_ID_DOWN, down_click);
  window_single_click_subscribe(BUTTON_ID_SELECT, select_click);
  window_long_click_subscribe(BUTTON_ID_SELECT, 500, select_long_click, NULL);
}

static void window_load(Window *window) {
  Layer *root = window_get_root_layer(window);
  s_canvas = layer_create(layer_get_bounds(root));
  layer_set_update_proc(s_canvas, canvas_update);
  layer_add_child(root, s_canvas);
}

static void window_unload(Window *window) {
  layer_destroy(s_canvas);
  s_canvas = NULL;
  list_window_select(s_index);
}

void detail_window_push(int index) {
  s_index = index;
  if (!s_window) {
    s_window = window_create();
    window_set_click_config_provider(s_window, click_config);
    window_set_window_handlers(s_window, (WindowHandlers){
      .load = window_load,
      .unload = window_unload,
    });
  }
  if (window_stack_contains_window(s_window)) {
    detail_window_refresh();
    return;
  }
  window_stack_push(s_window, true);
}

void detail_window_refresh(void) {
  if (!s_canvas) {
    return;
  }
  int n = model_count();
  if (s_index >= n && n > 0) {
    s_index = n - 1;
  }
  layer_mark_dirty(s_canvas);
}

void detail_window_destroy(void) {
  if (s_window) {
    window_destroy(s_window);
    s_window = NULL;
  }
}
