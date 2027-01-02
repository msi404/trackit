use crate::domain::kpi::{Count, Invalid, Sprint, WEIGHTS, level};
use serde::{Deserialize, Serialize};
use std::collections::BTreeSet;
pub mod automatic;
pub mod workload;

// Only the already scoped, personally assigned issues are passed here.
#[derive(Clone, Default, Serialize, Deserialize)]
pub struct SprintData {
    #[serde(
        default,
        alias = "excluded_qa",
        skip_serializing_if = "BTreeSet::is_empty"
    )]
    pub(crate) excluded_returns: BTreeSet<String>,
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
                auto.populate(&mut inputs, &self.excluded_returns);
            }
        }
        inputs
    }

    pub(super) fn set_return_excluded(&mut self, id: String, excluded: bool) -> bool {
        let eligible = self
            .observed
            .as_ref()
            .and_then(|o| o.automatic.as_ref())
            .and_then(|a| a.returns.as_ref())
            .is_some_and(|events| events.iter().any(|r| r.scored_id() == Some(&id)));
        if !eligible {
            return false;
        }
        let previous = self.baseline();
        if excluded {
            self.excluded_returns.insert(id);
        } else {
            self.excluded_returns.remove(&id);
        }
        let current = self.baseline();
        if let Some(draft) = &mut self.draft {
            for (value, before, after) in [
                (
                    &mut draft.qa_returns,
                    previous.qa_returns,
                    current.qa_returns,
                ),
                (
                    &mut draft.review_returns,
                    previous.review_returns,
                    current.review_returns,
                ),
            ] {
                if before == after {
                    continue;
                }
                if *value == before {
                    *value = after;
                } else if *value != after {
                    self.needs_review = true;
                }
            }
        }
        true
    }

    // Refresh unchanged inputs and fill old gaps. Keep explicit corrections
    // together with their denominators, so a refresh cannot invalidate a draft.
    pub fn refresh_draft(&mut self, previous: Self) {
        self.capacity_hours = previous.capacity_hours;
        let old = previous.baseline();
        self.excluded_returns = previous.excluded_returns;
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
        if let Some(auto) = observed.as_mut().and_then(|o| o.automatic.as_mut()) {
            auto.mark_exclusions(&self.excluded_returns);
            if let Some(load) = auto.workload.as_mut() {
                let plan = sprint.and_then(|s| {
                    workload::CapacityPlan::from_sprint(s, auto.timezone.as_deref()?)
                });
                load.calculate(self.capacity_hours, plan);
            }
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
        let at = jiff::Timestamp::UNIX_EPOCH;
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
    fn excludes_only_the_selected_qa_change_across_reload_and_refresh() {
        use crate::application::workspace::Snapshot;
        use serde_json::json;
        let at = "2026-12-20T12:00:00Z";
        let mut saved: Snapshot = serde_json::from_value(json!({
            "scope":{"project":{"key":"QA","id":"1","name":"Test"},"sprint":{"id":1,"name":"Sprint"}},
            "as_of":at, "minute_precision":false,
            "issues":[{"key":"QA-1","title":"Example","created":"2026-12-19T00:00:00Z",
                "current":"Pending","completed":false,"links":[],"history":[
                    {"id":"old","at":"2026-12-19T01:00:00Z","from":"In QA","to":"Pending"},
                    {"id":"a","at":at,"from":"Pending","to":"In QA"},
                    {"id":"b","at":at,"from":"In QA","to":"Pending"},
                    {"id":"c","at":at,"from":"Pending","to":"In QA"},
                    {"id":"d","at":at,"from":"In QA","to":"Pending"},
                    {"id":"e","at":at,"from":"Pending","to":"In QA"},
                    {"id":"f","at":at,"from":"In QA","to":"Pending","environment_return":true}
                ]}]
        })).unwrap();
        let mut observed = Observed::default();
        observed.record("QA-1", Some(true), None, "Pending");
        observed.automatic = Some(automatic::Automatic {
            start: Some(saved.as_of),
            through: Some(saved.as_of),
            ..Default::default()
        });
        observed.count_returns(&saved.issues, saved.as_of);
        saved.kpi.observed = Some(observed.clone());
        let initial = saved.scorecard().unwrap();
        assert_eq!(initial.inputs.qa_returns, Some(2));
        // Legacy snapshot without IDs must recover both simultaneous visits.
        let mut legacy = serde_json::to_value(&saved).unwrap();
        for event in legacy["kpi"]["observed"]["automatic"]["returns"]
            .as_array_mut()
            .unwrap()
        {
            event.as_object_mut().unwrap().remove("source");
        }
        saved = serde_json::from_value(legacy).unwrap();
        let card = serde_json::to_value(saved.scorecard().unwrap()).unwrap();
        let events = &card["observed"]["automatic"]["returns"];
        assert_eq!(events[0]["source"]["visitIndex"], 3);
        assert_eq!(events[1]["source"]["visitIndex"], 5);
        for invalid in ["QA-1:old", "QA-1:f", "QA-2:b", "unknown"] {
            assert!(!saved.set_return_excluded(invalid.into(), true));
        }
        assert!(saved.set_return_excluded("QA-1:b".into(), true));
        assert!(saved.set_return_excluded("QA-1:b".into(), true));
        let excluded = saved.scorecard().unwrap();
        assert_eq!(excluded.inputs.qa_returns, Some(1));
        assert_eq!(excluded.metrics[1].percent, Some(50.));
        assert!(!excluded.edited);
        saved.kpi.draft = Some(Inputs {
            pm: Some(90.),
            ..excluded.inputs
        });
        let loaded: Snapshot =
            serde_json::from_slice(&serde_json::to_vec(&saved).unwrap()).unwrap();
        assert_eq!(loaded.scorecard().unwrap().inputs.qa_returns, Some(1));
        let mut fresh = SprintData {
            observed: Some(observed),
            ..Default::default()
        };
        fresh.refresh_draft(loaded.kpi);
        let card = fresh.scorecard(None).unwrap();
        assert_eq!(card.inputs.qa_returns, Some(1));
        let events =
            serde_json::to_value(card.observed.unwrap().automatic.unwrap().returns).unwrap();
        assert_eq!(events[0]["excluded"], true);
        assert!(events[1].get("excluded").is_none());
        assert!(fresh.set_return_excluded("QA-1:b".into(), false));
        let restored = fresh.scorecard(None).unwrap();
        assert_eq!(restored.inputs.qa_returns, Some(2));
        assert_eq!(restored.inputs.pm, Some(90.));
        fresh.draft.as_mut().unwrap().qa_returns = Some(4);
        assert!(fresh.set_return_excluded("QA-1:d".into(), true));
        let manual = fresh.scorecard(None).unwrap();
        assert_eq!(manual.inputs.qa_returns, Some(4));
        assert_eq!(manual.baseline.qa_returns, Some(1));
        assert!(manual.needs_review);
    }

    #[test]
    fn review_exclusions_survive_refresh_alongside_legacy_qa_decisions() {
        use automatic::{Automatic, Return};
        let at = jiff::Timestamp::UNIX_EPOCH;
        let change = |from, to, id, index| {
            Return::transition("DEV-1", at, from, to, false)
                .unwrap()
                .with_source(id, index)
        };
        let mut observed = Observed::default();
        observed.record("DEV-1", Some(true), None, "Pending");
        observed.automatic = Some(Automatic {
            returns: Some(vec![
                change("Progress review", "Pending", "review", 5),
                change("In QA", "Pending", "qa", 3),
                change("Progress review", "In Development", "other", 1),
            ]),
            ..Default::default()
        });
        let mut legacy = serde_json::to_value(SprintData::default()).unwrap();
        legacy["excluded_qa"] = serde_json::json!(["DEV-1:qa"]);
        let mut saved: SprintData = serde_json::from_value(legacy).unwrap();
        saved.observed = Some(observed.clone());
        let initial = saved.baseline();
        assert_eq!(
            (initial.review_returns, initial.qa_returns),
            (Some(2), Some(0))
        );
        saved.draft = Some(initial);
        assert!(saved.set_return_excluded("DEV-1:review".into(), true));
        let loaded = serde_json::from_slice(&serde_json::to_vec(&saved).unwrap()).unwrap();
        let mut fresh = SprintData {
            observed: Some(observed),
            ..Default::default()
        };
        fresh.refresh_draft(loaded);
        let card = fresh.scorecard(None).unwrap();
        assert_eq!(
            (card.inputs.review_returns, card.inputs.qa_returns),
            (Some(1), Some(0))
        );
        assert_eq!(card.metrics[1].percent, Some(50.));
        let events =
            serde_json::to_value(card.observed.unwrap().automatic.unwrap().returns).unwrap();
        assert_eq!(events[0]["excluded"], true);
        assert_eq!(events[1]["excluded"], true);
        assert!(events[2].get("excluded").is_none());
        assert!(fresh.set_return_excluded("DEV-1:review".into(), false));
        let restored = fresh.scorecard(None).unwrap();
        assert_eq!(
            (restored.inputs.review_returns, restored.inputs.qa_returns),
            (Some(2), Some(0))
        );
        fresh.draft.as_mut().unwrap().review_returns = Some(4);
        assert!(fresh.set_return_excluded("DEV-1:other".into(), true));
        let manual = fresh.scorecard(None).unwrap();
        assert_eq!(manual.inputs.review_returns, Some(4));
        assert_eq!(manual.baseline.review_returns, Some(1));
        assert!(manual.needs_review);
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
