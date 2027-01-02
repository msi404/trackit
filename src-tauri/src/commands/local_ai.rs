use crate::{
    application::story::reviewer::Reviewer,
    error::{AppError, Result},
    infrastructure::ollama::Ollama,
};
use std::path::{Path, PathBuf};
use tauri::State;
use tokio::sync::{OnceCell, watch};

pub struct LocalAi {
    preference: PathBuf,
    enabled: watch::Sender<bool>,
    reviewer: OnceCell<Reviewer>,
}

impl LocalAi {
    pub fn load(directory: &Path) -> Self {
        let preference = directory.join("local-ai.enabled");
        let enabled = std::fs::read(&preference).is_ok_and(|value| value == b"on");
        Self {
            preference,
            enabled: watch::Sender::new(enabled),
            reviewer: OnceCell::new(),
        }
    }

    fn set(&self, enabled: bool) -> Result<bool> {
        let mut result = Ok(enabled);
        self.enabled.send_if_modified(|current| {
            if *current == enabled {
                return false;
            }
            if std::fs::write(&self.preference, if enabled { "on" } else { "off" }).is_err() {
                result = Err(AppError::AiPreference);
                return false;
            }
            *current = enabled;
            true
        });
        result
    }

    pub(super) fn check(&self) -> Result<()> {
        (*self.enabled.borrow())
            .then_some(())
            .ok_or(AppError::AiDisabled)
    }

    pub(super) async fn reviewer(&self) -> Result<&Reviewer> {
        self.reviewer
            .get_or_try_init(|| async { Ok(Reviewer::new(Ollama::new()?)) })
            .await
    }

    // Drop outstanding model requests when the user turns the feature off,
    // including requests started before navigating away from User stories.
    pub(super) async fn run<T>(&self, task: impl Future<Output = Result<T>>) -> Result<T> {
        let mut changes = self.enabled.subscribe();
        self.check()?;
        tokio::select! {
            biased;
            _ = changes.changed() => Err(AppError::AiDisabled),
            result = task => result,
        }
    }
}

#[tauri::command]
pub fn local_ai_enabled(ai: State<'_, LocalAi>) -> bool {
    *ai.enabled.borrow()
}

#[tauri::command]
pub fn set_local_ai(ai: State<'_, LocalAi>, enabled: bool) -> Result<bool> {
    ai.set(enabled)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn local_ai_requires_an_explicit_opt_in_and_cancels_on_disable() {
        let dir = tempfile::tempdir().unwrap();
        let ai = LocalAi::load(dir.path());
        assert_eq!(
            ai.run(async { ai.reviewer().await.map(|_| ()) }).await,
            Err(AppError::AiDisabled)
        );
        assert!(!ai.reviewer.initialized());
        ai.set(true).unwrap();
        assert!(LocalAi::load(dir.path()).check().is_ok());
        assert_eq!(ai.run(async { Ok(7) }).await, Ok(7));
        let in_flight = ai.run(async {
            ai.set(false)?;
            std::future::pending::<Result<()>>().await
        });
        assert_eq!(in_flight.await, Err(AppError::AiDisabled));
        assert_eq!(LocalAi::load(dir.path()).check(), Err(AppError::AiDisabled));
        std::fs::write(&ai.preference, "invalid").unwrap();
        assert_eq!(LocalAi::load(dir.path()).check(), Err(AppError::AiDisabled));
    }

    #[test]
    fn a_failed_save_does_not_enable_ai() {
        let dir = tempfile::tempdir().unwrap();
        let ai = LocalAi::load(&dir.path().join("missing"));
        assert_eq!(ai.set(true), Err(AppError::AiPreference));
        assert_eq!(ai.check(), Err(AppError::AiDisabled));
    }
}
