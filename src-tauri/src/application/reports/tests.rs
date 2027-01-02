use super::*;
use crate::{
    application::{IssueType, TicketReport},
    domain::{Event, Status::*, timeline},
};
use jiff::SignedDuration as Duration;

fn day(n: i64) -> Timestamp {
    Timestamp::UNIX_EPOCH + Duration::from_hours(n * 24)
}

fn ticket(key: &str, changes: Vec<(i64, Status)>) -> TicketReport {
    TicketReport {
        answers: Default::default(),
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
    let data = build(&report, window, None, None);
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
    assert_eq!(
        data.aging[0].age_ms,
        Duration::from_hours(4 * 24).as_millis() as i64
    );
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
    let data = build(&report, None, None, None);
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
    assert_eq!(
        data.aging[3].age_ms,
        Duration::from_hours(10 * 24).as_millis() as i64
    );
    assert_eq!(
        data.aging[3].in_status_ms,
        Duration::from_hours(2 * 24).as_millis() as i64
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
        let risk_at = |d: i64, ms| {
            aging::risk(
                &stage,
                Duration::from_hours(d * 24) + Duration::from_millis(ms),
            )
        };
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
    let data = build(&report, window, None, None);
    assert_eq!(data.cycles.len(), 1);
    assert_eq!(data.cycles[0].key, "A");
    assert_eq!(data.cycles[0].at, day(5).as_millisecond());
    let elapsed = Duration::from_hours(6 * 24).as_millis() as i64;
    assert_eq!(data.cycles[0].cycle_ms, elapsed);
    let (lead, cycle) = ticket_times(&report.tickets[0].timeline.visits);
    let cycle = cycle.unwrap();
    assert_eq!((cycle.start_index, cycle.end_index), (2, 6));
    assert_eq!(cycle.totals_ms.values().sum::<i64>(), elapsed);
    assert_eq!(lead.totals_ms.values().sum::<i64>(), 10 * 86_400_000);
    assert_eq!(cycle.totals_ms[&Done], 86_400_000);
    assert!(ticket_times(&report.tickets[1].timeline.visits).1.is_none());
    assert_eq!(data.mean_ms, Some(elapsed as f64));
    assert_eq!(data.deviation_ms, Some(0.));
    assert_eq!(data.missing_cycle_starts, 1);
    assert_eq!(data.series.last().unwrap().resolved, 2);
}

#[test]
fn open_cycle_keeps_later_queue_visits_and_runs_through_snapshot_time() {
    let item = ticket(
        "A",
        vec![
            (0, Other("To Do".into())),
            (2, Other("Ready for development".into())),
            (3, Development),
            (4, Other("To Do".into())),
            (5, Development),
            (8, Pending),
        ],
    );
    let (lead, cycle) = ticket_times(&item.timeline.visits);
    let cycle = cycle.unwrap();
    assert_eq!((cycle.start_index, cycle.end_index), (2, 6));
    assert_eq!(lead.totals_ms.values().sum::<i64>(), 10 * 86_400_000);
    assert_eq!(cycle.totals_ms.values().sum::<i64>(), 7 * 86_400_000);
    assert_eq!(cycle.totals_ms[&Other("To Do".into())], 86_400_000);
    assert_eq!(cycle.totals_ms[&Development], 4 * 86_400_000);
    assert_eq!(cycle.totals_ms[&Pending], 2 * 86_400_000);
}

#[test]
fn missing_active_start_is_distinct_from_a_zero_length_cycle() {
    let mut report = example();
    report.tickets = vec![ticket("A", vec![(1, Done)])];
    let data = build(&report, None, None, None);
    assert_eq!(data.missing_cycle_starts, 1);
    assert!(data.cycles.is_empty());
    assert_eq!((data.mean_ms, data.deviation_ms), (None, None));
    report
        .tickets
        .push(ticket("B", vec![(2, Development), (2, Done)]));
    let data = build(&report, None, None, None);
    assert_eq!(data.cycles.len(), 1);
    assert_eq!(data.mean_ms, Some(0.));
    let (_, cycle) = ticket_times(&report.tickets[1].timeline.visits);
    assert_eq!(cycle.unwrap().totals_ms[&Development], 0);
}

#[test]
fn zero_duration_visits_have_a_stage() {
    let data = build(&example(), None, None, None);
    assert_eq!(data.series.last().unwrap().done, 3);
}

#[test]
fn scope_tracks_first_entry_for_tasks_stories_and_subtasks() {
    use crate::application::workspace::{SprintChange, SprintHistory};
    let mut report = example();
    let mut membership = BTreeMap::new();
    report.tickets.clear();
    let mut add = |key: &str, kind: &str, created, changes: &[(i64, bool)]| {
        let mut item = ticket(key, vec![(created, Development)]);
        item.kind.issue_type = Some(kind.into());
        item.kind.subtask = Some(key == "sub");
        report.tickets.push(item);
        membership.insert(
            key.into(),
            SprintHistory::Direct(
                changes
                    .iter()
                    .map(|&(day_number, joined)| SprintChange {
                        at: day(day_number),
                        from: if joined { vec![17] } else { vec![17, 7] },
                        to: if joined { vec![17, 7] } else { vec![17] },
                    })
                    .collect(),
            ),
        );
    };
    add("backlog", "Task", -5, &[(3, true), (4, false), (5, true)]);
    add("story", "Story", 1, &[(3, true)]);
    add("direct", " user STORY ", 7, &[]);
    add("initial", "Task", -1, &[(0, true), (1, false), (2, true)]);
    add("old", "Task", -2, &[]);
    add("late", "Task", 1, &[(8, true)]);
    add("sub", "QA check", 1, &[]);
    add("child", "Sub-task", 1, &[(3, true)]);
    for kind in ["Bug", "User Feedback", "Epic"] {
        add(kind, kind, 2, &[]);
    }
    add("legacy", "Story", 2, &[]);
    add("mismatch", "Task", 1, &[(3, true), (5, false)]);
    add("gap", "Task", 1, &[(3, true), (4, true)]);
    membership.remove("legacy");
    let chart = ScopeChart::build(
        &report,
        Window {
            start: day(0),
            through: day(7),
        },
        7,
        crate::application::workspace::SprintState::Closed,
        &membership,
    );
    let chart = serde_json::to_value(chart).unwrap();
    assert_eq!(chart["unknown"], 3);
    assert_eq!(
        chart["series"],
        serde_json::json!([
            {"at": day(0).as_millisecond(), "tasks":0, "stories":0, "subtasks":0, "total":0},
            {"at": day(1).as_millisecond(), "tasks":0, "stories":0, "subtasks":1, "total":1},
            {"at": day(3).as_millisecond(), "tasks":1, "stories":1, "subtasks":2, "total":4},
            {"at": day(7).as_millisecond(), "tasks":1, "stories":2, "subtasks":2, "total":5}
        ])
    );
    assert_eq!(
        chart["additions"],
        serde_json::json!([
            {"key":"sub", "at":day(1), "inferred":true},
            {"key":"backlog", "at":day(3), "inferred":false},
            {"key":"story", "at":day(3), "inferred":false},
            {"key":"child", "at":day(3), "inferred":false},
            {"key":"direct", "at":day(7), "inferred":true}
        ])
    );
}
