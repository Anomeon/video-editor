//! What the browser can ask for. `packages/engines` talks to it.

use std::{convert::Infallible, io};

use axum::{
    Json, Router,
    body::Body,
    extract::{Path, Query, Request, State},
    http::{HeaderMap, HeaderValue, StatusCode, header},
    response::{
        IntoResponse, Response, Sse,
        sse::{Event, KeepAlive},
    },
    routing::{delete, get, post},
};
use futures_util::{Stream, StreamExt, TryStreamExt};
use serde::Serialize;
use tokio::{fs::File, io::AsyncWriteExt};
use tokio_stream::wrappers::WatchStream;
use tokio_util::io::{ReaderStream, StreamReader};
use uuid::Uuid;

use crate::{
    ffmpeg::Cut,
    jobs::{Jobs, Limits, input_path},
};

const UPLOAD_TYPE: &str = "application/octet-stream";

pub fn router(limits: Limits) -> Router {
    Router::new()
        .route("/api/jobs", post(create))
        .route("/api/jobs/{id}", delete(remove))
        .route("/api/jobs/{id}/events", get(events))
        .route("/api/jobs/{id}/clip", get(clip))
        .with_state(Jobs::new(limits))
}

#[derive(Serialize)]
struct Created {
    id: Uuid,
}

/// Uploads a video and starts trimming it.
async fn create(
    State(jobs): State<Jobs>,
    Query(cut): Query<Cut>,
    request: Request,
) -> Result<(StatusCode, Json<Created>), StatusCode> {
    // Another site cannot send this type without our permission, and we never give it.
    if request.headers().get(header::CONTENT_TYPE) != Some(&HeaderValue::from_static(UPLOAD_TYPE)) {
        return Err(StatusCode::UNSUPPORTED_MEDIA_TYPE);
    }
    if !cut.is_valid() {
        return Err(StatusCode::BAD_REQUEST);
    }
    if declared_size(request.headers()).is_some_and(|size| size > jobs.limits.file_size) {
        return Err(StatusCode::PAYLOAD_TOO_LARGE);
    }
    let place = jobs.take_place().ok_or(StatusCode::SERVICE_UNAVAILABLE)?;
    let folder = tempfile::tempdir().map_err(internal)?;
    let written = save(
        request.into_body(),
        &input_path(&folder),
        jobs.limits.file_size,
    )
    .await
    .map_err(internal)?;
    if written > jobs.limits.file_size {
        return Err(StatusCode::PAYLOAD_TOO_LARGE);
    }
    let id = jobs.start(cut, folder, place);
    Ok((StatusCode::CREATED, Json(Created { id })))
}

fn declared_size(headers: &HeaderMap) -> Option<u64> {
    headers
        .get(header::CONTENT_LENGTH)?
        .to_str()
        .ok()?
        .parse()
        .ok()
}

/// Writes at most one byte over the limit, enough to notice that the file is too large.
async fn save(body: Body, path: &std::path::Path, limit: u64) -> io::Result<u64> {
    use tokio::io::AsyncReadExt;
    let stream = body.into_data_stream().map_err(io::Error::other);
    let mut reader = StreamReader::new(stream).take(limit + 1);
    let mut file = File::create(path).await?;
    let written = tokio::io::copy(&mut reader, &mut file).await?;
    file.flush().await?;
    Ok(written)
}

#[expect(clippy::needless_pass_by_value, reason = "used in map_err")]
fn internal(error: io::Error) -> StatusCode {
    eprintln!("Upload failed: {error}");
    StatusCode::INTERNAL_SERVER_ERROR
}

/// The current state, then every change of it.
async fn events(
    State(jobs): State<Jobs>,
    Path(id): Path<Uuid>,
) -> Result<Sse<impl Stream<Item = Result<Event, Infallible>>>, StatusCode> {
    let status = jobs.status(id).ok_or(StatusCode::NOT_FOUND)?;
    let stream = WatchStream::new(status)
        .filter_map(async |status| Event::default().json_data(status).ok().map(Ok));
    Ok(Sse::new(stream).keep_alive(KeepAlive::default()))
}

async fn clip(State(jobs): State<Jobs>, Path(id): Path<Uuid>) -> Result<Response, StatusCode> {
    let (path, cut) = jobs.clip(id).ok_or(StatusCode::NOT_FOUND)?;
    let file = File::open(path).await.map_err(internal)?;
    let size = file.metadata().await.map_err(internal)?.len();
    let headers = [
        (
            header::CONTENT_TYPE,
            HeaderValue::from_static(cut.container.mime()),
        ),
        (header::CONTENT_LENGTH, HeaderValue::from(size)),
        (header::CACHE_CONTROL, HeaderValue::from_static("no-store")),
    ];
    Ok((headers, Body::from_stream(ReaderStream::new(file))).into_response())
}

async fn remove(State(jobs): State<Jobs>, Path(id): Path<Uuid>) -> StatusCode {
    if jobs.remove(id) {
        StatusCode::NO_CONTENT
    } else {
        StatusCode::NOT_FOUND
    }
}

#[cfg(test)]
mod tests {
    use std::{path::Path, process::Command, time::Duration};

    use axum::http::Method;
    use serde_json::Value;
    use tower::ServiceExt;

    use super::*;

    const FAST: &str = "/api/jobs?start=4&end=8&mode=fast&container=mp4";

    fn request(method: Method, uri: &str, body: Body) -> Request {
        Request::builder()
            .method(method)
            .uri(uri)
            .header(header::CONTENT_TYPE, UPLOAD_TYPE)
            .body(body)
            .unwrap()
    }

