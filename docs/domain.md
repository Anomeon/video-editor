# Domain: how video works

We extend this file as we go. Markers:
- **[source]** confirmed by the linked documentation or article;
- **[measured]** we ran it ourselves, the text says where;
- **[verify]** common knowledge that we have not yet tested on our own files.

## Container and codec

- **Container** (MP4, MOV, MKV, WebM): a box with tracks and timestamps.
- **Codec** (H.264, HEVC, AV1, AAC): how the tracks themselves are compressed.
- The `.mp4` extension does not tell you what is inside. You have to inspect the file.
- **Remux**: move tracks into another container without compressing them again. Fast and lossless.

## Keyframes

Keyframes are the reason trimming is harder than it looks. [[source: Kapwing]](https://www.kapwing.com/blog/how-we-built-it-scaling-to-100k-projects-a-day/)

- **I-frame** (keyframe): a complete picture.
- **P-frame**: differences from previous frames.
- **B-frame**: differences from frames on both sides.
- **GOP**: the group from one keyframe to the next.

```text
I P P P P P P P I P P P P P P P I
^               ^               ^
can start       can start       can start
```

To show a frame in the middle of a GOP, you must decode everything from its keyframe. That is why seeking is not free.

The interval depends on the file: a fraction of a second, or 5–10 seconds. [[source: LosslessCut]](https://github.com/mifi/lossless-cut/blob/master/docs/troubleshooting.md)

A subtlety: not every I-frame is a safe starting point. The reliable one in H.264 is called IDR. **[verify]**

## Three ways to trim

We want to start at 12.5 s, and the keyframes are at 8 and 16 s:

| Method | Start | Speed | Quality |
|---|---|---|---|
| Without re-encoding | 8 s, earlier than wanted | very fast | original |
| With re-encoding | 12.5 s, frame-accurate | slow | small loss |
| Smart cut | 12.5 s | fast | loss only within 12.5–16 s |

- **Without re-encoding**, compressed data is simply copied (`-c copy`). You can only start at a keyframe.
- **With re-encoding**, ffmpeg decodes from 8 s, drops the extra part and compresses again from 12.5 s.
- **Smart cut**, our Hybrid mode, re-encodes the beginning and appends a copy of the rest. It is fragile: [there can be glitches at the join, and it does not work for every file](https://github.com/mifi/lossless-cut/issues/126).

## Can we just insert our own keyframe?

This is a limitation of compression, not of video itself. If every frame is stored whole, as in some editing formats, you can cut anywhere, but the file is much larger.

You cannot insert one keyframe at 12.5 s and append the rest unchanged:

- the following frames store differences from their **original** neighbours. After compression the new keyframe is slightly different, and the error carries on until the next keyframe; **[verify]**
- a frame may refer to several earlier frames, which are no longer in the new file. **[verify]**

So the whole piece up to the next keyframe (12.5–16 s) is re-encoded, and everything from 16 s is copied. That is smart cut. The hard part is the join: the new piece must use compression parameters compatible with the old one.

Another workaround is to keep the frames from 8 s and write "start showing at 12.5 s" into the file (an edit list, see below).

## Who does the compressing: processor or video chip

A video file can be read and compressed in two ways:

- **Software**: an ordinary program on the processor. ffmpeg includes such encoders (`libx264`, `libx265`), so a server **does not need a graphics card**. It works on any machine, and the time depends on the number of cores.
- **Hardware**: a separate block in the graphics card or chip. Usually much faster, but it exists only for some codecs.

Reading and compressing are separate abilities: a device may play a format and still be unable to produce it.

A site cannot reach either one directly. It can only ask for what the browser offers, so always ask first: `VideoDecoder.isConfigSupported()` and `VideoEncoder.isConfigSupported()`.

Example, 10-bit HEVC (iPhone HDR) on an M1 Pro: **[measured]**

| | Reads | Compresses |
|---|---|---|
| Chrome 159 | yes | no |
| ffmpeg, Apple's hardware encoder | not tested | yes |
| ffmpeg, processor only (`libx265`) | yes | yes |

The price of the processor is time. 4 seconds of generated 1080p video, ffmpeg limited to two threads of an M1 Pro: **[measured]**

| Encoder | Time |
|---|---|
| H.264, 8 bit, `libx264 -preset veryfast` | 1.4 s |
| HEVC, 10 bit, `libx265 -preset ultrafast` | 7.4 s |
| HEVC, 10 bit, `libx265 -preset veryfast` | 15.3 s |

Cloud processors are different, so measure again there. Smart cut needs this only for the short part before the first keyframe.

## Traps

- **Edit list.** An MP4 can hold extra frames plus a note saying "start showing later". Players that ignore the note show the extra part. The removed footage also stays in the file, which is a privacy issue. **[verify]**
- **Audio is cut differently.** AAC is stored in blocks of 1024 samples, about 21 ms at 48 kHz. Audio and video boundaries never match perfectly. **[verify]**
- **Variable frame rate (VFR).** Common in phone videos and screen recordings. Time cannot be computed as `frame number / fps`; use frame timestamps (PTS). **[verify]**
- **Fractional fps.** 29.97 is 30000/1001. Time is better stored as integers than as floats. **[verify]**
- **Rotation.** A phone may record a sideways picture and add a rotation tag, which is easy to lose on export. **[verify]**
- **`moov` at the end of an MP4.** Without the index at the start, a file is slower to begin playing over the network. `-movflags +faststart` fixes it. **[verify]**
- **Browser support.** HEVC from an iPhone does not play everywhere.

## To test by hand

- [ ] Start shift with `-c copy` on a file with rare keyframes
- [ ] Time and size: copying versus re-encoding
- [ ] How precisely the end of a clip can be set when copying
- [ ] How often keyframes occur in real files: phone, screen recording, downloaded video
- [ ] How Chrome, Safari and QuickTime handle an edit list
- [ ] Phone video: VFR, rotation, HEVC
