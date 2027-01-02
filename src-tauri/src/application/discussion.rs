//! One pass over the discussion, followed by one independent decision per
//! Pending visit. A post is cited at most once and always keeps its Jira ID.
mod language;
mod semantic;
pub(crate) use language::is_status_update;
pub(crate) use semantic::related_questions;
#[cfg(test)]
mod tests;

use super::{Link, PendingClassifier};
use crate::domain::{Area, Comment, PendingReview, Reason, Signal, Source, Status, Visit};
use Signal::*;
use jiff::Timestamp;
use language::Evidence;
use std::collections::{BTreeMap, BTreeSet};

pub struct ConversationEngine;

/// Link answers after classification so later outcomes never replace the
/// original reason. Explicit replies can arrive after a different visit.
pub(super) fn follow_ups(
    visits: &[Visit],
    comments: &[Comment],
    reviews: &mut BTreeMap<usize, PendingReview>,
    as_of: Timestamp,
) -> BTreeMap<String, String> {
    use crate::domain::Reply;
    let mut earlier = BTreeMap::<&str, &Comment>::new();
    let mut answers = BTreeMap::new();
    for note in comments
        .iter()
        .filter(|c| c.at >= visits[0].event.at && c.at <= as_of)
    {
        if let Some(Reply::Parent(id) | Reply::AddressedToPrevious(id)) = &note.reply
            && let Some(parent) = earlier.get(id.as_str())
            && language::asks_question(&parent.text)
            && language::answers_question(&note.text)
        {
            answers.insert(id.clone(), note.id.clone());
        }
        earlier.insert(&note.id, note);
    }
    let done = visits.last().filter(|v| v.event.status == Status::Done);
    for review in reviews.values_mut() {
        if review.reason == Reason::Bug {
            review.resolved_at = done.map(|v| v.event.at);
        }
        let replies: Vec<_> = review
            .sources
            .iter()
            .filter_map(|source| answers.get(&source.comment_id))
            .collect();
        if replies.is_empty() {
            continue;
        }
        for id in replies {
            if let Some(source) = review.sources.iter_mut().find(|s| s.comment_id == *id) {
                source.signals.insert(Answer);
            } else {
                review.sources.push(Source {
                    comment_id: id.clone(),
                    signals: BTreeSet::from([Answer]),
                });
            }
        }
        review
            .sources
            .sort_by_key(|source| earlier.get(source.comment_id.as_str()).map(|c| c.at));
    }
    answers
}

impl PendingClassifier for ConversationEngine {
    fn classify(
        &self,
        visits: &[Visit],
        comments: &[Comment],
        links: &[Link],
        as_of: Timestamp,
    ) -> BTreeMap<usize, PendingReview> {
        let mut cases = BTreeMap::new();
        for (i, visit) in visits.iter().enumerate() {
            if visit.event.status == Status::Pending {
                cases.insert(i, Case::default());
            }
        }
        if cases.is_empty() {
            return BTreeMap::new();
        }

        let mut reviewed = 0;
        for comment in comments {
            if comment.at < visits[0].event.at || comment.at > as_of {
                continue;
            }
            reviewed += 1;
            let evidence = language::read(&comment.text, links);
            if evidence.signals.is_empty() {
                continue;
            }
            let at = visits.partition_point(|v| v.event.at <= comment.at) - 1;
            if let Some(index) = associate(at, &evidence, visits, &cases) {
                let case = cases.get_mut(&index).expect("assigned to a Pending visit");
                if index > at && evidence.has(Resolution) && evidence.signals.len() == 1 {
                    // A resolved earlier issue is not a reason for the next return.
                    case.notes.clear();
                } else {
                    case.notes.push((&comment.id, evidence));
                }
            }
        }
        cases
            .into_iter()
            .map(|(i, case)| (i, case.decide(reviewed)))
            .collect()
    }
}