    async fn send(app: &Router, method: Method, uri: &str, body: Body) -> (StatusCode, Vec<u8>) {
        let response = app
            .clone()
            .oneshot(request(method, uri, body))
            .await
            .unwrap();
        let status = response.status();
        let bytes = axum::body::to_bytes(response.into_body(), usize::MAX)
            .await
            .unwrap();
        (status, bytes.to_vec())
    }

    fn video() -> Body {
        let path = Path::new(env!("CARGO_MANIFEST_DIR")).join("../fixtures/frames.mp4");
        Body::from(std::fs::read(path).unwrap())
    }

    async fn upload(app: &Router, uri: &str, body: Body) -> String {
        let (status, bytes) = send(app, Method::POST, uri, body).await;
        assert_eq!(status, StatusCode::CREATED);
        let created: Value = serde_json::from_slice(&bytes).unwrap();
        format!("/api/jobs/{}", created["id"].as_str().unwrap())
    }

    /// Reads the events until the job ends, and returns the last one.
    async fn wait(app: &Router, job: &str) -> String {
        let uri = format!("{job}/events");
        let response = app
            .clone()
            .oneshot(request(Method::GET, &uri, Body::empty()))
            .await
            .unwrap();
        let mut stream = response.into_body().into_data_stream();
        while let Some(Ok(chunk)) = stream.next().await {
            let text = String::from_utf8_lossy(&chunk).into_owned();
            if !text.contains("running") {
                return text;
            }
        }
        String::new()
    }

    #[tokio::test]
    async fn trims_and_deletes() {
        let app = router(Limits::default());
        let job = upload(&app, FAST, video()).await;
        assert!(wait(&app, &job).await.contains("done"));

        let (status, bytes) = send(&app, Method::GET, &format!("{job}/clip"), Body::empty()).await;
        assert_eq!(status, StatusCode::OK);
        let folder = tempfile::tempdir().unwrap();
        let clip = folder.path().join("clip.mp4");
        std::fs::write(&clip, bytes).unwrap();
        let count = Command::new("ffprobe")
            .args(["-v", "error", "-select_streams", "v", "-count_frames"])
            .args(["-show_entries", "stream=nb_read_frames", "-of", "csv=p=0"])
            .arg(&clip)
            .output()
            .unwrap();
        assert_eq!(String::from_utf8_lossy(&count.stdout).trim(), "100");

        assert_eq!(
            send(&app, Method::DELETE, &job, Body::empty()).await.0,
            StatusCode::NO_CONTENT
        );
        let gone = send(&app, Method::GET, &format!("{job}/clip"), Body::empty()).await;
        assert_eq!(gone.0, StatusCode::NOT_FOUND);
    }

    #[tokio::test]
    async fn reports_a_file_that_is_not_a_video() {
        let app = router(Limits::default());
        let job = upload(&app, FAST, Body::from("not a video")).await;
        assert!(wait(&app, &job).await.contains("failed"));
    }

    /// Both files are fine for ffmpeg itself. It must not even try to read them here.
    #[tokio::test]
    async fn refuses_formats_that_the_site_does_not_open() {
        let app = router(Limits::default());
        let folder = tempfile::tempdir().unwrap();
        for (name, codec) in [("raw.mov", "rawvideo"), ("list.nut", "libx264")] {
            let path = folder.path().join(name);
            let made = Command::new("ffmpeg")
                .args([
                    "-v",
                    "error",
                    "-f",
                    "lavfi",
                    "-i",
                    "testsrc=s=64x64:d=1:r=5",
                ])
                .args(["-c:v", codec])
                .arg(&path)
                .status()
                .unwrap();
            assert!(made.success(), "{name}");
            let precise = "/api/jobs?start=0&end=1&mode=precise&container=mp4";
            let job = upload(&app, precise, Body::from(std::fs::read(&path).unwrap())).await;
            assert!(wait(&app, &job).await.contains("failed"), "{name}");
        }
    }

    #[tokio::test]
    async fn refuses_what_it_should_not_do() {
        let app = router(Limits {
            file_size: 10,
            ..Limits::default()
        });
        let too_large = send(&app, Method::POST, FAST, Body::from("more than ten")).await;
        assert_eq!(too_large.0, StatusCode::PAYLOAD_TOO_LARGE);

        let backwards = "/api/jobs?start=8&end=4&mode=fast&container=mp4";
        let refused = send(&app, Method::POST, backwards, Body::empty()).await;
        assert_eq!(refused.0, StatusCode::BAD_REQUEST);

        let foreign = Request::builder()
            .method(Method::POST)
            .uri(FAST)
            .header(header::CONTENT_TYPE, "text/plain")
            .body(Body::empty())
            .unwrap();
        let answer = app.oneshot(foreign).await.unwrap();
        assert_eq!(answer.status(), StatusCode::UNSUPPORTED_MEDIA_TYPE);
    }

    #[tokio::test]
    async fn a_deleted_job_frees_its_place() {
        let app = router(Limits {
            jobs: 1,
            ..Limits::default()
        });
        let job = upload(&app, FAST, video()).await;
        let refused = send(&app, Method::POST, FAST, video()).await;
        assert_eq!(refused.0, StatusCode::SERVICE_UNAVAILABLE);
        send(&app, Method::DELETE, &job, Body::empty()).await;
        upload(&app, FAST, video()).await;
    }

    #[tokio::test]
    async fn forgotten_jobs_disappear() {
        let app = router(Limits {
            keep: Duration::from_millis(50),
            ..Limits::default()
        });
        let job = upload(&app, FAST, video()).await;
        wait(&app, &job).await;
        tokio::time::sleep(Duration::from_millis(300)).await;
        let gone = send(&app, Method::DELETE, &job, Body::empty()).await;
        assert_eq!(gone.0, StatusCode::NOT_FOUND);
    }
}
