#include "app.h"
#include "comm.h"
#include "draw.h"
#include "model.h"
#include "theme.h"
#include "ui.h"

#define MAX_CELLS 6

typedef struct {
  IconId icon;
  char text[32];  // dual-nozzle text ("230°/230° | 215°/215°") needs more than 20 bytes
  bool wide;      // spans both grid columns (dual-nozzle cell only)
} Cell;

static Window *s_window;
static Layer *s_canvas;
static int s_index;
static ActionMenuLevel *s_action_root;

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

static int add_cell(Cell *cells, int n, IconId icon, const char *text, bool wide) {
  if (n >= MAX_CELLS) {
    return n;
  }
  cells[n].icon = icon;
  cells[n].wide = wide;
  strncpy(cells[n].text, text, sizeof(cells[n].text) - 1);
  cells[n].text[sizeof(cells[n].text) - 1] = '\0';
  return n + 1;
}

static int build_cells(const Printer *p, Cell *cells, bool compact) {
  char t[32];
  int n = 0;
  bool active = state_is_active(p->state);
  int32_t elapsed = printer_elapsed_now(p);
  if (active) {
    int32_t left = printer_time_left_now(p);
    if (left >= 0) {
      fmt_duration(t, sizeof(t), left);
      n = add_cell(cells, n, ICON_CLOCK, t, false);
    }
    time_t eta = printer_eta(p);
    if (eta > 0) {
      fmt_eta(t, sizeof(t), eta);
      n = add_cell(cells, n, ICON_FLAG, t, false);
    }
  } else if (elapsed > 0 && (p->state == PS_COMPLETE || p->state == PS_CANCELLED || p->state == PS_ERROR)) {
    fmt_duration(t, sizeof(t), elapsed);
    n = add_cell(cells, n, ICON_HOURGLASS, t, false);
  }
  // Dual-nozzle printers (second nozzle present) show both temperatures in
  // one wide cell, main first: "230°/230° | 215°/215°". A main-nozzle
  // TEMP_NONE still renders as "--" via fmt_temp, so a deputy-only report
  // is not hidden. Single-nozzle printers are unchanged.
  if (p->nozzle != TEMP_NONE || p->nozzle2 != TEMP_NONE) {
    if (p->nozzle2 != TEMP_NONE) {
      char t1[16], t2[16];
      fmt_temp(t1, sizeof(t1), p->nozzle, p->nozzle_target, !compact);
      fmt_temp(t2, sizeof(t2), p->nozzle2, p->nozzle2_target, !compact);
      snprintf(t, sizeof(t), "%s | %s", t1, t2);
      n = add_cell(cells, n, ICON_NOZZLE, t, true);
    } else {
      fmt_temp(t, sizeof(t), p->nozzle, p->nozzle_target, !compact);
      n = add_cell(cells, n, ICON_NOZZLE, t, false);
    }
  }
  if (p->bed != TEMP_NONE) {
    fmt_temp(t, sizeof(t), p->bed, p->bed_target, !compact);
    n = add_cell(cells, n, ICON_BED, t, false);
  }
  if (p->layer >= 0) {
    if (p->layer_total > 0) {
      snprintf(t, sizeof(t), "%d/%d", p->layer, p->layer_total);
    } else {
      snprintf(t, sizeof(t), "%d", p->layer);
    }
    n = add_cell(cells, n, ICON_LAYERS, t, false);
  }
  if (active && elapsed >= 0) {
    fmt_duration(t, sizeof(t), elapsed);
    n = add_cell(cells, n, ICON_HOURGLASS, t, false);
  }
  return n;
}

