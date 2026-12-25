# Test videos

| File                 | Format                                                                                          | Sound       |
| -------------------- | ----------------------------------------------------------------------------------------------- | ----------- |
| `frames.mp4`         | H.264, 320×180                                                                                  | AAC, beeps  |
| `frames.webm`        | VP8, 320×180                                                                                    | Opus, beeps |
| `rotated-silent.mp4` | H.264, 320×180 with a 90° rotation mark, as phones do. Players show it as 180×320               | none        |
| `full-range.webm`    | VP9, 320×180, 3 seconds, recorded by Chrome's `MediaRecorder` with the full range of brightness | none        |

All the others last 20 seconds at 25 frames per second:

- the frame number (0–499) is in the picture, as text and as ten squares at the bottom: white is 1, black is 0, the highest bit comes first;
- a keyframe every 4 seconds, at frames 0, 100, 200, 300 and 400. The background color changes there;
- a short beep starts at every whole second.

We made them ourselves in Chrome with Mediabunny, so there are no copyright limits.
