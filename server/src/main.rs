//! Trims videos with native ffmpeg. The browser uploads a file, watches the progress and downloads
//! the clip. For now it listens only on this computer, see docs/security.md.

mod api;
mod ffmpeg;
mod jobs;

use std::{env, io, net::Ipv4Addr};

use tokio::{
    net::TcpListener,
    signal::{
        ctrl_c,
        unix::{SignalKind, signal},
    },
};

const DEFAULT_PORT: u16 = 4180;

#[tokio::main]
async fn main() -> io::Result<()> {
    let port = env::var("PORT")
        .ok()
        .and_then(|port| port.parse().ok())
        .unwrap_or(DEFAULT_PORT);
    let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, port)).await?;
    println!("Listening on http://{}", listener.local_addr()?);
    // Stopping drops all the jobs: it kills ffmpeg and deletes the uploaded files.
    tokio::select! {
        result = axum::serve(listener, api::router(jobs::Limits::default())) => result,
        result = stop_signal() => result,
    }
}

/// Ctrl+C in the terminal, or a polite request from the system.
async fn stop_signal() -> io::Result<()> {
    let mut terminate = signal(SignalKind::terminate())?;
    tokio::select! {
        result = ctrl_c() => result,
        _ = terminate.recv() => Ok(()),
    }
}
