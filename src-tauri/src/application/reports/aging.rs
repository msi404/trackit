use crate::{application::status_label, domain::Status};
use jiff::SignedDuration as Duration;
use serde::Serialize;

#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Serialize)]
pub(super) enum Risk {
    Low,
    Medium,
    High,
}

// Inclusive upper bounds in continuous 24-hour days for the current visit.
const LIMITS: [(Status, i64, i64); 5] = [
    (Status::Development, 2, 4),
    (Status::CodeReview, 1, 2),
    (Status::ReadyForQa, 1, 2),
    (Status::InQa, 2, 3),
    (Status::Pending, 1, 2),
];

const PROGRESS_REVIEW: &str = "Progress review";

pub(super) fn risk(status: &Status, elapsed: Duration) -> Option<Risk> {
    let stage = match status {
        Status::Other(name) if name.trim().eq_ignore_ascii_case("In Progress") => {
            &Status::Development
        }
        Status::Other(name) if name.trim().eq_ignore_ascii_case(PROGRESS_REVIEW) => {
            &Status::CodeReview
        }
        other => other,
    };
    let (_, healthy, warning) = LIMITS.into_iter().find(|(s, _, _)| s == stage)?;
    Some(if elapsed <= Duration::from_hours(healthy * 24) {
        Risk::Low
    } else if elapsed <= Duration::from_hours(warning * 24) {
        Risk::Medium
    } else {
        Risk::High
    })
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Threshold {
    status: String,
    healthy_days: i64,
    warning_days: i64,
}

pub(super) fn thresholds() -> [Threshold; LIMITS.len()] {
    LIMITS.map(|(stage, healthy_days, warning_days)| Threshold {
        status: match stage {
            Status::Development => "In Progress / In development".into(),
            Status::CodeReview => format!("Code review / {PROGRESS_REVIEW}"),
            other => status_label(other),
        },
        healthy_days,
        warning_days,
    })
}
