use serde::{Serialize, Serializer};
use thiserror::Error;

/// Fixed user-facing messages. Raw HTTP errors and credential values never cross IPC.
#[derive(Debug, Error, PartialEq)]
pub enum AppError {
    #[error("Local AI is off. Enable it in Jira settings to use story tools.")]
    AiDisabled,
    #[error("Trackit couldn’t save the Local AI setting. Try again.")]
    AiPreference,
    #[error(
        "Include the story requirements. Shorten long descriptions or focus on a smaller section."
    )]
    PlanInput,
    #[error(
        "The model returned an incomplete or repetitive plan. Try a narrower focus or a shorter story."
    )]
    PlanInvalid,
    #[error(
        "Enter a story and a subtask. Shorten longer drafts or remove extra context and try again."
    )]
    ReviewInput,
    #[error("Open Ollama on this PC and try again. Trackit only uses the local Ollama service.")]
    ModelOffline,
    #[error("Choose an installed local chat model. Refresh the model list and try again.")]
    ModelMissing,
    #[error(
        "Ollama could not finish generating. Shorten the input or retry after the model loads."
    )]
    ModelFailed,
    #[error(
        "The review was incomplete or its references could not be verified. Try again or shorten the input."
    )]
    ReviewInvalid,
    #[error("The local model is busy. Wait for it to finish and try again.")]
    ReviewBusy,
    #[error("This sprint snapshot changed. Reopen the KPI inputs and try again.")]
    StaleKpi,
    #[error(transparent)]
    Kpi(crate::domain::kpi::Invalid),
    #[error("Enter a Jira Cloud site such as team.atlassian.net.")]
    Site,
    #[error("Jira sign-in was cancelled.")]
    Cancelled,
    #[error("Could not open the system credentials prompt.")]
    Prompt,
    #[error("Enter your Atlassian email and a scoped Jira API token in the system prompt.")]
    Credentials,
    #[error("Connect Jira to load or refresh tickets.")]
    Disconnected,
    #[error("The system credential store could not read or save the connection.")]
    Vault,
    #[error("The saved workspace could not be opened or saved for this user.")]
    Storage,
    #[error(
        "Jira rejected the credentials. Check the site, email, token and expiration, then reconnect."
    )]
    Unauthorized,
    #[error("Jira denied read access. Check project permissions and token scopes.")]
    Forbidden,
    #[error("The Jira site or requested resource was not found.")]
    NotFound,
    #[error("Jira is limiting requests. Wait a moment and try again.")]
    RateLimit,
    #[error("Cannot reach Jira right now.")]
    Network,
    #[error("Jira returned incomplete or unexpected data. Refresh to try again.")]
    InvalidResponse,
    #[error("Even the reduced preview is too large. Open the original in Jira.")]
    ImageTooLarge,
    #[error("Jira has no smaller preview for this image. Open the original in Jira.")]
    NoThumbnail,
    #[error("Preview supports PNG, JPEG, GIF and WebP images. Open this file in Jira.")]
    UnsupportedImage,
    #[error("Trackit could not analyze this snapshot. Reopen Trackit to try again.")]
    Analysis,
    #[error("Select a valid Jira project and sprint.")]
    Scope,
    #[error("Unable to open that Jira page in your browser.")]
    Open,
}

impl Serialize for AppError {
    fn serialize<S: Serializer>(&self, serializer: S) -> std::result::Result<S::Ok, S::Error> {
        use serde::ser::SerializeStruct;
        let kind = match self {
            Self::Unauthorized | Self::Disconnected => "authentication",
            Self::Network => "network",
            Self::RateLimit => "rateLimit",
            _ => "other",
        };
        let mut error = serializer.serialize_struct("AppError", 2)?;
        error.serialize_field("kind", kind)?;
        error.serialize_field("message", &self.to_string())?;
        error.end()
    }
}

pub type Result<T> = std::result::Result<T, AppError>;
