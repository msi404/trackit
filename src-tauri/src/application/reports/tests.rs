use super::*;
use crate::{
    application::{IssueType, TicketReport},
    domain::{Event, Status::*, timeline},
};
use chrono::Duration;

fn day(n: i64) -> DateTime<Utc> {
    DateTime::UNIX_EPOCH + Duration::days(n)
}

fn ticket(key: &str, changes: Vec<(i64, Status)>) -> TicketReport {
    TicketReport {
        key: key.into(),
        title: key.into(),
        kind: IssueType {
            issue_type: Some("Bug".into()),
            subtask: Some(false),
        },
        links: vec![],
        comments: vec![],
        timeline: timeline(
            changes
                .into_iter()
                .map(|(n, status)| Event { at: day(n), status })
                .collect(),
            day(10),
        )
        .unwrap(),
    }
}

fn example() -> Report {
    Report {
        name: "Test".into(),
        as_of: day(10),
        totals_ms: Default::default(),
        counts: Default::default(),
        tickets: vec![
            ticket(
                "A",
                vec![(-2, Development), (1, Done), (3, Pending), (9, Done)],
            ),
            ticket(
                "B",
                vec![(1, Development), (3, Done), (4, Completed("Closed".into()))],
            ),
            ticket(
                "C",
                vec![
                    (2, Development),
                    (2, Done),
                    (4, Development),
                    (7, Done),
                    (8, Pending),
                ],
            ),
            ticket("D", vec![(3, Other("To Do".into()))]),
            ticket("E", vec![(10, Done)]),
        ],
    }
}

#[test]
fn flow_handles_carryover_same_instant_changes_reopens_and_close() {
    let report = example();
    let window = Some(Window {
        start: day(0),
        through: day(7),
    });
    let data = build(&report, window, None);
    let first = data.series.first().unwrap();
    assert_eq!((first.scope, first.remaining, first.created), (1, 1, 0));
    let last = data.series.last().unwrap();
    assert_eq!(
        (
            last.scope,
            last.done,
            last.remaining,
            last.created,
            last.resolved
        ),
        (4, 2, 2, 3, 2)
    );
    assert!(
        data.series
            .iter()
            .all(|p| p.stages.iter().sum::<usize>() == p.scope && p.done + p.remaining == p.scope)
    );
    assert_eq!(data.mean_ms, Some(3.5 * 86400000.));
    assert_eq!(data.deviation_ms, Some(1.5 * 86400000.));
    assert_eq!(data.aging.len(), 1);
    assert_eq!(data.aging[0].key, "A");
    assert_eq!(data.aging[0].risk, Some(Risk::High));
    assert_eq!(data.aging[0].age_ms, Duration::days(4).num_milliseconds());
}

#[test]
fn wip_risk_uses_the_current_visit_and_preserves_unrated_statuses() {
    let mut report = example();
    report.tickets = vec![
        ticket("A", vec![(0, InQa), (7, Development), (8, InQa)]),
        ticket("B", vec![(8, CodeReview)]),
        ticket("C", vec![(7, Pending)]),
        ticket("D", vec![(0, Other("Custom".into()))]),
        ticket("E", vec![(6, Other("In Progress".into()))]),
    ];
    let data = build(&report, None, None);
    let risks: Vec<_> = data
        .aging
        .iter()
        .map(|a| (a.key.as_str(), a.risk))
        .collect();
    assert_eq!(
        risks,
        [
            ("C", Some(Risk::High)),
            ("E", Some(Risk::Medium)),
            ("B", Some(Risk::Medium)),
            ("A", Some(Risk::Low)),
            ("D", None),
        ]
    );
    assert_eq!(data.aging[3].age_ms, Duration::days(10).num_milliseconds());
    assert_eq!(
        data.aging[3].in_status_ms,
        Duration::days(2).num_milliseconds()
    );
}

#[test]
fn wip_limits_are_inclusive_without_rounding_to_days() {
    for (stage, low, medium) in [
        (Development, 2, 4),
        (Other("In Progress".into()), 2, 4),
        (CodeReview, 1, 2),
        (Other("Progress review".into()), 1, 2),
        (Other(" PROGRESS REVIEW ".into()), 1, 2),
        (ReadyForQa, 1, 2),
        (InQa, 2, 3),
        (Pending, 1, 2),
    ] {
        let risk_at = |d, ms| aging::risk(&stage, Duration::days(d) + Duration::milliseconds(ms));
        assert_eq!(risk_at(low, 0), Some(Risk::Low));
        assert_eq!(risk_at(low, 1), Some(Risk::Medium));
        assert_eq!(risk_at(medium, 0), Some(Risk::Medium));
        assert_eq!(risk_at(medium, 1), Some(Risk::High));
    }
}

#[test]
fn cycle_excludes_initial_queue_and_keeps_rework_and_pre_sprint_time() {
    let mut report = example();
    report.tickets = vec![
        ticket(
            "A",
            vec![
                (-5, Other("Backlog".into())),
                (-3, Other("To Do".into())),
                (-1, Development),
                (1, Pending),
                (2, Done),
                (3, Development),
                (5, Done),
                (6, Completed("Closed".into())),
            ],
        ),
        ticket("B", vec![(1, Other("Open".into())), (4, Done)]),
    ];
    let window = Some(Window {
        start: day(0),
        through: day(7),
    });
    let data = build(&report, window, None);
    assert_eq!(data.cycles.len(), 1);
    assert_eq!(data.cycles[0].key, "A");
    assert_eq!(data.cycles[0].at, day(5).timestamp_millis());
    let elapsed = Duration::days(6).num_milliseconds();
    assert_eq!(data.cycles[0].cycle_ms, elapsed);
    assert_eq!(data.mean_ms, Some(elapsed as f64));
    assert_eq!(data.deviation_ms, Some(0.));
    assert_eq!(data.missing_cycle_starts, 1);
    assert_eq!(data.series.last().unwrap().resolved, 2);
}

#[test]
fn missing_active_start_is_distinct_from_a_zero_length_cycle() {
    let mut report = example();
    report.tickets = vec![ticket("A", vec![(1, Done)])];
    let data = build(&report, None, None);
    assert_eq!(data.missing_cycle_starts, 1);
    assert!(data.cycles.is_empty());
    assert_eq!((data.mean_ms, data.deviation_ms), (None, None));
    report
        .tickets
        .push(ticket("B", vec![(2, Development), (2, Done)]));
    let data = build(&report, None, None);
    assert_eq!(data.cycles.len(), 1);
    assert_eq!(data.mean_ms, Some(0.));
}

#[test]
fn zero_duration_visits_have_a_stage() {
    let data = build(&example(), None, None);
    assert_eq!(data.series.last().unwrap().done, 3);
}
