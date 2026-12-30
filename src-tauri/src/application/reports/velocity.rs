use super::{Window, final_completion};
use crate::application::workspace::{Change, status, status_events};
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};

// Only totals are saved. No team issue keys or assignees enter the snapshot.
#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Velocity {
    pub estimated_points: f64,
    pub completed_points: Option<f64>,
    pub estimated_stories: usize,
    pub unestimated_stories: usize,
}

impl Velocity {
    pub fn new() -> Self {
        Self {
            estimated_points: 0.,
            completed_points: Some(0.),
            estimated_stories: 0,
            unestimated_stories: 0,
        }
    }

    pub fn record(&mut self, points: Option<f64>, completed: Option<bool>) {
        let Some(points) = points else {
            self.unestimated_stories += 1;
            return;
        };
        self.estimated_stories += 1;
        self.estimated_points += points;
        self.completed_points = self
            .completed_points
            .zip(completed)
            .map(|(total, done)| if done { total + points } else { total });
    }

    pub fn sample(index: usize) -> Self {
        let mut result = Self::new();
        for (points, done) in [(5., index != 0), (3., true), (1., true)] {
            result.record(Some(points), Some(done));
        }
        result
    }
}

pub struct Story<'a> {
    pub created: DateTime<Utc>,
    pub current: &'a str,
    pub done: bool,
}

impl Story<'_> {
    // An active sprint needs history only for completed work carried into it.
    pub fn known_result(&self, window: Window, as_of: DateTime<Utc>) -> Option<bool> {
        if window.through != as_of {
            return None;
        }
        if !status(self.current, self.done).completed() {
            return Some(false);
        }
        (self.created >= window.start).then_some(true)
    }

    pub fn completed_in(
        &self,
        window: Window,
        as_of: DateTime<Utc>,
        changes: &[Change],
    ) -> Option<bool> {
        let events = status_events(changes, self.created, self.current, self.done, as_of).ok()?;
        let end = events.partition_point(|e| e.at <= window.through);
        Some(final_completion(events[..end].iter()).is_some_and(|at| window.contains(at)))
    }
}
