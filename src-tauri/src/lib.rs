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

pub fn run() {
    tracing_subscriber::fmt().init();
    tauri::Builder::default()
        .manage(commands::Connection::default())
        .invoke_handler(tauri::generate_handler![
            sample_workspace,
            commands::load_workspace,
            commands::connect_jira,
            commands::jira_projects,
            commands::jira_sprints,
            commands::sync_jira,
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
            at: end - chrono::Duration::hours(1),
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
        let snapshot = include_str!("../../src/fixtures/workspace.json");
        let expected: serde_json::Value = serde_json::from_str(snapshot).unwrap();
        assert_eq!(
            serde_json::to_value(sample_workspace().unwrap()).unwrap(),
            expected
        );
    }
}
