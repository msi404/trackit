use super::automatic::Window;
use crate::application::workspace::SprintDetails;
use jiff::SignedDuration as Duration;
use serde::{Deserialize, Serialize};

#[derive(Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Workload {
    pub mine: Load,
    pub peers: Vec<Load>,
    pub unassigned: Load,
    pub unknown: Load,
    #[serde(skip_deserializing)]
    pub plan: Option<CapacityPlan>,
    #[serde(skip_deserializing)]
    pub overridden: bool,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CapacityPlan {
    workdays: usize,
    hours_per_day: f64,
    hours: f64,
}

impl CapacityPlan {
    pub(super) fn from_sprint(sprint: SprintDetails, timezone: &str) -> Option<Self> {
        let start = sprint.start_date?;
        // Exclude an end exactly at local midnight from the planned workdays.
        let through = sprint.end_date?.checked_sub(Duration::from_nanos(1)).ok()?;
        if through < start {
            return None;
        }
        let workdays = Window { start, through }
            .calendar(&jiff::tz::TimeZone::get(timezone).ok()?, None)
            .days
            .len();
        let hours_per_day = 7.;
        Some(Self {
            workdays,
            hours_per_day,
            hours: workdays as f64 * hours_per_day,
        })
    }
}

// Older saved rows have counts only. No estimate is inferred from a ticket count.
#[derive(Clone, Default, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Load {
    pub total: u32,
    pub done: u32,
    pub estimated_count: u32,
    pub estimated_seconds: u64,
    #[serde(skip_deserializing)]
    pub capacity_hours: Option<f64>,
    #[serde(skip_deserializing)]
    pub utilization: Option<Utilization>,
}

#[derive(Clone, Serialize)]
pub struct Utilization {
    pub percent: f64,
    pub band: Band,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub enum Band {
    Under,
    Balanced,
    Over,
}

impl Load {
    pub fn add(&mut self, status: &str, estimate: Option<u64>) {
        self.total += 1;
        self.done += u32::from(super::automatic::is_done(status));
        if let Some(seconds) = estimate.and_then(|s| self.estimated_seconds.checked_add(s)) {
            self.estimated_seconds = seconds;
            self.estimated_count += 1;
        }
    }
}

impl Workload {
    pub(super) fn calculate(&mut self, capacity: Option<f64>, plan: Option<CapacityPlan>) {
        self.overridden = capacity.is_some();
        self.plan = plan;
        let hours = capacity
            .or_else(|| self.plan.as_ref().map(|p| p.hours))
            .unwrap_or(70.);
        for row in std::iter::once(&mut self.mine).chain(&mut self.peers) {
            row.capacity_hours = Some(hours);
            row.utilization = (row.estimated_count == row.total && row.total > 0 && hours > 0.)
                .then(|| {
                    let percent = row.estimated_seconds as f64 / 3600. / hours * 100.;
                    let band = if percent > 100. {
                        Band::Over
                    } else if percent < 70. {
                        Band::Under
                    } else {
                        Band::Balanced
                    };
                    Utilization { percent, band }
                });
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::application::workspace::SprintState;

    #[test]
    fn planned_capacity_respects_local_workdays_and_can_be_restored() {
        let mut sprint = SprintDetails {
            state: SprintState::Active,
            start_date: Some("2026-12-20T06:00:00Z".parse().unwrap()),
            end_date: Some("2026-12-26T21:00:00Z".parse().unwrap()),
            complete_date: None,
        };
        let plan = |s| CapacityPlan::from_sprint(s, "Asia/Baghdad");
        let mut load = Workload::default();
        load.mine.add("Open", Some(35 * 3600));
        load.calculate(None, plan(sprint));
        assert_eq!(load.plan.as_ref().unwrap().workdays, 5);
        assert_eq!(load.mine.capacity_hours, Some(35.));
        assert_eq!(load.mine.utilization.as_ref().unwrap().percent, 100.);
        load.calculate(Some(28.), plan(sprint));
        assert!(load.overridden);
        assert_eq!(load.mine.capacity_hours, Some(28.));
        sprint.end_date = Some("2027-01-02T21:00:00Z".parse().unwrap());
        load.calculate(None, plan(sprint));
        assert!(!load.overridden);
        assert_eq!(load.mine.capacity_hours, Some(70.));
        assert!(CapacityPlan::from_sprint(sprint, "unknown").is_none());
        sprint.end_date = None;
        assert!(plan(sprint).is_none());
    }

    #[test]
    fn nonworking_sprint_has_no_utilization() {
        let sprint = SprintDetails {
            state: SprintState::Closed,
            start_date: Some("2026-12-25T06:00:00Z".parse().unwrap()),
            end_date: Some("2026-12-26T11:00:00Z".parse().unwrap()),
            complete_date: None,
        };
        let mut workload = Workload::default();
        workload.mine.add("Done", Some(3600));
        workload.calculate(None, CapacityPlan::from_sprint(sprint, "Asia/Baghdad"));
        assert_eq!(workload.mine.capacity_hours, Some(0.));
        assert!(workload.mine.utilization.is_none());
    }

    #[test]
    fn uses_estimated_hours_and_omits_partial_or_unassigned_loads() {
        let mut workload = Workload::default();
        workload.mine.add("Done", Some(90 * 3600));
        let mut peer = Load::default();
        peer.add("Open", Some(3600));
        peer.add("Done", None);
        workload.peers.push(peer);
        workload.unassigned.add("Open", Some(3600));
        workload.calculate(None, None);
        let utilization = workload.mine.utilization.as_ref().unwrap();
        assert!((utilization.percent - 128.57143).abs() < 0.00001);
        assert_eq!(utilization.band, Band::Over);
        assert!(workload.peers[0].utilization.is_none());
        assert!(workload.unassigned.capacity_hours.is_none());
        workload.calculate(Some(90.), None);
        assert_eq!(
            workload.mine.utilization.as_ref().unwrap().band,
            Band::Balanced
        );
        workload.calculate(Some(180.), None);
        assert_eq!(
            workload.mine.utilization.as_ref().unwrap().band,
            Band::Under
        );
    }

    #[test]
    fn old_count_only_rows_stay_unknown() {
        let row: Load = serde_json::from_str(r#"{"total":3,"done":1}"#).unwrap();
        let mut load = Workload {
            mine: row,
            ..Default::default()
        };
        load.calculate(None, None);
        assert_eq!(load.mine.total, 3);
        assert!(load.mine.utilization.is_none());
    }
}