// A discussion can start before a move, or include a late correction after
// leaving Pending. Prefer explicit back-references over chronological proximity.
fn associate(
    at: usize,
    evidence: &Evidence,
    visits: &[Visit],
    cases: &BTreeMap<usize, Case<'_>>,
) -> Option<usize> {
    if cases.contains_key(&at) {
        return Some(at);
    }
    if let Some((&previous, case)) = cases.range(..at).next_back() {
        let reopened = visits[previous + 1..at]
            .iter()
            .any(|v| v.event.status.completed());
        let shared_key = !evidence.keys.is_empty()
            && case
                .notes
                .iter()
                .any(|(_, prior)| !prior.keys.is_disjoint(&evidence.keys));
        let diagnosis = evidence.has(Disputed)
            || evidence.has(Blocker)
            || OBSTACLES.iter().any(|(signal, _, _)| evidence.has(*signal))
            || evidence
                .signals
                .iter()
                .any(|s| matches!(s, Context(_) | RuledOut(_)));
        let follow_up = !case.notes.is_empty()
            && diagnosis
            && (shared_key || (evidence.follow_up && !visits[at].event.status.completed()));
        if !reopened
            && (evidence.has(Correction)
                || evidence.retrospective
                || follow_up
                || (shared_key && evidence.has(Resolution)))
        {
            return Some(previous);
        }
    }
    if visits[at].event.status.completed() || evidence.has(Correction) || evidence.retrospective {
        return None;
    }
    let (&next, _) = cases.range(at + 1..).next()?;
    if next == at + 1
        || (evidence.mentions_pending
            && !visits[at..next].iter().any(|v| v.event.status.completed()))
    {
        return Some(next);
    }
    None
}

#[derive(Default)]
struct Case<'a> {
    notes: Vec<(&'a str, Evidence)>,
}

impl Case<'_> {
    fn decide(self, reviewed_count: usize) -> PendingReview {
        let mut review = PendingReview {
            reviewed_count,
            ..PendingReview::default()
        };
        let mut signals = BTreeSet::new();
        let mut retracted = false;
        let mut expected = None;
        let mut actual = None;
        let mut areas = BTreeSet::new();
        let mut keys = BTreeSet::new();
        for (id, evidence) in self.notes {
            // A later explicit rebuttal can retract a failure. A successful
            // retest alone only tells us what happened after the original report.
            if evidence.has(Disputed) {
                retracted |= signals.contains(&Failure)
                    || (signals.contains(&Expected) && signals.contains(&Actual));
                expected = None;
                actual = None;
                areas.clear();
                for old in [Failure, Expected, Actual, Dependency, Blocker] {
                    signals.remove(&old);
                }
            }
            if evidence.signals.len() == 1 && evidence.has(Resolution) && signals.is_empty() {
                continue;
            }
            if evidence.expected.is_some() {
                expected = evidence.expected;
            }
            if evidence.actual.is_some() {
                actual = evidence.actual;
            }
            for area in &evidence.denied {
                areas.remove(area);
            }
            for &signal in &evidence.signals {
                if let Context(area) = signal {
                    areas.insert(area);
                    signals.remove(&RuledOut(area));
                }
                signals.insert(signal);
            }
            if !evidence.signals.is_empty() {
                keys.extend(evidence.keys);
                review.sources.push(Source {
                    comment_id: id.to_owned(),
                    signals: evidence.signals,
                });
            }
        }

        if expected.is_some() && expected == actual {
            signals.remove(&Expected);
            signals.remove(&Actual);
        }
        let (reason, summary) = suggestion(&signals, retracted);
        review.reason = reason;
        if !review.sources.is_empty() {
            let mut explanation = summary.to_owned();
            if !signals.contains(&Correction) {
                review.area = match areas.len() {
                    0 if reason == Reason::BusinessQuestion => Some(Area::Product),
                    1 => areas.first().copied(),
                    _ => None,
                };
                explain_context(&mut explanation, &signals, review.area, areas.len() > 1);
            }
            review.explanation = Some(explanation);
        }
        review.related_keys = keys.into_iter().collect();
        review
    }
}

