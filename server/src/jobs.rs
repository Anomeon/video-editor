//! Jobs live in memory, their files in a temporary folder. Both disappear together: when the browser
//! deletes the job, when its time is up, or when the server stops.

use std::{
    collections::HashMap,
    io,
    path::PathBuf,
    sync::{Arc, Mutex, MutexGuard, PoisonError},
    time::Duration,
};

use serde::Serialize;
use tempfile::TempDir;
use tokio::{
    sync::{OwnedSemaphorePermit, Semaphore, watch},
    task::AbortHandle,
    time::{sleep, timeout},
};
use uuid::Uuid;

use crate::ffmpeg::{self, Cut};

#[derive(Clone, Copy, Debug)]
pub struct Limits {
    pub file_size: u64,
    /// How many ffmpeg processes work at once. The others wait.
    pub exports: usize,
    /// Jobs with files on disk, including finished ones.
    pub jobs: usize,
    pub export_time: Duration,
    /// How long the files stay after the export.
    pub keep: Duration,
}

impl Default for Limits {
    fn default() -> Self {
        Self {
            file_size: 1024 * 1024 * 1024,
            exports: 2,
            jobs: 8,
            export_time: Duration::from_mins(10),
            keep: Duration::from_mins(10),
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
#[serde(tag = "state", rename_all = "lowercase")]
pub enum Status {
    Running { progress: f64 },
    Done,
    Failed,
}

struct Job {
    cut: Cut,
    _place: Place,
    folder: TempDir,
    status: watch::Receiver<Status>,
    worker: AbortHandle,
}

impl Drop for Job {
    fn drop(&mut self) {
        // Stops ffmpeg too. The folder is deleted right after.
        self.worker.abort();
    }
}

/// A place for one more job. Taken before the upload, so that uploads are limited too.
pub type Place = OwnedSemaphorePermit;

#[derive(Clone)]
pub struct Jobs {
    pub limits: Limits,
    list: Arc<Mutex<HashMap<Uuid, Job>>>,
    exports: Arc<Semaphore>,
    places: Arc<Semaphore>,
}

impl Jobs {
    pub fn new(limits: Limits) -> Self {
        Self {
            limits,
            list: Arc::default(),
            exports: Arc::new(Semaphore::new(limits.exports)),
            places: Arc::new(Semaphore::new(limits.jobs)),
        }
    }

    pub fn take_place(&self) -> Option<Place> {
        Arc::clone(&self.places).try_acquire_owned().ok()
    }

    /// Starts trimming a file that is already in the folder.
    pub fn start(&self, cut: Cut, folder: TempDir, place: Place) -> Uuid {
        // A random name that cannot be guessed. It is the only key to the clip.
        let id = Uuid::new_v4();
        let (sender, status) = watch::channel(Status::Running { progress: 0.0 });
        let (input, output) = (input_path(&folder), output_path(&folder, cut));
        let jobs = self.clone();
        // Holding the list keeps the worker from finishing before its job is there.
        let mut list = self.lock();
        let worker = tokio::spawn(async move {
            let result = jobs.export(cut, input, output, &sender).await;
            if let Err(error) = &result {
                eprintln!("Job {id}: {error}");
            }
            sender.send_replace(if result.is_ok() {
                Status::Done
            } else {
                Status::Failed
            });
            sleep(jobs.limits.keep).await;
            jobs.remove(id);
        })
        .abort_handle();
        list.insert(
            id,
            Job {
                cut,
                _place: place,
                folder,
                status,
                worker,
            },
        );
        id
    }

    async fn export(
        &self,
        cut: Cut,
        input: PathBuf,
        output: PathBuf,
        status: &watch::Sender<Status>,
    ) -> io::Result<()> {
        let _turn = self.exports.acquire().await.map_err(io::Error::other)?;
        let report = |progress| {
            status.send_replace(Status::Running { progress });
        };
        let exit = timeout(
            self.limits.export_time,
            ffmpeg::trim(&cut, &input, &output, report),
        )
        .await
        .map_err(|_| io::Error::from(io::ErrorKind::TimedOut))??;
        if exit.success() {
            Ok(())
        } else {
            Err(io::Error::other(format!("ffmpeg stopped with {exit}")))
        }
    }

    pub fn status(&self, id: Uuid) -> Option<watch::Receiver<Status>> {
        self.lock().get(&id).map(|job| job.status.clone())
    }

    /// The finished clip.
    pub fn clip(&self, id: Uuid) -> Option<(PathBuf, Cut)> {
        let list = self.lock();
        let job = list.get(&id)?;
        let is_done = *job.status.borrow() == Status::Done;
        is_done.then(|| (output_path(&job.folder, job.cut), job.cut))
    }

    /// Stops the export if it is still running, and deletes the files.
    pub fn remove(&self, id: Uuid) -> bool {
        let job = self.lock().remove(&id);
        job.is_some()
    }

    fn lock(&self) -> MutexGuard<'_, HashMap<Uuid, Job>> {
        // The map stays usable even if another thread panicked while holding it.
        self.list.lock().unwrap_or_else(PoisonError::into_inner)
    }
}

// We choose the names ourselves and never use the visitor's.
pub fn input_path(folder: &TempDir) -> PathBuf {
    folder.path().join("input")
}

fn output_path(folder: &TempDir, cut: Cut) -> PathBuf {
    folder
        .path()
        .join("clip")
        .with_extension(cut.container.extension())
}
