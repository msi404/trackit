mod application;
mod commands;
mod domain;
mod error;
mod infrastructure;
mod presentation;
use application::discussion::ConversationEngine;

#[tauri::command]
fn sample_workspace() -> Result<Vec<presentation::Dashboard>, &'static str> {
    infrastructure::samples()
        .into_iter()
        .map(|sprint| {
            application::report(sprint, &ConversationEngine)
                .map(Into::into)
                .map_err(|err| {
                    tracing::error!(%err, "Invalid sample history");
                    "Invalid sample history"
                })
        })
        .collect()
}

pub fn sample_json() -> Result<String, Box<dyn std::error::Error>> {
    Ok(serde_json::to_string_pretty(&sample_workspace()?)?)
}

fn sample_details(index: usize, at: jiff::Timestamp) -> application::workspace::SprintDetails {
    use application::workspace::{SprintDetails, SprintState};
    SprintDetails {
        state: if index == 0 {
            SprintState::Active
        } else {
            SprintState::Closed
        },
        start_date: Some(at - jiff::SignedDuration::from_hours(11 * 24)),
        end_date: Some(if index == 0 {
            at + jiff::SignedDuration::from_hours(2 * 24)
        } else {
            at
        }),
        complete_date: (index != 0).then_some(at),
    }
}

pub fn sample_insights_json() -> Result<(String, String), Box<dyn std::error::Error>> {
    let mut samples = vec![];
    let mut reports = vec![];
    for (index, sprint) in infrastructure::samples().into_iter().enumerate() {
        let at = sprint.as_of;
        let details = sample_details(index, at);
        let report = application::report(sprint, &ConversationEngine)?;
        let indicators = report
            .tickets
            .iter()
            .map(|ticket| {
                (
                    ticket.key.clone(),
                    application::insights::Indicators {
                        points: Some(2.),
                        flagged: Some(ticket.key == "WEB-248"),
                    },
                )
            })
            .collect();
        samples.push(application::insights::build(
            &report,
            Some(details),
            &indicators,
        ));
        let sprint_id = index as u64 + 1;
        let membership = report
            .tickets
            .iter()
            .map(|ticket| {
                use application::workspace::{SprintChange, SprintHistory};
                let hours = match ticket.key.as_str() {
                    "WEB-246" => 15,
                    "WEB-239" => 10,
                    "WEB-241" => 4,
                    _ => 18,
                };
                let changes = vec![SprintChange {
                    at: at - jiff::SignedDuration::from_hours(hours),
                    from: vec![],
                    to: vec![sprint_id],
                }];
                let history = if ticket.kind.inherits_sprint() {
                    SprintHistory::Inherited {
                        parent: Some(100),
                        changes: Some(changes),
                    }
                } else {
                    SprintHistory::Direct(changes)
                };
                (ticket.key.clone(), history)
            })
            .collect();
        let scope_chart = details.window(at).map(|window| {
            application::reports::ScopeChart::build(
                &report,
                window,
                sprint_id,
                details.state,
                &membership,
            )
        });
        reports.push(application::reports::build(
            &report,
            details.window(at),
            Some(application::reports::Velocity::sample(index)),
            scope_chart,
        ));
    }
    Ok((
        serde_json::to_string_pretty(&samples)?,
        serde_json::to_string_pretty(&reports)?,
    ))
}

pub fn sample_links_json() -> Result<String, Box<dyn std::error::Error>> {
    let mut items = vec![];
    for (as_of, ticket) in infrastructure::sample_links() {
        items.push(commands::LinkedTicket::Complete {
            ticket: Box::new(
                application::ticket_report(ticket, as_of, &ConversationEngine)?.into(),
            ),
            as_of,
            missing_comments: false,
        });
    }
    Ok(serde_json::to_string_pretty(&items)?)
}

fn sample_window(at: jiff::Timestamp) -> application::kpi::automatic::Window {
    application::kpi::automatic::Window {
        start: at - jiff::SignedDuration::from_hours(11 * 24),
        through: at,
    }
}