const OBSTACLES: [(Signal, Reason, &str); 4] = [
    (
        EnvironmentUnavailable,
        Reason::TestEnvironment,
        "The discussion reports an unavailable or unstable test environment.",
    ),
    (
        AccessRequired,
        Reason::MissingAccess,
        "Testing requires access, permissions or credentials that are missing.",
    ),
    (
        TestDataRequired,
        Reason::MissingTestData,
        "The comments request test data or report that the available data is unusable.",
    ),
    (
        AwaitingDeployment,
        Reason::DeploymentDelay,
        "The discussion indicates that a deployment or release is still needed.",
    ),
];

fn suggestion(signals: &BTreeSet<Signal>, retracted: bool) -> (Reason, &'static str) {
    let has = |signal| signals.contains(&signal);
    let compared = has(Expected) && has(Actual);
    let failure = has(Failure) || compared;
    let mut obstacles = OBSTACLES.into_iter().filter(|(signal, _, _)| has(*signal));
    if has(Correction) {
        (
            Reason::AccidentalMove,
            "A comment describes an accidental move into Pending.",
        )
    } else if failure && has(Disputed) {
        (
            Reason::Uncategorized,
            "The comments disagree about whether there is a defect.",
        )
    } else if failure && has(Decision) {
        (
            Reason::Uncategorized,
            "A failure and an open product decision were both reported. The reason for this return is unclear.",
        )
    } else if failure {
        (
            Reason::Bug,
            if compared {
                "The comments describe expected and observed results."
            } else {
                "A comment reports a failed check or unexpected behavior."
            },
        )
    } else if has(Decision) {
        (
            Reason::BusinessQuestion,
            if retracted {
                "A later comment disputes the defect. The discussion asks for a product decision."
            } else {
                "A comment asks for a business rule, scope decision or approval."
            },
        )
    } else if let Some((_, reason, explanation)) = obstacles.next() {
        if obstacles.next().is_some() {
            (
                Reason::Uncategorized,
                "The comments describe several blockers without identifying which caused this return.",
            )
        } else {
            (reason, explanation)
        }
    } else if has(Clarification) {
        (
            Reason::Clarification,
            "A comment requests an explanation, reproduction steps or test instructions.",
        )
    } else if has(Blocker) {
        (
            Reason::DependencyBlocker,
            "The discussion identifies other work, a service or a team blocking progress.",
        )
    } else if has(Disputed) {
        (
            Reason::Uncategorized,
            if retracted {
                "A later comment disputes the original defect report."
            } else {
                "A comment disputes the defect. The cause of this return is unclear."
            },
        )
    } else if has(Dependency) {
        (
            Reason::Uncategorized,
            "The comments describe a wait without a confirmed failure or question.",
        )
    } else {
        (
            Reason::Uncategorized,
            "The comments provide context but do not establish a reason for this move.",
        )
    }
}

fn explain_context(
    summary: &mut String,
    signals: &BTreeSet<Signal>,
    area: Option<Area>,
    mixed: bool,
) {
    let has = |signal| signals.contains(&signal);
    if mixed {
        summary.push_str(" The comments point to several possible areas.");
    } else if has(Dependency) || has(Blocker) {
        summary.push_str(match area {
            Some(Area::Backend) => " The discussion points to a backend dependency.",
            Some(Area::Frontend) => " The discussion points to a frontend dependency.",
            Some(Area::TestEnvironment) => " The comments identify a test environment problem.",
            Some(Area::External) => " The comments identify an external dependency.",
            _ => "",
        });
    }
    if has(RuledOut(Area::Frontend)) && !has(RuledOut(Area::Backend)) {
        summary.push_str(" A comment rules out a frontend change.");
    } else if has(RuledOut(Area::Backend)) && !has(RuledOut(Area::Frontend)) {
        summary.push_str(" A comment rules out a backend change.");
    }
    if has(Resolution) && !has(Disputed) && (has(Failure) || (has(Expected) && has(Actual))) {
        summary.push_str(" The discussion also mentions a fix or successful retest.");
    }
}