static void draw_center(GContext *ctx, GRect ring, int t, const Printer *p, GColor accent, bool compact) {
  const Theme *th = theme();
  GPoint c = grect_center_point(&ring);

  if (state_is_active(p->state) && p->progress >= 0) {
    char num[6];
    snprintf(num, sizeof(num), "%d", p->progress / 10);
    GFont nf = fonts_get_system_font(compact ? FONT_KEY_LECO_26_BOLD_NUMBERS_AM_PM : FONT_KEY_LECO_32_BOLD_NUMBERS);
    GFont pf = fonts_get_system_font(compact ? FONT_KEY_GOTHIC_14_BOLD : FONT_KEY_GOTHIC_18_BOLD);
    int num_w = text_width(num, nf);
    int pct_w = text_width("%", pf);
    int num_h = compact ? 26 : 32;
    int x = c.x - (num_w + pct_w + 1) / 2;
    int y = c.y - num_h / 2 - (compact ? 8 : 10);
    graphics_context_set_text_color(ctx, th->text);
    graphics_draw_text(ctx, num, nf, GRect(x, y, num_w + 4, num_h + 8), GTextOverflowModeWordWrap,
                       GTextAlignmentLeft, NULL);
    graphics_context_set_text_color(ctx, th->muted);
    int py = y + num_h - (compact ? 14 : 18);
    graphics_draw_text(ctx, "%", pf, GRect(x + num_w + 1, py, pct_w + 4, 24), GTextOverflowModeWordWrap,
                       GTextAlignmentLeft, NULL);
    if (p->flags & PF_ESTIMATED) {
      graphics_draw_text(ctx, "~", pf, GRect(x - 12, py, 12, 24), GTextOverflowModeWordWrap, GTextAlignmentLeft,
                         NULL);
    }
  } else if (p->state == PS_IDLE && p->nozzle != TEMP_NONE) {
    char temp[12];
    snprintf(temp, sizeof(temp), "%d°", p->nozzle);
    graphics_context_set_text_color(ctx, th->text);
    graphics_draw_text(ctx, temp, fonts_get_system_font(compact ? FONT_KEY_GOTHIC_24_BOLD : FONT_KEY_GOTHIC_28_BOLD),
                       GRect(ring.origin.x, c.y - (compact ? 22 : 27), ring.size.w, 34), GTextOverflowModeWordWrap,
                       GTextAlignmentCenter, NULL);
  } else {
    draw_state_glyph(ctx, p->state, GPoint(c.x, c.y - (compact ? 7 : 9)), compact ? 9 : 12, accent);
  }

#if defined(PBL_ROUND)
  // Round only: merge the remaining time into the state line, which sits
  // at the widest chord of the circle ("Printing - 47m left"), so the
  // bottom stats column can drop its time-left cell and reserve that
  // row. Same value/conditions as the time-left cell in build_cells()
  // (active, printer_time_left_now() >= 0, fmt_duration formatting);
  // no "~" suffix here (the percent already carries the estimate).
  // Applies to every active state (Printing/Paused/Preparing/Attention)
  // with a time-left, not Printing-only. No time-left, or a non-active
  // state: the plain state label, exactly as before. Same font, colour,
  // box and position as the plain label; draw_text_fit truncates an
  // over-long label instead of overflowing toward the page dots.
  char merged_label[48];
  const char *label = state_label(p->state);
  if (state_is_active(p->state)) {
    int32_t left = printer_time_left_now(p);
    if (left >= 0) {
      char dur[20];
      fmt_duration(dur, sizeof(dur), left);
      snprintf(merged_label, sizeof(merged_label), "%s - %s left", label, dur);
      label = merged_label;
    }
  }
#else
  const char *label = state_label(p->state);
#endif
  draw_text_fit(ctx, label, fonts_get_system_font(compact ? FONT_KEY_GOTHIC_14 : FONT_KEY_GOTHIC_14_BOLD),
                GRect(ring.origin.x + t, c.y + (compact ? 6 : 10), ring.size.w - 2 * t, 18), GTextAlignmentCenter,
                accent);
}

static void draw_page_dots(GContext *ctx, GRect b, GRect ring) {
  int n = model_count();
  if (n < 2) {
    return;
  }
  const Theme *th = theme();
  int spacing = 9;
#if defined(PBL_ROUND)
  int x = b.size.w - 16;
#else
  int x = b.size.w - 8;
#endif
  int y = ring.origin.y + ring.size.h / 2 - (n - 1) * spacing / 2;
  for (int i = 0; i < n; i++) {
    graphics_context_set_fill_color(ctx, i == s_index ? th->text : th->track);
    graphics_fill_circle(ctx, GPoint(x, y + i * spacing), i == s_index ? 3 : 2);
  }
}

static const char *kind_name(uint8_t kind) {
  switch (kind) {
    case KIND_KLIPPER: return "Klipper";
    case KIND_BAMBU: return "Bambu Lab";
    case KIND_PRUSA: return "Prusa";
    default: return "Printer";
  }
}

