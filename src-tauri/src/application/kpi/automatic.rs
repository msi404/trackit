//! Evidence for a single sprint preview. Team identities and raw worklogs
//! never enter the saved snapshot.
use super::workload::Workload;
use super::{Inputs, Observed};
use crate::application::workspace::{WorkItem, ordered_history};
use jiff::tz::TimeZone;
use jiff::{
    Timestamp, ToSpan,
    civil::{Date, Weekday},
};
use serde::{Deserialize, Serialize};
use std::collections::BTreeSet;

#[derive(Default, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Automatic {
    pub start: Option<Timestamp>,
    pub through: Option<Timestamp>,
    pub timezone: Option<String>,
    pub team: Option<Team>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub workload: Option<Workload>,
    pub returns: Option<Vec<Return>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub outside: Option<OutsideSprint>,
    pub calendar: Option<Calendar>,
    pub findings: BTreeSet<String>,
    pub untagged: BTreeSet<String>,
    pub defects_complete: bool,
    pub gaps: Vec<String>,
}

#[derive(Clone, Copy, Default, Serialize, Deserialize)]
pub struct Team {
    pub done: u32,
    pub total: u32,
}

// Kept separate from the scoring inputs, including for carried-over tickets.
#[derive(Clone, Default, Serialize, Deserialize)]
pub struct OutsideSprint {
    pub before: Vec<Return>,
    pub after: Vec<Return>,
}

impl Team {
    pub fn add(&mut self, status: &str) {
        self.total += 1;
        self.done += u32::from(is_done(status));
    }
}

pub fn is_done(status: &str) -> bool {
    status.trim().eq_ignore_ascii_case("done")
}

#[derive(Clone, Serialize, Deserialize)]
pub struct Return {
    key: String,
    at: Timestamp,
    from: String,
    to: String,
    kind: ReturnKind,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    source: Option<ReturnSource>,
    #[serde(skip_deserializing, skip_serializing_if = "std::ops::Not::not")]
    excluded: bool,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ReturnSource {
    id: String,
    visit_index: usize,
}

#[derive(Clone, Serialize, Deserialize, PartialEq)]
enum ReturnKind {
    Review,
    Qa,
    Environment,
    ToDo,
}

#[derive(Clone, Serialize, Deserialize)]
pub struct Calendar {
    pub days: BTreeSet<Date>,
    pub logged: Option<BTreeSet<Date>>,
}

#[derive(Clone, Copy)]
pub struct Window {
    pub start: Timestamp,
    pub through: Timestamp,
}

impl Window {
    pub fn contains(&self, at: Timestamp) -> bool {
        self.start <= at && at <= self.through
    }
    pub fn calendar(&self, zone: &TimeZone, logs: Option<Vec<Timestamp>>) -> Calendar {
        let first = zone.to_datetime(self.start).date();
        let last = zone.to_datetime(self.through).date();
        let days: BTreeSet<_> = first
            .series(1.day())
            .take_while(|day| day <= &last)
            .filter(|day| !matches!(day.weekday(), Weekday::Friday | Weekday::Saturday))
            .collect();
        let logged = logs.map(|times| {
            times
                .into_iter()
                .filter(|at| self.contains(*at))
                .map(|at| zone.to_datetime(at).date())
                .filter(|d| days.contains(d))
                .collect()
        });
        Calendar { days, logged }
    }
    fn returns(
        &self,
        observed: &Observed,
        issues: &[WorkItem],
        as_of: Timestamp,
    ) -> Option<(Vec<Return>, OutsideSprint)> {
        if !observed.unknown.is_empty() {
            return None;
        }
        let mut remaining = observed.subtasks.clone();
        let mut returns = vec![];
        for issue in issues {
            if !remaining.remove(&issue.key) {
                continue;
            }
            for (index, change) in ordered_history(issue, as_of).ok()?.into_iter().enumerate() {
                if let Some(event) = Return::transition(
                    &issue.key,
                    change.at,
                    &change.from,
                    &change.to,
                    change.environment_return,
                ) {
                    returns.push(event.with_source(&change.id, index + 1));
                }
            }
        }
        if !remaining.is_empty() {
            return None;
        }
        returns.sort_by_key(|r| std::cmp::Reverse(r.at));
        let (during, outside): (Vec<_>, Vec<_>) = returns
            .into_iter()
            .partition(|event| self.contains(event.at));
        let (before, after) = outside.into_iter().partition(|event| event.at < self.start);
        Some((during, OutsideSprint { before, after }))
    }
}

impl Observed {
    // Older snapshots have no event IDs. Reconnect only when the full
    // in-sprint sequence matches the stored evidence, including ties.
    pub(crate) fn restore_sources(&mut self, issues: &[WorkItem], at: Timestamp) {
        let Some(auto) = &self.automatic else { return };
        let (Some(start), Some(through), Some(saved)) = (auto.start, auto.through, &auto.returns)
        else {
            return;
        };
        if auto.outside.is_some() && saved.iter().all(|r| r.source.is_some()) {
            return;
        }
        let Some((events, outside)) = (Window { start, through }).returns(self, issues, at) else {
            return;
        };
        if saved.len() == events.len()
            && saved.iter().zip(&events).all(|(a, b)| {
                a.key == b.key
                    && a.at == b.at
                    && a.from == b.from
                    && a.to == b.to
                    && a.kind == b.kind
            })
            && let Some(auto) = &mut self.automatic
        {
            auto.returns = Some(events);
            auto.outside = Some(outside);
        }
    }

