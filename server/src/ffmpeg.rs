//! Runs ffmpeg as a separate process: it is easy to stop, and we survive its crashes.

use std::{
    ffi::OsString,
    path::Path,
    process::{ExitStatus, Stdio},
};

use serde::Deserialize;
use tokio::{
    io::{AsyncBufReadExt, BufReader},
    process::Command,
};

/// Files round frame times. The browser looks this far past a mark, see `INSIDE_FRAME` in core.
const INSIDE_FRAME: f64 = 0.001;

/// Our times are rounded to it, and must not land before the keyframe.
const MICROSECOND: f64 = 0.000_001;

/// ffmpeg can open hundreds of formats, and each one is a place for a mistake. The site opens only
/// these, so a file with anything else did not come from it.
const FORMATS: &str = "mov,matroska,mpegts";
const DECODERS: &str = "h264,hevc,vp8,vp9,av1,libdav1d,prores,\
    aac,mp3,mp3float,opus,vorbis,flac,alac,ac3,eac3,dca,truehd,\
    pcm_s16le,pcm_s16be,pcm_s24le,pcm_s24be,pcm_s32le,pcm_s32be,pcm_f32le,pcm_f32be,\
    pcm_f64le,pcm_f64be,pcm_u8,pcm_s8,pcm_mulaw,pcm_alaw";

#[derive(Clone, Copy, Debug, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum Mode {
    Precise,
    Fast,
}

#[derive(Clone, Copy, Debug, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum Container {
    Mp4,
    Webm,
}

impl Container {
    pub const fn extension(self) -> &'static str {
        match self {
            Self::Mp4 => "mp4",
            Self::Webm => "webm",
        }
    }

    pub const fn mime(self) -> &'static str {
        match self {
            Self::Mp4 => "video/mp4",
            Self::Webm => "video/webm",
        }
    }
}

#[derive(Clone, Copy, Debug, Deserialize)]
pub struct Cut {
    /// Seconds. The times of the first frame of the clip and of the first frame after it.
    pub start: f64,
    pub end: f64,
    pub mode: Mode,
    pub container: Container,
}

impl Cut {
    pub fn is_valid(&self) -> bool {
        self.start.is_finite() && self.end.is_finite() && self.start >= 0.0 && self.end > self.start
    }

    pub fn length(&self) -> f64 {
        self.end - self.start
    }
}

/// Arguments go to ffmpeg as a list, not through a shell.
fn arguments(cut: &Cut, input: &Path, output: &Path) -> Vec<OsString> {
    // A frame at the start mark must get in, and a frame at the end mark must not.
    let start = match cut.mode {
        Mode::Precise => (cut.start - INSIDE_FRAME).max(0.0),
        // Looks for the keyframe at or before this time. If we ask for more than a hair later,
        // ffmpeg hides that hair, and the first frame with it.
        Mode::Fast => cut.start + MICROSECOND,
    };
    let length = cut.end - INSIDE_FRAME - start;

    let mut list: Vec<OsString> = Vec::new();
    let mut add = |items: &[&str]| list.extend(items.iter().map(OsString::from));
    add(&["-hide_banner", "-nostdin", "-loglevel", "error"]);
    add(&["-progress", "pipe:1", "-nostats"]);
    // A video can contain links. Only files on this disk may be read.
    add(&["-protocol_whitelist", "file"]);
    add(&["-format_whitelist", FORMATS]);
    add(&["-codec_whitelist", DECODERS]);
    add(&["-ss", &format!("{start:.6}"), "-i"]);
    list.push(input.into());

    let mut add = |items: &[&str]| list.extend(items.iter().map(OsString::from));
    add(&["-t", &format!("{length:.6}")]);
    add(&["-map", "0:v:0", "-map", "0:a:0?"]);
    add(&["-map_metadata", "-1", "-map_chapters", "-1"]);
    match (cut.mode, cut.container) {
        (Mode::Fast, _) => add(&["-c", "copy"]),
        (Mode::Precise, Container::Mp4) => {
            add(&["-c:v", "libx264", "-preset", "veryfast", "-crf", "18"]);
            add(&["-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "192k"]);
            // The default search never ends on some sounds, seen in ffmpeg 9.1 with frames.mp4.
            add(&["-aac_coder", "fast"]);
        }
        (Mode::Precise, Container::Webm) => {
            add(&["-c:v", "libvpx-vp9", "-crf", "24", "-b:v", "0"]);
            add(&["-deadline", "realtime", "-cpu-used", "6", "-row-mt", "1"]);
            add(&["-pix_fmt", "yuv420p", "-c:a", "libopus", "-b:a", "128k"]);
        }
    }
    if cut.container == Container::Mp4 {
        // The index goes first, so the clip starts playing before it is fully downloaded.
        add(&["-movflags", "+faststart"]);
    }
    add(&["-y"]);
    list.push(output.into());
    list
}

/// Trims the file and reports the share that is ready, from 0 to 1. Dropping the future kills ffmpeg.
pub async fn trim(
    cut: &Cut,
    input: &Path,
    output: &Path,
    on_progress: impl Fn(f64),
) -> std::io::Result<ExitStatus> {
    let mut child = Command::new("ffmpeg")
        .args(arguments(cut, input, output))
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::inherit())
        .kill_on_drop(true)
        .spawn()?;
    if let Some(stdout) = child.stdout.take() {
        let mut lines = BufReader::new(stdout).lines();
        while let Some(line) = lines.next_line().await? {
            if let Some(seconds) = progress_seconds(&line) {
                on_progress((seconds / cut.length()).clamp(0.0, 1.0));
            }
        }
    }
    child.wait().await
}

/// `out_time=00:00:05.200000` → 5.2
fn progress_seconds(line: &str) -> Option<f64> {
    let mut parts = line.strip_prefix("out_time=")?.split(':');
    let hours: f64 = parts.next()?.parse().ok()?;
    let minutes: f64 = parts.next()?.parse().ok()?;
    let seconds: f64 = parts.next()?.parse().ok()?;
    Some(hours * 3600.0 + minutes * 60.0 + seconds)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_progress() {
        assert_eq!(progress_seconds("out_time=01:02:03.500000"), Some(3723.5));
        assert_eq!(progress_seconds("out_time=N/A"), None);
        assert_eq!(progress_seconds("frame=12"), None);
    }

    #[test]
    fn refuses_impossible_ranges() {
        let cut = |start, end| Cut {
            start,
            end,
            mode: Mode::Fast,
            container: Container::Mp4,
        };
        assert!(cut(0.0, 1.0).is_valid());
        assert!(!cut(1.0, 1.0).is_valid());
        assert!(!cut(-1.0, 1.0).is_valid());
        assert!(!cut(0.0, f64::NAN).is_valid());
        assert!(!cut(0.0, f64::INFINITY).is_valid());
    }
}
