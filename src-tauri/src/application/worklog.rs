//! Personal time entries are separate from elapsed status time and KPI scoring.
use super::kpi::automatic::Window;
use chrono::{DateTime, NaiveDate, Utc};
use chrono_tz::Tz;
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

const DAILY_TARGET_SECONDS: u64 = 7 * 60 * 60;

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Entry {
    pub id: String,
    pub key: String,
    pub started: DateTime<Utc>,
    pub logged_at: Option<DateTime<Utc>>,
    pub updated: Option<DateTime<Utc>>,
    pub seconds: u32,
}

#[derive(Clone, Default, Serialize, Deserialize)]
pub struct Worklogs {
    pub timezone: Option<String>,
    #[serde(default)]
    pub original_estimates_seconds: BTreeMap<String, u64>,
    #[serde(default)]
    pub jira_seconds: BTreeMap<String, u64>,
    pub entries: Vec<Entry>,
    pub unavailable: Vec<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Total {
    count: usize,
    seconds: u64,
    target_seconds: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    jira_seconds: Option<u64>,
}

impl Total {
    fn new(target_seconds: Option<u64>, jira_seconds: Option<u64>) -> Self {
        Self {
            count: 0,
            seconds: 0,
            target_seconds,
            jira_seconds,
        }
    }
}

#[derive(Serialize)]
struct Row {
    #[serde(flatten)]
    entry: Entry,
    day: NaiveDate,
}

#[derive(Serialize)]
pub struct Report {
    timezone: Option<String>,
    start: Option<DateTime<Utc>>,
    through: DateTime<Utc>,
    unavailable: Vec<String>,
    entries: Vec<Row>,
    seconds: u64,
    days: BTreeMap<NaiveDate, Total>,
    tickets: BTreeMap<String, Total>,
}

impl Worklogs {
    pub fn calendar_times(&self) -> Option<Vec<DateTime<Utc>>> {
        self.unavailable
            .is_empty()
            .then(|| self.entries.iter().map(|e| e.started).collect())
    }

    pub fn report(self, window: Option<Window>, as_of: DateTime<Utc>) -> Report {
        let zone = self.timezone.as_deref().and_then(|s| s.parse::<Tz>().ok());
        let mut report = Report {
            timezone: zone.map(|z| z.name().to_owned()),
            start: window.map(|w| w.start),
            through: window.map_or(as_of, |w| w.through.min(as_of)),
            unavailable: self.unavailable,
            entries: vec![],
            seconds: 0,
            days: BTreeMap::new(),
            tickets: BTreeMap::new(),
        };
        for entry in self.entries {
            if entry.started > report.through
                || report.start.is_some_and(|start| entry.started < start)
            {
                continue;
            }
            let day = entry
                .started
                .with_timezone(&zone.unwrap_or(chrono_tz::UTC))
                .date_naive();
            let seconds = u64::from(entry.seconds);
            report.seconds += seconds;
            for total in [
                report
                    .days
                    .entry(day)
                    .or_insert_with(|| Total::new(Some(DAILY_TARGET_SECONDS), None)),
                report.tickets.entry(entry.key.clone()).or_insert_with(|| {
                    Total::new(
                        self.original_estimates_seconds.get(&entry.key).copied(),
                        self.jira_seconds.get(&entry.key).copied(),
                    )
                }),
            ] {
                total.count += 1;
                total.seconds += seconds;
            }
            report.entries.push(Row { entry, day });
        }
        report
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn groups_by_work_start_even_when_logged_after_close_and_preserves_weekends() {
        let start = "2026-12-17T21:00:00Z".parse().unwrap();
        let through = "2026-12-18T02:00:00Z".parse().unwrap();
        let entry = |id: &str, started, seconds| Entry {
            id: id.into(),
            key: "WEB-1".into(),
            started,
            seconds,
            logged_at: Some("2026-12-19T15:00:00Z".parse().unwrap()),
            updated: None,
        };
        let logs = Worklogs {
            timezone: Some("Asia/Baghdad".into()),
            original_estimates_seconds: [("WEB-1".into(), 80)].into(),
            jira_seconds: [("WEB-1".into(), 3000)].into(),
            entries: vec![
                entry("1", start, 61),
                entry("2", through, 35),
                entry("3", start - chrono::Duration::seconds(1), 999),
                entry("4", through + chrono::Duration::seconds(1), 999),
            ],
            unavailable: vec!["WEB-2".into()],
        };
        assert!(logs.calendar_times().is_none());
        let report = logs.report(
            Some(Window { start, through }),
            through + chrono::Duration::days(2),
        );
        assert_eq!(report.seconds, 96);
        assert_eq!(report.tickets["WEB-1"].count, 2);
        assert_eq!(report.tickets["WEB-1"].target_seconds, Some(80));
        assert_eq!(report.tickets["WEB-1"].seconds, 96);
        assert_eq!(report.tickets["WEB-1"].jira_seconds, Some(3000));
        assert_eq!(report.days.len(), 1);
        assert_eq!(
            report.days[&NaiveDate::from_ymd_opt(2026, 12, 18).unwrap()].seconds,
            96
        );
    }

    #[test]
    fn old_worklogs_keep_overtime_without_inventing_ticket_estimates() {
        let logs: Worklogs = serde_json::from_value(serde_json::json!({
            "timezone": "UTC", "unavailable": [],
            "entries": [{"id":"1","key":"WEB-3","started":"2026-12-21T06:00:00Z","seconds":32400}]
        }))
        .unwrap();
        let report = logs.report(None, "2026-12-21T17:00:00Z".parse().unwrap());
        let day = report.days.values().next().unwrap();
        assert_eq!(day.target_seconds, Some(25_200));
        assert_eq!(day.seconds, 32400);
        assert_eq!(report.tickets["WEB-3"].target_seconds, None);
        assert_eq!(report.tickets["WEB-3"].jira_seconds, None);
    }
}
