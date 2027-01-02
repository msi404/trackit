//! Infrastructure adapters and the offline example workspace.
pub mod credentials;
pub mod jira;
pub mod ollama;
#[cfg(windows)]
#[path = "infrastructure/windows.rs"]
pub mod platform;
#[cfg(target_os = "macos")]
#[path = "infrastructure/macos.rs"]
pub mod platform;
pub mod storage;
use crate::application::{IssueType, Link, Sprint, Ticket};
use crate::domain::{Comment, Event, Reply, Status};
use Status::*;
use jiff::{SignedDuration as Duration, Timestamp};

// Build an ordered history ending at the sprint snapshot. Durations are in minutes.
fn ticket(as_of: Timestamp, key: &str, title: &str, stages: &[(Status, i64)]) -> Ticket {
    let mut at = as_of - Duration::from_mins(stages.iter().map(|(_, minutes)| minutes).sum());
    let events = stages
        .iter()
        .map(|(status, minutes)| {
            let entry = Event {
                status: status.clone(),
                at,
            };
            at += Duration::from_mins(*minutes);
            entry
        })
        .collect();
    let kind = match key {
        "WEB-246" | "WEB-241" => "Task",
        "WEB-239" => "User Story",
        _ => "Sub-task",
    };
    Ticket {
        kind: IssueType {
            issue_type: Some(kind.into()),
            subtask: Some(kind == "Sub-task"),
        },
        key: key.into(),
        title: title.into(),
        events,
        links: vec![],
        comments: vec![],
    }
}

fn note(mut ticket: Ticket, offset: i64, author: &str, text: &str) -> Ticket {
    let pending = ticket
        .events
        .iter()
        .find(|e| e.status == Pending)
        .expect("sample Pending visit");
    let mut comment = Comment {
        id: format!("{}-{}", ticket.key, ticket.comments.len() + 1),
        at: pending.at + Duration::from_mins(offset),
        author: author.into(),
        text: text.into(),
        mentions: vec![],
        reply: None,
    };
    if let Some(parent) = ticket.comments.last() {
        let mention = format!("@{}", parent.author);
        comment.text = format!("{mention} {text}");
        comment.mentions.push((0, mention.len()));
        comment.reply = Some(Reply::Parent(parent.id.clone()));
    }
    ticket.comments.push(comment);
    ticket
}

fn linked(mut ticket: Ticket, key: &str, title: &str, blocks: bool) -> Ticket {
    ticket.links.push(Link {
        key: key.into(),
        title: title.into(),
        relation: if blocks { "Blocked by" } else { "Related to" }.into(),
        status_category: None,
        status: Some(if blocks { "In Progress" } else { "Done" }.into()),
        kind: IssueType {
            issue_type: Some(if blocks { "Bug" } else { "Task" }.into()),
            subtask: Some(false),
        },
        priority: Some(if blocks { "High" } else { "Medium" }.into()),
        assignee: Some(if blocks { "Alex Kim" } else { "Maya Chen" }.into()),
    });
    ticket
}

pub fn sample_links() -> Vec<(Timestamp, Ticket)> {
    let sprint = samples().remove(0);
    let mut result = vec![];
    for parent in sprint.my_tickets {
        for link in parent.links {
            let mut stages = vec![
                (Other("To Do".into()), 90),
                (Other("In Progress".into()), 210),
            ];
            if link.status.as_deref() == Some("Done") {
                stages.push((Done, 45));
            }
            let mut item = ticket(sprint.as_of, &link.key, &link.title, &stages);
            item.kind = link.kind;
            if link.key == "API-126" {
                item = linked(item, "API-114", "Stream CSV exports", false);
            }
            if link.key == "API-114" {
                item = linked(item, "API-126", "Expose archived order status", true);
            }
            result.push((sprint.as_of, item));
        }
    }
    result
}

pub fn sample_worklogs(index: usize) -> crate::application::worklog::Worklogs {
    use crate::application::worklog::{Entry, Worklogs};
    let entry = |id: u32, key: &str, start: &str, minutes: u32, logged: &str| {
        let logged = logged.parse().unwrap();
        Entry {
            id: id.to_string(),
            key: key.into(),
            seconds: minutes * 60,
            started: start.parse().unwrap(),
            logged_at: Some(logged),
            updated: Some(logged),
        }
    };
    let entries = if index == 0 {
        let mut edited = entry(
            104,
            "WEB-246",
            "2026-12-23T06:15:00Z",
            105,
            "2026-12-23T08:21:19Z",
        );
        edited.updated = Some("2026-12-23T09:03:20Z".parse().unwrap());
        vec![
            entry(
                101,
                "WEB-232",
                "2026-12-22T16:45:00Z",
                75,
                "2026-12-22T18:04:16Z",
            ),
            entry(
                102,
                "WEB-248",
                "2026-12-22T19:30:00Z",
                45,
                "2026-12-23T05:43:11Z",
            ),
            entry(
                103,
                "WEB-243",
                "2026-12-23T05:00:00Z",
                60,
                "2026-12-23T06:02:40Z",
            ),
            edited,
            entry(
                105,
                "WEB-236",
                "2026-12-23T08:30:00Z",
                90,
                "2026-12-23T10:02:41Z",
            ),
            entry(
                106,
                "WEB-248",
                "2026-12-23T10:15:00Z",
                30,
                "2026-12-23T10:48:52Z",
            ),
            entry(
                107,
                "WEB-246",
                "2026-12-23T11:30:00Z",
                120,
                "2026-12-23T13:35:08Z",
            ),
        ]
    } else {
        vec![
            entry(
                90,
                "WEB-222",
                "2026-12-08T19:00:00Z",
                60,
                "2026-12-08T20:03:42Z",
            ),
            entry(
                91,
                "WEB-219",
                "2026-12-09T06:00:00Z",
                90,
                "2026-12-09T07:38:27Z",
            ),
        ]
    };
    Worklogs {
        timezone: Some("Asia/Baghdad".into()),
        original_estimates_seconds: if index == 0 {
            [
                ("WEB-246".into(), 14400),
                ("WEB-236".into(), 5400),
                ("WEB-248".into(), 7200),
                ("WEB-232".into(), 4500),
            ]
            .into()
        } else {
            [("WEB-222".into(), 7200), ("WEB-219".into(), 5400)].into()
        },
        jira_seconds: if index == 0 {
            [
                ("WEB-246".into(), 13500),
                ("WEB-236".into(), 6000),
                ("WEB-248".into(), 4500),
                ("WEB-232".into(), 4500),
                ("WEB-243".into(), 3600),
            ]
            .into()
        } else {
            [("WEB-222".into(), 3600), ("WEB-219".into(), 5400)].into()
        },
        entries,
        unavailable: vec![],
    }
}

