use serde::{Serialize, Serializer};
use thiserror::Error;

/// Fixed user-facing messages. Raw HTTP errors and credential values never cross IPC.
#[derive(Debug, Error, PartialEq)]
pub enum AppError {
    #[error("GitHub sign-in was cancelled. No changes were saved.")]
    GitHubCancelled,
    #[error("Enter your GitHub username and a fine-grained personal access token for that account.")]
    GitHubCredentials,
    #[error("GitHub rejected this token. Check its expiration and reconnect.")]
    GitHubUnauthorized,
    #[error("GitHub denied access. Check repository permissions and organization approval.")]
    GitHubForbidden,
    #[error("GitHub is limiting requests. Wait before trying again.")]
    GitHubRateLimit,
    #[error("Cannot reach GitHub right now. Check your connection and try again.")]
    GitHubNetwork,
    #[error("GitHub returned incomplete or unexpected data. Try again.")]
    GitHubResponse,
    #[error("Reload the GitHub repository list and select at least one available repository.")]
    GitHubSelection,
    #[error("The selection is too large for Windows Credential Manager. Select fewer repositories.")]
    GitHubCapacity,
    #[error("Open https://github.com/settings/personal-access-tokens/new in your browser.")]
    GitHubOpen,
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
