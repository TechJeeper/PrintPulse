#pragma once
#include <pebble.h>

// AppMessage protocol, keep in sync with CMD/ACTION in src/pkjs/model.js
enum {
  CMD_SYNC_BEGIN = 1,   // phone -> watch: a poll started
  CMD_PRINTER = 2,      // phone -> watch: one printer record
  CMD_SYNC_DONE = 3,    // phone -> watch: poll finished, carries Count
  CMD_SETTINGS = 4,     // phone -> watch: user settings
  CMD_REFRESH = 5,      // watch -> phone: poll now
  CMD_NOTICE = 6,       // phone -> watch: short toast (Message)
  CMD_ACTION = 7,       // watch -> phone: pause/resume/stop (Index, Action)
  CMD_CAMERA = 8,       // watch -> phone: picture wanted (Index, Camera, Width, Height, Seq)
  CMD_CAMERA_HEAD = 9,  // phone -> watch: size and Palette of the picture that follows
  CMD_CAMERA_DATA = 10, // phone -> watch: a piece of it (Offset, Data)
  CMD_CAMERA_ERROR = 11, // phone -> watch: no picture, Message says why
};

enum {
  ACTION_PAUSE = 1,
  ACTION_RESUME = 2,
  ACTION_STOP = 3,
};

void comm_init(void);
void comm_request_refresh(void);
void comm_send_action(int index, int action);
// Ask for a picture; index -1 cancels. False when it couldn't be sent.
bool comm_request_camera(int index, int camera, GSize size, int32_t seq);