pub fn samples() -> Vec<Sprint> {
    let now = "2026-12-23T15:00:00Z".parse().unwrap();
    let previous = now - Duration::from_hours(14 * 24);
    let current = vec![
        linked(
            note(
                ticket(
                    now,
                    "WEB-248",
                    "Add filters to the orders table",
                    &[
                        (Development, 540),
                        (CodeReview, 150),
                        (ReadyForQa, 105),
                        (InQa, 120),
                        (Pending, 255),
                    ],
                ),
                0,
                "Maya Chen",
                "Should archived orders appear in the default view? We need a product decision before we can sign off.",
            ),
            "API-126",
            "Expose archived order status",
            true,
        ),
        ticket(
            now,
            "WEB-246",
            "Update checkout validation",
            &[(Development, 750), (CodeReview, 315)],
        ),
        note(
            ticket(
                now,
                "WEB-243",
                "Improve mobile navigation",
                &[
                    (Development, 360),
                    (CodeReview, 90),
                    (ReadyForQa, 60),
                    (InQa, 90),
                    (Pending, 120),
                    (InQa, 165),
                ],
            ),
            0,
            "Liam Patel",
            "Can you share the device size and steps for testing the collapsed menu?",
        ),
        ticket(
            now,
            "WEB-241",
            "Build the payment history view",
            &[(Development, 630)],
        ),
        linked(
            ticket(
                now,
                "WEB-239",
                "Add CSV export to reports",
                &[(Development, 510), (CodeReview, 240), (ReadyForQa, 390)],
            ),
            "API-114",
            "Stream CSV exports",
            false,
        ),
        linked(
            note(
                note(
                    ticket(
                        now,
                        "WEB-236",
                        "Fix session timeout redirect",
                        &[
                            (Development, 210),
                            (CodeReview, 60),
                            (ReadyForQa, 30),
                            (InQa, 60),
                            (Pending, 90),
                        ],
                    ),
                    0,
                    "Maya Chen",
                    "The session expires, but the page stays on the dashboard instead of redirecting to sign in.",
                ),
                65,
                "Alex Kim",
                "The API still returns 200 for an expired session. We are blocked by API-121 until the backend fix is deployed.",
            ),
            "API-121",
            "[BE] Reject expired sessions",
            true,
        ),
        linked(
            note(
                ticket(
                    now,
                    "WEB-232",
                    "Add profile photo upload",
                    &[
                        (Development, 390),
                        (CodeReview, 120),
                        (ReadyForQa, 90),
                        (InQa, 75),
                        (Pending, 180),
                        (InQa, 45),
                        (Done, 480),
                    ],
                ),
                0,
                "Liam Patel",
                "Where can QA find the supported image formats for this test?",
            ),
            "API-103",
            "Accept profile image uploads",
            false,
        ),
        ticket(
            now,
            "WEB-229",
            "Refresh empty search results",
            &[
                (Development, 180),
                (CodeReview, 45),
                (ReadyForQa, 45),
                (InQa, 90),
                (Done, 780),
            ],
        ),
    ];
    let earlier = vec![
        ticket(
            previous,
            "WEB-222",
            "Add address autocomplete",
            &[
                (Development, 720),
                (CodeReview, 120),
                (ReadyForQa, 60),
                (InQa, 30),
                (Pending, 90),
                (InQa, 30),
                (Done, 180),
            ],
        ),
        ticket(
            previous,
            "WEB-219",
            "Polish account preferences",
            &[
                (Development, 480),
                (CodeReview, 90),
                (ReadyForQa, 240),
                (InQa, 60),
                (Done, 300),
            ],
        ),
    ];
    vec![
        Sprint {
            name: "Sprint 24".into(),
            as_of: now,
            my_tickets: current,
        },
        Sprint {
            name: "Sprint 23".into(),
            as_of: previous,
            my_tickets: earlier,
        },
    ]
}
