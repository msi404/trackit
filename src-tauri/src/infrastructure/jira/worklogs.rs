use super::{
    Jira,
    convert::{date, required},
    number,
};
use crate::{
    application::worklog::{Entry, Worklogs},
    error::{AppError, Result},
};
use futures_util::{StreamExt, stream};
use serde_json::Value;
use std::collections::HashSet;

impl Jira {
    // The caller has already restricted the issue list to the current assignee.
    // Keep only that user's positive entries. Never cache worklog descriptions.
    fn ticket_logs(&self, logs: &[Value], key: &str) -> Result<Vec<Entry>> {
        let mut seen = HashSet::new();
        let mut entries = Vec::new();
        for log in logs {
            if required(&log["author"]["accountId"])? != self.account_id {
                continue;
            }
            let seconds = log["timeSpentSeconds"]
                .as_u64()
                .and_then(|v| u32::try_from(v).ok())
                .ok_or(AppError::InvalidResponse)?;
            if seconds == 0 {
                continue;
            }
            let id = required(&log["id"])?;
            if seen.insert(id) {
                entries.push(Entry {
                    id: id.into(),
                    key: key.into(),
                    started: date(&log["started"])?,
                    logged_at: date(&log["created"]).ok(),
                    updated: date(&log["updated"]).ok(),
                    seconds,
                });
            }
        }
        Ok(entries)
    }

    pub(super) async fn worklogs(&self, items: &[Value]) -> Result<Worklogs> {
        let mut logs = Worklogs {
            timezone: self.timezone.map(|z| z.name().to_owned()),
            ..Default::default()
        };
        let mut requests = vec![];
        for item in items {
            let key = required(&item["key"])?;
            let fields = &item["fields"];
            if let Some(seconds) = fields["timeoriginalestimate"]
                .as_u64()
                .or_else(|| fields["timetracking"]["originalEstimateSeconds"].as_u64())
            {
                logs.original_estimates_seconds
                    .insert(key.to_owned(), seconds);
            }
            // Jira's ticket total includes other authors and work outside the selected window.
            // Never reconstruct it by summing the visible, potentially restricted entries.
            if let Some(seconds) = fields["timetracking"]["timeSpentSeconds"]
                .as_u64()
                .or_else(|| fields["timespent"].as_u64())
            {
                logs.jira_seconds.insert(key.to_owned(), seconds);
            }
            let embedded = &fields["worklog"];
            match embedded["worklogs"].as_array() {
                Some(rows)
                    if embedded["total"].as_u64() == Some(rows.len() as u64)
                        && embedded["startAt"].as_u64().unwrap_or(0) == 0 =>
                {
                    match self.ticket_logs(rows, key) {
                        Ok(entries) => logs.entries.extend(entries),
                        Err(_) => logs.unavailable.push(key.to_owned()),
                    }
                }
                _ => requests.push((key.to_owned(), number(required(&item["id"])?)?)),
            }
        }
        let mut reads = stream::iter(requests)
            .map(|(key, id)| async move {
                let result = self
                    .pages(&format!("issue/{id}/worklog"), "worklogs")
                    .await
                    .and_then(|rows| self.ticket_logs(&rows, &key));
                (key, result)
            })
            .buffered(3);
        while let Some((key, result)) = reads.next().await {
            match result {
                Ok(entries) => logs.entries.extend(entries),
                Err(AppError::Unauthorized) => return Err(AppError::Unauthorized),
                Err(_) => logs.unavailable.push(key),
            }
        }
        Ok(logs)
    }
}
