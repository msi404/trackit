//! Infrastructure adapters and the offline example workspace.
pub mod credentials;
pub mod github;
pub mod jira;
#[path = "infrastructure/windows.rs"]
pub mod platform;
pub mod storage;
use crate::application::{IssueType, Link, Sprint, Ticket};
use crate::domain::{Comment, Event, Status};
use Status::*;
use chrono::{DateTime, Duration, Utc};

// Build an ordered history ending at the sprint snapshot. Durations are in minutes.
fn ticket(as_of: DateTime<Utc>, key: &str, title: &str, stages: &[(Status, i64)]) -> Ticket {
    let mut at = as_of - Duration::minutes(stages.iter().map(|(_, minutes)| minutes).sum());
    let events = stages
        .iter()
        .map(|(status, minutes)| {
            let entry = Event {
                status: status.clone(),
                at,
            };
            at += Duration::minutes(*minutes);
            entry
        })
        .collect();
    Ticket {
        kind: IssueType {
            issue_type: Some("Sub-task".into()),
            subtask: Some(true),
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
    let comment = Comment {
        id: format!("{}-{}", ticket.key, ticket.comments.len() + 1),
        at: pending.at + Duration::minutes(offset),
        author: author.into(),
        text: text.into(),
    };
    ticket.comments.push(comment);
    ticket
}

fn linked(mut ticket: Ticket, key: &str, title: &str, blocks: bool) -> Ticket {
    ticket.links.push(Link {
        key: key.into(),
        title: title.into(),
        relation: if blocks { "Blocked by" } else { "Related to" }.into(),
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

pub fn sample_links() -> Vec<(DateTime<Utc>, Ticket)> {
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

pub fn samples() -> Vec<Sprint> {
    let now = "2026-12-23T15:00:00Z".parse().unwrap();
    let previous = now - Duration::days(14);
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