#if defined(PBL_ROUND)
// Icon+text row shared by the gap lines and the round stats column, so both
// align identically. Measurement behind the +7: Pebble draws GOTHIC_18 glyph
// ink starting ~7 px below the text box top, cap centre ~12 px below it, while
// a 12 px icon's ink centre is its origin + 6 px. The icon origin must
// therefore sit 7 px below the text box top (icon centre = text_y + 13,
// text ink centre = text_y + 12). The round stats rows already did this
// (icon at row_y + 4, text box at row_y - 3); the gap lines used icon at
// text_y + 3 and sat ~3-4 px high. Measured on gabbro emulator screenshots
// before the fix: gap icon ink centre y=61 vs text ink centre y=64-65;
// bottom rows y=192 vs y=191 (aligned). The text box height (22) only bounds
// wrapping; single-line glyph placement depends on its top, so it is the
// same for both sites.
static void draw_stat_row(GContext *ctx, IconId icon, const char *text, GFont font, int x, int text_y,
                          int text_w, GColor icon_color, GColor text_color) {
  draw_icon(ctx, icon, GPoint(x, text_y + 7), icon_color);
  draw_text_fit(ctx, text, font, GRect(x + ICON_SIZE + 5, text_y, text_w, 22), GTextAlignmentLeft,
                text_color);
}
#endif  // PBL_ROUND (both call sites are round-only; avoids an unused-function
        // warning on rectangular platforms)