    pub fn count_returns(&mut self, issues: &[WorkItem], at: Timestamp) {
        let Some(auto) = &self.automatic else { return };
        let (Some(start), Some(through)) = (auto.start, auto.through) else {
            return;
        };
        let events = Window { start, through }.returns(self, issues, at);
        if let Some(auto) = &mut self.automatic {
            match events {
                Some((during, outside)) => {
                    auto.returns = Some(during);
                    auto.outside = Some(outside);
                }
                None => {
                    auto.returns = None;
                    auto.outside = None;
                    auto.gaps.push("Incomplete sub-task history or issue types. Return counts are unavailable.".into());
                }
            }
        }
    }
}

impl ReturnKind {
    fn classify(from: &str, to: &str, environment: bool) -> Option<Self> {
        match (
            from.trim().to_ascii_lowercase().as_str(),
            to.trim().to_ascii_lowercase().as_str(),
        ) {
            ("progress review", "in development" | "pending") => Some(Self::Review),
            ("ready for qa" | "in qa" | "done", "to do") => Some(Self::ToDo),
            ("ready for qa" | "in qa" | "done", "pending") => Some(if environment {
                Self::Environment
            } else {
                Self::Qa
            }),
            _ => None,
        }
    }
}

impl Return {
    // Visit zero is the initial status. Only the change ID is stable
    // across history refreshes and simultaneous moves.
    pub fn with_source(mut self, change_id: &str, visit_index: usize) -> Self {
        self.source = Some(ReturnSource {
            id: format!("{}:{change_id}", self.key),
            visit_index,
        });
        self
    }

    pub(super) fn scored_id(&self) -> Option<&str> {
        self.source
            .as_ref()
            .filter(|_| matches!(self.kind, ReturnKind::Qa | ReturnKind::Review))
            .map(|s| s.id.as_str())
    }

    fn is_excluded(&self, exclusions: &BTreeSet<String>) -> bool {
        self.scored_id().is_some_and(|id| exclusions.contains(id))
    }

    pub fn transition(
        key: &str,
        at: Timestamp,
        from: &str,
        to: &str,
        environment: bool,
    ) -> Option<Self> {
        let kind = ReturnKind::classify(from, to, environment)?;
        Some(Self {
            key: key.into(),
            at,
            from: from.into(),
            to: to.into(),
            kind,
            source: None,
            excluded: false,
        })
    }
}

pub fn finding_marker(name: &str) -> bool {
    let name = name.trim().to_ascii_lowercase().replace(['_', '-'], " ");
    matches!(
        name.as_str(),
        "code review finding"
            | "review finding"
            | "code review bug"
            | "security finding"
            | "security review finding"
            | "pentest"
            | "pen test"
            | "pentest finding"
            | "penetration test finding"
            | "pentest bug"
    )
}

impl Automatic {
    fn count(events: &[Return], kind: ReturnKind) -> u32 {
        events.iter().filter(|event| event.kind == kind).count() as u32
    }

    // Old snapshots included moves to To Do in the automatic QA count.
    // Reclassify the evidence before comparing saved inputs with that count.
    pub(super) fn restore_returns(&mut self) -> Option<(u32, u32)> {
        let events = self.returns.as_mut()?;
        let previous = Self::count(events, ReturnKind::Qa);
        let outside = self
            .outside
            .iter_mut()
            .flat_map(|o| o.before.iter_mut().chain(&mut o.after));
        for event in events.iter_mut().chain(outside) {
            if matches!(event.kind, ReturnKind::Qa | ReturnKind::Environment)
                && let Some(ReturnKind::ToDo) = ReturnKind::classify(&event.from, &event.to, false)
            {
                event.kind = ReturnKind::ToDo;
            }
        }
        let current = Self::count(events, ReturnKind::Qa);
        (previous != current).then_some((previous, current))
    }

    pub(super) fn mark_exclusions(&mut self, exclusions: &BTreeSet<String>) {
        for event in self.returns.iter_mut().flatten() {
            event.excluded = event.is_excluded(exclusions);
        }
    }

    pub(super) fn populate(&self, inputs: &mut Inputs, exclusions: &BTreeSet<String>) {
        if let Some(team) = self.team.filter(|v| v.total > 0) {
            inputs.team_done = Some(team.done);
            inputs.team_total = Some(team.total);
        }
        if let Some(returns) = &self.returns {
            let included = |kind| {
                returns
                    .iter()
                    .filter(|r| r.kind == kind && !r.is_excluded(exclusions))
                    .count() as u32
            };
            inputs.review_returns = Some(included(ReturnKind::Review));
            inputs.qa_returns = Some(included(ReturnKind::Qa));
        }
        if let Some(calendar) = &self.calendar
            && !calendar.days.is_empty()
        {
            inputs.working_days = Some(calendar.days.len() as u32);
            inputs.days_logged = calendar.logged.as_ref().map(|v| v.len() as u32);
        }
        if self.defects_complete {
            inputs.findings = Some(self.findings.len() as u32);
        } else {
            inputs.bugs = None;
        }
    }
}