pub fn sample_worklogs_json() -> Result<String, Box<dyn std::error::Error>> {
    let reports: Vec<_> = infrastructure::samples()
        .into_iter()
        .enumerate()
        .map(|(i, s)| {
            infrastructure::sample_worklogs(i).report(Some(sample_window(s.as_of)), s.as_of)
        })
        .collect();
    Ok(serde_json::to_string_pretty(&reports)?)
}

pub fn sample_kpi_json() -> Result<String, Box<dyn std::error::Error>> {
    use application::kpi::automatic::{Automatic, Return, Team};
    use application::kpi::workload::{Load, Workload};
    use application::kpi::{Inputs, Observed, SprintData};
    let mut cards = vec![];
    for (index, sprint) in infrastructure::samples().into_iter().enumerate() {
        let mut observed = Observed::default();
        let period = sample_window(sprint.as_of);
        let mut returns = vec![];
        for ticket in sprint.my_tickets {
            for (index, pair) in ticket.events.windows(2).enumerate() {
                if period.contains(pair[1].at)
                    && let Some(event) = Return::transition(
                        &ticket.key,
                        pair[1].at,
                        &presentation::status_label(pair[0].status.clone()),
                        &presentation::status_label(pair[1].status.clone()),
                        false,
                    )
                {
                    returns.push(event.with_source(&format!("sample-{index}"), index + 1));
                }
            }
            let done = ticket
                .events
                .last()
                .is_some_and(|e| e.status == domain::Status::Done);
            observed.record(
                &ticket.key,
                ticket.kind.subtask,
                ticket.kind.issue_type.as_deref(),
                if done { "Done" } else { "Open" },
            );
        }
        let zone = jiff::tz::TimeZone::get("Asia/Baghdad").unwrap();
        let logs = infrastructure::sample_worklogs(index).calendar_times();
        observed.automatic = Some(Automatic {
            start: Some(period.start),
            through: Some(period.through),
            timezone: zone.iana_name().map(str::to_owned),
            team: Some(Team {
                done: 23,
                total: 30,
            }),
            workload: Some(Workload {
                mine: Load {
                    total: observed.subtasks.len() as u32,
                    done: observed.done.len() as u32,
                    estimated_count: observed.subtasks.len() as u32,
                    estimated_seconds: 65 * 3600,
                    ..Default::default()
                },
                peers: vec![
                    Load {
                        total: 12,
                        done: 11,
                        estimated_count: 12,
                        estimated_seconds: 90 * 3600,
                        ..Default::default()
                    },
                    Load {
                        total: 18 - observed.subtasks.len() as u32,
                        done: 12 - observed.done.len() as u32,
                        estimated_count: 18 - observed.subtasks.len() as u32,
                        estimated_seconds: 35 * 3600,
                        ..Default::default()
                    },
                ],
                ..Default::default()
            }),
            returns: Some(returns),
            calendar: Some(period.calendar(&zone, logs)),
            defects_complete: true,
            ..Default::default()
        });
        let mut data = SprintData {
            observed: Some(observed),
            ..Default::default()
        };
        let details = Some(sample_details(index, sprint.as_of));
        let inputs = data.scorecard(details)?.inputs;
        data.draft = Some(Inputs {
            lead: Some(90.),
            pm: Some(85.),
            reviewer: Some(92.),
            ..inputs
        });
        let mut card = data.scorecard(details)?;
        card.edited = false;
        cards.push(card);
    }
    Ok(serde_json::to_string_pretty(&cards)?)
}

