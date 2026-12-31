#pragma once
#include <pebble.h>

#define HEADER_HEIGHT 24
// Round screens: bands above and below the list, holding the summary and clock.
#define ROUND_BAND 40

void ui_init(void);
void ui_deinit(void);
void ui_refresh(void);
void ui_apply_theme(void);
void ui_toast(const char *text, GColor accent);

// Shared top bar: optional brand chip (kind < 0 hides it), title, optional
// clock and phone/sync indicators.
void ui_draw_header(GContext *ctx, GRect rect, const char *title, GColor title_color, int kind, GColor bg,
                    bool show_clock);

// Centred clock with the phone/sync indicators beside it, for round screens.
void ui_draw_round_clock(GContext *ctx, int center_x, int y);

void list_window_push(void);
void list_window_refresh(void);
void list_window_select(int index);
void list_window_apply_theme(void);
void list_window_destroy(void);

void detail_window_push(int index);
void detail_window_refresh(void);
void detail_window_destroy(void);

void camera_window_push(int index);
void camera_window_refresh(void);
void camera_window_destroy(void);
void camera_on_head(int32_t seq, int camera, int count, GSize size, const uint8_t *palette);
void camera_on_data(int32_t seq, int offset, const uint8_t *data, int length);
void camera_on_error(int32_t seq, const char *message);
