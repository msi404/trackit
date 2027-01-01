use crate::domain::kpi::{Count, Invalid, Sprint, WEIGHTS, level};
use serde::{Deserialize, Serialize};
use std::collections::BTreeSet;
pub mod automatic;
pub mod workload;

// Only the already scoped, personally assigned issues are passed here.
#[derive(Clone, Default, Serialize, Deserialize)]
pub struct SprintData {
    #[serde(default)]
    pub capacity_hours: Option<f64>,
    pub observed: Option<Observed>,
    pub draft: Option<Inputs>,
    pub needs_review: bool,
}

#[derive(Default, Serialize, Deserialize, Clone)]
pub struct Observed {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub automatic: Option<automatic::Automatic>,
    pub subtasks: BTreeSet<String>,
    pub done: BTreeSet<String>,
    pub bugs: BTreeSet<String>,
    pub unknown: BTreeSet<String>,
}

impl Observed {
    pub fn record(&mut self, key: &str, subtask: Option<bool>, kind: Option<&str>, status: &str) {
        match (subtask, kind) {
            (Some(true), _) => {
                self.subtasks.insert(key.into());
                if automatic::is_done(status) {
                    self.done.insert(key.into());
                }
            }
            (Some(false), Some(name)) if name.trim().eq_ignore_ascii_case("bug") => {
                self.bugs.insert(key.into());
            }
            (Some(false), Some(_)) => {}
            _ => {
                self.unknown.insert(key.into());
            }
        }
    }
}

#[derive(Serialize, Deserialize, Clone, Default)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Inputs {
    pub assigned: Count,
    pub done: Count,
    pub review_returns: Count,
    pub qa_returns: Count,
    pub team_done: Count,
    pub team_total: Count,
    pub bugs: Count,
    pub findings: Count,
    pub days_logged: Count,
    pub working_days: Count,
    pub lead: Option<f64>,
    pub pm: Option<f64>,
    pub reviewer: Option<f64>,
}

impl Inputs {
    fn sprint(&self) -> Sprint {
        Sprint {
            assigned: self.assigned,
            done: self.done,
            review_returns: self.review_returns,
            qa_returns: self.qa_returns,
            team_done: self.team_done,
            team_total: self.team_total,
            bugs: self.bugs,
            findings: self.findings,
            days_logged: self.days_logged,
            working_days: self.working_days,
            assessments: [self.lead, self.pm, self.reviewer],
        }
    }
}

#[derive(Serialize)]
pub struct Metric {
    pub weight: u8,
    pub percent: Option<f64>,
    pub level: Option<&'static str>,
    pub points: Option<f64>,
}

#[derive(Serialize)]
pub struct Scorecard {
    pub baseline: Inputs,
    #[serde(rename = "needsReview")]
    pub needs_review: bool,
    pub observed: Option<Observed>,
    pub edited: bool,
    pub inputs: Inputs,
    pub metrics: [Metric; 6],
    pub insufficient: bool,
    pub measured: Option<f64>,
    pub overall: Option<f64>,
    pub level: Option<&'static str>,
}