pub fn run() {
    use tauri::Manager;
    tracing_subscriber::fmt().init();
    tauri::Builder::default()
        .setup(|app| {
            let directory = app.path().app_local_data_dir()?;
            let Some(lock) = infrastructure::storage::lock_workspace(&directory)? else {
                // A second process must never restore a disconnected session.
                std::process::exit(0);
            };
            app.manage(lock);
            app.manage(commands::local_ai::LocalAi::load(&directory));
            Ok(())
        })
        .manage(commands::Connection::default())
        .invoke_handler(tauri::generate_handler![
            sample_workspace,
            commands::load_workspace,
            commands::load_selection,
            commands::connect_jira,
            commands::jira_projects,
            commands::jira_sprints,
            commands::sync_jira,
            commands::refresh_jira,
            commands::save_capacity,
            commands::save_kpi,
            commands::set_return_excluded,
            commands::linked_ticket,
            commands::local_ai::local_ai_enabled,
            commands::local_ai::set_local_ai,
            commands::story_context,
            commands::list_stories,
            commands::planning_detail,
            commands::generate_subtasks,
            commands::review_story,
            commands::story_models,
            commands::preview_attachment,
            commands::disconnect_jira,
            commands::open_jira_issue,
            commands::open_token_page,
        ])
        .run(tauri::generate_context!())
        .expect("Unable to start Trackit");
}

#[cfg(test)]
mod tests {
    use super::*;
    use domain::Reason;

    #[test]
    fn excludes_links_and_duplicate_tickets_from_totals() {
        let mut scope = infrastructure::samples().remove(0);
        let first = scope.my_tickets.remove(0);
        assert_eq!(first.links.len(), 1);
        let duplicate = infrastructure::samples().remove(0).my_tickets.remove(0);
        scope.my_tickets = vec![first, duplicate];
        let report = application::report(scope, &ConversationEngine).unwrap();
        assert_eq!(report.tickets.len(), 1);
        assert_eq!(report.totals_ms.values().sum::<i64>(), 1170 * 60_000);
        assert_eq!(report.counts[&Reason::BusinessQuestion], 1);
    }

    #[test]
    fn missing_evidence_is_uncategorized() {
        let report =
            application::report(infrastructure::samples().remove(1), &ConversationEngine).unwrap();
        assert_eq!(report.counts[&Reason::Uncategorized], 1);
    }

    #[test]
    fn separate_pending_events_do_not_share_evidence() {
        let mut scope = infrastructure::samples().remove(0);
        scope.my_tickets.truncate(1);
        let end = scope.as_of;
        let events = &mut scope.my_tickets[0].events;
        events.push(domain::Event {
            status: domain::Status::InQa,
            at: end - jiff::SignedDuration::from_hours(1),
        });
        events.push(domain::Event {
            status: domain::Status::Pending,
            at: end,
        });
        let report = application::report(scope, &ConversationEngine).unwrap();
        let reasons: Vec<_> = report.tickets[0]
            .timeline
            .visits
            .iter()
            .filter_map(|v| v.review.as_ref().map(|a| a.reason))
            .collect();
        assert_eq!(
            reasons,
            vec![Reason::BusinessQuestion, Reason::Uncategorized]
        );
    }

    #[test]
    fn browser_snapshot_matches_desktop_output() {
        let (_, reports) = sample_insights_json().unwrap();
        assert_eq!(
            serde_json::from_str::<serde_json::Value>(&reports).unwrap(),
            serde_json::from_str::<serde_json::Value>(include_str!(
                "../../src/fixtures/reports.json"
            ))
            .unwrap()
        );
        assert_eq!(
            serde_json::from_str::<serde_json::Value>(&sample_worklogs_json().unwrap()).unwrap(),
            serde_json::from_str::<serde_json::Value>(include_str!(
                "../../src/fixtures/worklogs.json"
            ))
            .unwrap()
        );
        assert_eq!(
            serde_json::from_str::<serde_json::Value>(&sample_kpi_json().unwrap()).unwrap(),
            serde_json::from_str::<serde_json::Value>(include_str!("../../src/fixtures/kpi.json"))
                .unwrap()
        );
        assert_eq!(
            serde_json::from_str::<serde_json::Value>(&sample_links_json().unwrap()).unwrap(),
            serde_json::from_str::<serde_json::Value>(include_str!(
                "../../src/fixtures/linked.json"
            ))
            .unwrap()
        );
        let snapshot = include_str!("../../src/fixtures/workspace.json");
        let expected: serde_json::Value = serde_json::from_str(snapshot).unwrap();
        assert_eq!(
            serde_json::to_value(sample_workspace().unwrap()).unwrap(),
            expected
        );
    }
}