static void canvas_update(Layer *layer, GContext *ctx) {
  const Theme *th = theme();
  GRect b = layer_get_bounds(layer);
  graphics_context_set_fill_color(ctx, th->surface);
  graphics_fill_rect(ctx, b, 0, GCornerNone);

  Printer *p = model_get(s_index);
  if (!p) {
    ui_draw_header(ctx, GRect(0, 0, b.size.w, HEADER_HEIGHT), "PrintPulse", th->text, -1, th->surface, true);
    graphics_context_set_text_color(ctx, th->muted);
    graphics_draw_text(ctx, "This printer was removed.", fonts_get_system_font(FONT_KEY_GOTHIC_18),
                       GRect(10, b.size.h / 2 - 20, b.size.w - 20, 40), GTextOverflowModeWordWrap,
                       GTextAlignmentCenter, NULL);
    return;
  }

  bool compact = b.size.h < 200;
  GColor accent = theme_state_color(p->state, false);
#if defined(PBL_ROUND)
  // Round: no full-width header bar (its corners sit outside the circle).
  // The printer name is drawn centred inside the ring, below, and the
  // perimeter ring hugs the round display. `compact` never applies: the
  // round branch replaces d/t entirely and draw_center runs non-compact.
  compact = false;
  int t = 10;
  GRect ring = GRect(4, 4, 252, 252);
#else
  // Narrow screens give the printer name the clock's space.
  ui_draw_header(ctx, GRect(0, 0, b.size.w, HEADER_HEIGHT), p->name, th->text, p->kind, th->surface,
                 b.size.w >= 180);

  int d = compact ? 76 : 104;
  int t = compact ? 7 : 10;
  GRect ring = GRect((b.size.w - d) / 2, HEADER_HEIGHT + (compact ? 2 : 4), d, d);
#endif
  int permille = 0;
  if (p->state == PS_COMPLETE) {
    permille = 1000;
  } else if (p->progress > 0 && (state_is_active(p->state) || p->state == PS_ERROR || p->state == PS_CANCELLED)) {
    permille = p->progress;
  }
  draw_ring(ctx, ring, t, permille, accent, th->track);
#if defined(PBL_ROUND)
  // Printer name inside the ring top: at y=28–52 the half-chord is ~94 px,
  // so a centred 180 px box stays inside the circle.
  draw_text_fit(ctx, p->name, fonts_get_system_font(FONT_KEY_GOTHIC_18_BOLD),
                GRect(40, 28, 180, 24), GTextAlignmentCenter, th->text);
#endif
  draw_center(ctx, ring, t, p, accent, compact);
#if defined(PBL_ROUND)
  // Gap lines between the name (ends y=52) and the centre percent (starts
  // y=104): 52 px, i.e. three 18 px lines at a 17 px pitch. These are the
  // values the rectangular grid shows that the round below-centre column
  // drops: ETA, layers, elapsed — in that order, using the exact
  // formatting/conditions of build_cells() (fmt_eta over printer_eta(),
  // "%d/%d" layers, fmt_duration over printer_elapsed_now()). A line is
  // omitted entirely when its value is absent (ETA only when active with
  // printer_eta() > 0 — printer_eta() is PRINTING-only with time_left >= 0;
  // layers only with layer_total > 0; elapsed only when > 0) and the
  // remaining lines collapse upward, so there is never a blank line. The
  // rectangular ETA cell has no "~" handling, so none is added here.
  // Widths are the inner-circle chord at each line's top edge (inner
  // radius 116, centre 130,130) less margin; page dots at x=244 clear
  // every line. Percent, name and ring are untouched.
  {
    Cell gap[MAX_CELLS];
    int gn = 0;
    char gt[20];
    bool active = state_is_active(p->state);
    if (active) {
      time_t eta = printer_eta(p);
      if (eta > 0) {
        fmt_eta(gt, sizeof(gt), eta);
        gn = add_cell(gap, gn, ICON_FLAG, gt, false);
      }
    }
    if (p->layer >= 0 && p->layer_total > 0) {
      snprintf(gt, sizeof(gt), "%d/%d", p->layer, p->layer_total);
      gn = add_cell(gap, gn, ICON_LAYERS, gt, false);
    }
    int32_t gelapsed = printer_elapsed_now(p);
    if (gelapsed > 0) {
      fmt_duration(gt, sizeof(gt), gelapsed);
      gn = add_cell(gap, gn, ICON_HOURGLASS, gt, false);
    }
    // Bold + primary text colour: the regular/muted combination was hard
    // to read against the surface in both themes (see draw_stat_row note).
    GFont gfont = fonts_get_system_font(FONT_KEY_GOTHIC_18_BOLD);
    int cap[3] = {158, 184, 200};
    for (int i = 0; i < gn && i < 3; i++) {
      int tw = text_width(gap[i].text, gfont) + 4;
      int avail = cap[i] - ICON_SIZE - 5;
      if (tw > avail) {
        tw = avail;
      }
      int total = ICON_SIZE + 5 + tw;
      int cx = b.size.w / 2 - total / 2;
      int cy = 52 + i * 17;
      draw_stat_row(ctx, gap[i].icon, gap[i].text, gfont, cx, cy, tw, th->text, th->text);
    }
  }
#endif
  draw_page_dots(ctx, b, ring);

  // File name (or the problem, when there is one and no file)
  bool problem = p->state == PS_ERROR || p->state == PS_OFFLINE || p->state == PS_ATTENTION;
  const char *primary = p->file;
  bool message_used = false;
  if (!primary[0]) {
    if (problem && p->message[0]) {
      primary = p->message;
      message_used = true;
    } else if (p->state == PS_IDLE) {
      primary = "Ready to print";
    } else {
      primary = kind_name(p->kind);
    }
  }
#if defined(PBL_ROUND)
  // Inside the ring, below the centre content (state label ends ~y=158).
  // Shifted up 6 px from 160 (measured 15 Dec 2026 on screenshot 25):
  // the bottom (bed) icon's base ended at y=238 while the ring's inner
  // edge at its leftmost x (88) is y=238, i.e. flush/touching. Shifting
  // only this block (file + secondary + stats) up 6 px. Dropping the
  // time-left stats row moved the bed row up one more pitch, so its
  // base now ends at ~y=212 (measured on screenshot 35), ~26 px clear
  // of the ring at that x, while the
  // percent and state label stay put: state-label ink ends at y=155 and
  // the shifted file ink starts at y=161, a 5 px ink gap, so nothing
  // overlaps or crowds. Name/gap lines above the percent are untouched.
  int y = 154;
  draw_text_fit(ctx, primary, fonts_get_system_font(FONT_KEY_GOTHIC_18_BOLD), GRect(30, y, 200, 22),
                GTextAlignmentCenter, th->text);
#else
  int y = ring.origin.y + d + 2;
  draw_text_fit(ctx, primary, fonts_get_system_font(FONT_KEY_GOTHIC_18_BOLD), GRect(8, y, b.size.w - 16, 22),
                GTextAlignmentCenter, th->text);
#endif
  y += 22;

  char secondary[MSG_LEN + 24] = "";
  if (p->flags & PF_STALE) {
    char seen[12];
    fmt_clock(seen, sizeof(seen), p->updated);
    snprintf(secondary, sizeof(secondary), "Can't reach printer · seen %s", seen);
  } else if (p->message[0] && !message_used) {
    snprintf(secondary, sizeof(secondary), "%s", p->message);
  }
  if (secondary[0]) {
#if defined(PBL_ROUND)
    draw_text_fit(ctx, secondary, fonts_get_system_font(FONT_KEY_GOTHIC_14), GRect(40, y - 2, 180, 18),
                  GTextAlignmentCenter, problem || (p->flags & PF_STALE) ? accent : th->muted);
#else
    draw_text_fit(ctx, secondary, fonts_get_system_font(FONT_KEY_GOTHIC_14), GRect(8, y - 2, b.size.w - 16, 18),
                  GTextAlignmentCenter, problem || (p->flags & PF_STALE) ? accent : th->muted);
#endif
    y += 16;
  }

  // Stats: two-column grid on rectangles; a single centred column of up to
  // 3 rows on round (the 2-column grid's bottom rows would sit in the
  // narrowing bottom chord). Rows are centred as icon+text units.
  Cell cells[MAX_CELLS];
  int n = build_cells(p, cells, compact);
  int row_h = compact ? 20 : 21;
  GFont font = fonts_get_system_font(compact ? FONT_KEY_GOTHIC_14_BOLD : FONT_KEY_GOTHIC_18_BOLD);
#if defined(PBL_ROUND)
  // Round: the ETA cell is dropped here (it duplicates time-left); ETA,
  // layers and elapsed are shown instead in the gap lines above the
  // centre percent. The time-left cell (ICON_CLOCK) is dropped here too:
  // the merged state line above ("Printing - 47m left") is now the
  // single source of remaining time on round, so the column below is
  // nozzle and bed only. Rows stay above the bottom ring arc — a 4th row
  // lands on the track and reads badly (checked).
  Cell shown[MAX_CELLS];
  int sn = 0;
  bool clock_dropped = false;
  for (int i = 0; i < n; i++) {
    if (cells[i].icon == ICON_FLAG) {
      continue;
    }
    if (cells[i].icon == ICON_CLOCK) {
      clock_dropped = true;
      continue;
    }
    shown[sn++] = cells[i];
  }
  n = sn;
  if (n > 3) {
    n = 3;
  }
  // Reserve the freed row: where a clock cell was dropped, cap the
  // column at 2 rows (nozzle, bed) and do not let layers/elapsed
  // backfill into the 3rd row — that row is reserved for the future
  // dual-nozzle row. States with no clock cell keep the existing cap
  // (3 rows, 2 with a secondary line).
  // Dual-nozzle display rides in the nozzle cell's row, not the
  // reserved row: build_cells() emits one wide dual cell in place of
  // the single nozzle cell, so the column stays [dual, bed] with no
  // duplicated nozzle temps and no extra row. The reserved 3rd row
  // stays reserved. A below-state-line dual row was built and shot
  // in the emulator (rd05 experiment) and rejected: the line itself
  // fit (ink y=164-176, 8 px clear of the state label), but shifting
  // the file/stats block down 25 px to make room put the 2nd stats
  // row on the bottom ring track (layers ink to y=237, straddling
  // the track band), and the 5 px state-label/file ink gap leaves
  // no room to insert a 22 px line without that shift.
  if (clock_dropped && n > 2) {
    n = 2;
  }
  // With a secondary line, only 2 rows fit inside the ring without the
  // last row landing on the bottom arc. The 6 px upward shift of the
  // block above must not relax this cap: reserve the shift as well, so
  // the cap is identical to the unshifted layout (3 rows without a
  // secondary line, 2 with one).
  int max_rows = (b.size.h - y - 2 - 6) / row_h;
  if (n > max_rows) {
    n = max_rows;
  }
  for (int i = 0; i < n; i++) {
    int tw = text_width(shown[i].text, font);
    int total = ICON_SIZE + 5 + tw;
    int cx = b.size.w / 2 - total / 2;
    int cy = y + i * row_h;
    // Same geometry as before (icon at cy + 4, text box at cy - 3), now
    // through the shared helper so gap and stats rows cannot drift apart.
    draw_stat_row(ctx, shown[i].icon, shown[i].text, font, cx, cy - 3, tw + 4, th->muted, th->text);
  }
#else
  // Stats grid, two columns; a wide (dual-nozzle) cell takes a whole row.
  int rows = (b.size.h - y - 2) / row_h;
  int col_w = (b.size.w - 16) / 2;
  int row = 0, col = 0;
  for (int i = 0; i < n && row < rows; i++) {
    if (cells[i].wide && col != 0) {
      row++;
      col = 0;
      if (row >= rows) {
        break;
      }
    }
    int cx, text_w;
    if (cells[i].wide) {
      cx = 8 + 4;
      text_w = b.size.w - 37;  // text ends at the same right margin as a normal cell
    } else {
      cx = 8 + col * col_w + 4;
      text_w = col_w - ICON_SIZE - 8;
    }
    int cy = y + row * row_h;
    draw_icon(ctx, cells[i].icon, GPoint(cx, cy + (row_h - ICON_SIZE) / 2), th->muted);
    draw_text_fit(ctx, cells[i].text, font,
                  GRect(cx + ICON_SIZE + 5, cy + (compact ? 0 : -3), text_w, 22),
                  GTextAlignmentLeft, th->text);
    if (cells[i].wide) {
      row++;
      col = 0;
    } else if (++col == 2) {
      col = 0;
      row++;
    }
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