impl SprintData {
    pub fn restore<'de, D: serde::Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        let mut saved = Self::deserialize(deserializer)?;
        if let Some(auto) = saved.observed.as_mut().and_then(|o| o.automatic.as_mut())
            && let Some((previous, current)) = auto.restore_returns()
            && let Some(draft) = &mut saved.draft
            && let Some(count) = draft.qa_returns
        {
            if count == previous {
                draft.qa_returns = Some(current);
            } else {
                saved.needs_review = true;
            }
        }
        Ok(saved)
    }

    fn baseline(&self) -> Inputs {
        let mut inputs = Inputs::default();
        if let Some(o) = &self.observed {
            if o.unknown.is_empty() {
                inputs.assigned = Some(o.subtasks.len() as u32);
                inputs.done = Some(o.done.len() as u32);
                inputs.bugs = Some(o.bugs.len() as u32);
            }
            if let Some(auto) = &o.automatic {
                auto.populate(&mut inputs);
            }
        }
        inputs
    }

    // Refresh unchanged inputs and fill old gaps. Keep explicit corrections
    // together with their denominators, so a refresh cannot invalidate a draft.
    pub fn refresh_draft(&mut self, previous: Self) {
        self.capacity_hours = previous.capacity_hours;
        let old = previous.baseline();
        let Some(mut draft) = previous.draft else {
            return;
        };
        let fresh = self.baseline();
        let mut overridden = false;
        macro_rules! refresh {
            ($($field:ident),+) => {
                if $( (draft.$field.is_none() || draft.$field==old.$field) )&&+ {
                    $(draft.$field=fresh.$field;)+
                } else {
                    overridden=true;
                }
            }
        }
        refresh!(assigned, done);
        refresh!(review_returns);
        refresh!(qa_returns);
        refresh!(team_done, team_total);
        refresh!(days_logged, working_days);
        refresh!(bugs);
        refresh!(findings);
        self.needs_review = overridden;
        self.draft = Some(draft);
    }

    pub fn scorecard(
        &self,
        sprint: Option<super::workspace::SprintDetails>,
    ) -> Result<Scorecard, Invalid> {
        let baseline = self.baseline();
        let inputs = self.draft.clone().unwrap_or_else(|| baseline.clone());
        let s = inputs.sprint().score()?;
        let mut observed = self.observed.clone();
        if let Some(auto) = observed.as_mut().and_then(|o| o.automatic.as_mut())
            && let Some(load) = auto.workload.as_mut()
        {
            let plan = sprint
                .and_then(|s| workload::CapacityPlan::from_sprint(s, auto.timezone.as_deref()?));
            load.calculate(self.capacity_hours, plan);
        }
        Ok(Scorecard {
            baseline,
            needs_review: self.needs_review,
            observed,
            edited: self.draft.is_some(),
            inputs,
            metrics: std::array::from_fn(|i| {
                let weight = WEIGHTS[i];
                let percent = s.percentages[i];
                Metric {
                    weight,
                    percent,
                    level: percent.map(level),
                    points: s.contributions[i],
                }
            }),
            insufficient: s.insufficient,
            measured: s.measured,
            overall: s.overall,
            level: s.overall.or(s.measured).map(level),
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn to_do_moves_remain_visible_without_reducing_quality() {
        use automatic::{Automatic, Return};
        let at = chrono::DateTime::UNIX_EPOCH;
        let mut observed = Observed::default();
        let mut returns = vec![];
        for from in ["Ready for QA", "In QA", "Done"] {
            observed.record(from, Some(true), Some("Sub-task"), "To Do");
            let event = Return::transition(from, at, from, " TO DO ", false).unwrap();
            assert_eq!(serde_json::to_value(&event).unwrap()["kind"], "ToDo");
            returns.push(event);
        }
        returns.push(Return::transition("QA-1", at, "In QA", "Pending", true).unwrap());
        observed.automatic = Some(Automatic {
            returns: Some(returns),
            ..Default::default()
        });
        let mut data = SprintData {
            observed: Some(observed),
            ..Default::default()
        };
        let card = data.scorecard(None).unwrap();
        assert_eq!(card.inputs.qa_returns, Some(0));
        assert_eq!(card.metrics[1].percent, Some(100.0));

        let auto = data.observed.as_mut().unwrap().automatic.as_mut().unwrap();
        let events = auto.returns.as_mut().unwrap();
        events.push(Return::transition("QA-1", at, "In QA", "Pending", false).unwrap());
        events.push(Return::transition("QA-2", at, "Progress review", "Pending", false).unwrap());
        let card = data.scorecard(None).unwrap();
        assert_eq!(
            (card.inputs.qa_returns, card.inputs.review_returns),
            (Some(1), Some(1))
        );
        assert_eq!(card.metrics[1].percent, Some(60.0));
    }

    #[test]
    fn restores_old_to_do_returns_before_scoring_and_preserves_manual_counts() {
        use crate::application::workspace::Snapshot;
        use serde_json::json;
        let event = json!({"key":"QA-1","at":"2026-12-20T10:00:00Z","from":"In QA","to":"To Do","kind":"Qa"});
        let mut pending = event.clone();
        pending["to"] = json!("Pending");
        let mut saved = json!({
            "scope":{"project":{"key":"QA","id":"1","name":"Example"},"sprint":{"id":1,"name":"Sprint 1"}},
            "as_of":"2026-12-21T10:00:00Z","minute_precision":false,"issues":[],
            "kpi":{
                "observed":{
                    "subtasks":["QA-1"],"done":[],"bugs":[],"unknown":[],
                    "automatic":{
                        "returns":[event,pending],"outside":{"before":[event],"after":[]},
                        "findings":[],"untagged":[],"defectsComplete":true,"gaps":[]
                    }
                },
                "needs_review":false
            }
        });
        let load = |value| {
            serde_json::from_value::<Snapshot>(value)
                .unwrap()
                .scorecard()
                .unwrap()
        };
        let card = load(saved.clone());
        assert_eq!(card.inputs.qa_returns, Some(1));
        let auto = serde_json::to_value(card.observed.unwrap().automatic.unwrap()).unwrap();
        assert_eq!(auto["returns"][0]["kind"], "ToDo");
        assert_eq!(auto["outside"]["before"][0]["kind"], "ToDo");
        saved["kpi"]["draft"] = json!({"qaReturns":2,"pm":90});
        let card = load(saved.clone());
        assert_eq!(card.inputs.qa_returns, Some(1));
        assert_eq!(card.inputs.pm, Some(90.0));
        assert!(!card.needs_review);
        saved["kpi"]["draft"]["qaReturns"] = json!(4);
        let card = load(saved);
        assert_eq!(card.baseline.qa_returns, Some(1));
        assert_eq!(card.inputs.qa_returns, Some(4));
        assert!(card.needs_review);
    }

    #[test]
    fn capacity_survives_refresh_without_a_score_override() {
        let prior = SprintData {
            capacity_hours: Some(62.5),
            ..Default::default()
        };
        let mut fresh = SprintData::default();
        fresh.refresh_draft(prior);
        assert_eq!(fresh.capacity_hours, Some(62.5));
        assert!(!fresh.scorecard(None).unwrap().edited);
    }
    #[test]
    fn refresh_updates_automatic_counts_and_keeps_corrections_and_assessments() {
        let mut old = Observed::default();
        old.record("WEB-1", Some(true), Some("Sub-task"), "Open");
        let mut prior = SprintData {
            observed: Some(old.clone()),
            ..Default::default()
        };
        prior.draft = Some(Inputs {
            qa_returns: Some(3),
            pm: Some(85.0),
            ..prior.baseline()
        });
        old.record("WEB-2", Some(true), Some("Sub-task"), "Done");
        old.automatic = Some(automatic::Automatic {
            team: Some(automatic::Team { done: 1, total: 5 }),
            returns: Some(vec![]),
            ..Default::default()
        });
        let mut new = SprintData {
            observed: Some(old),
            ..Default::default()
        };
        new.refresh_draft(prior);
        let c = new.scorecard(None).unwrap();
        assert!(c.needs_review);
        assert_eq!((c.inputs.assigned, c.inputs.done), (Some(2), Some(1)));
        assert_eq!(c.inputs.team_total, Some(5));
        assert_eq!(c.inputs.review_returns, Some(0));
        assert_eq!(c.baseline.qa_returns, Some(0));
        assert_eq!(c.inputs.qa_returns, Some(3));
        assert_eq!(c.inputs.pm, Some(85.0));
    }
    #[test]
    fn deduplicates_typed_tasks_and_preserves_unknowns() {
        let mut o = Observed::default();
        for _ in 0..2 {
            o.record("WEB-1", Some(true), Some("Sub-task"), "Done");
        }
        o.record("WEB-2", Some(false), Some("Story"), "Done");
        o.record("WEB-3", Some(true), Some("Task"), "Closed");
        o.record("WEB-4", Some(false), Some("Bug"), "Done");
        let mut data = SprintData {
            observed: Some(o),
            ..Default::default()
        };
        let c = data.scorecard(None).unwrap();
        assert_eq!(c.inputs.assigned, Some(2));
        assert_eq!(c.inputs.done, Some(1));
        assert_eq!(c.metrics[0].level, Some("Below minimum"));
        assert_eq!(c.metrics[5].level, None);
        assert_eq!(c.inputs.bugs, Some(1));
        assert!(c.inputs.qa_returns.is_none());
        assert!(c.insufficient);
        data.observed
            .as_mut()
            .unwrap()
            .record("WEB-5", None, None, "Done");
        assert!(data.scorecard(None).unwrap().inputs.assigned.is_none());
        assert!(
            SprintData::default()
                .scorecard(None)
                .unwrap()
                .inputs
                .bugs
                .is_none()
        );
    }
}
