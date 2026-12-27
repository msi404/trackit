//! Read the additional fields needed for the selected sprint. A failed
//! optional read leaves the affected input unknown, without losing the sync.
use super::{Jira, convert, number};
use crate::{
    application::kpi::{
        Observed,
        automatic::{Automatic, Team, Window, finding_marker},
    },
    application::workspace::{SprintDetails, SprintRef},
    error::{AppError, Result},
};
use chrono::{DateTime, Duration, Utc};
use futures_util::{StreamExt, TryStreamExt, stream};
use serde_json::Value;

fn finding(fields: &Value) -> bool {
    fields["issuetype"]["name"]
        .as_str()
        .is_some_and(finding_marker)
        || fields["labels"]
            .as_array()
            .is_some_and(|labels| labels.iter().filter_map(Value::as_str).any(finding_marker))
}

fn record(o: &mut Observed, auto: &mut Automatic, item: &Value, untagged: bool) -> Result<()> {
    let f = &item["fields"];
    let key = convert::required(&item["key"])?;
    let subtask = f["issuetype"]["subtask"].as_bool();
    let kind = convert::required(&f["issuetype"]["name"]).ok();
    if !untagged {
        o.record(key, subtask, kind, convert::required(&f["status"]["name"])?);
    }
    if subtask == Some(true) {
        return Ok(());
    }
    if finding(f) {
        auto.findings.insert(key.to_string());
        o.bugs.remove(key);
    } else if kind.is_some_and(|name| name.eq_ignore_ascii_case("Bug")) {
        if !f["labels"].is_array() {
            auto.defects_complete = false;
        }
        o.bugs.insert(key.to_string());
    } else if kind.is_none() {
        auto.defects_complete = false;
    }
    if untagged && (o.bugs.contains(key) || auto.findings.contains(key)) {
        auto.untagged.insert(key.to_string());
    }
    Ok(())
}

impl Jira {
    async fn team_counts(
        &self,
        sprint: u64,
        missing_dates: Option<&str>,
    ) -> Result<(Team, Option<SprintDetails>)> {
        let mut team = Team::default();
        let mut fields = String::from("issuetype,status");
        if let Some(field) = missing_dates {
            fields.push(',');
            fields.push_str(field);
        }
        let rows = self.search(&format!("sprint = {sprint}"), &fields).await?;
        let dates = missing_dates.and_then(|f| convert::selected_sprint(&rows, f, sprint));
        for item in rows {
            let fields = &item["fields"];
            if fields["issuetype"]["subtask"]
                .as_bool()
                .ok_or(AppError::InvalidResponse)?
            {
                team.add(convert::required(&fields["status"]["name"])?);
            }
        }
        Ok((team, dates))
    }

    async fn untagged(
        &self,
        project: u64,
        period: Window,
        o: &mut Observed,
        auto: &mut Automatic,
    ) -> Result<()> {
        // JQL uses local calendar dates. Widen both ends and enforce the
        // exact sprint instants locally, including the time of day.
        let first = (period.start - Duration::days(2)).format("%Y-%m-%d");
        let last = (period.through + Duration::days(2)).format("%Y-%m-%d");
        let jql = format!(
            r#"project = {project} AND assignee = currentUser() AND sprint IS EMPTY AND created >= "{first}" AND created < "{last}""#
        );
        for item in self
            .my_issues(&jql, "created,assignee,issuetype,labels")
            .await?
        {
            if period.contains(convert::date(&item["fields"]["created"])?) {
                record(o, auto, &item, true)?;
            }
        }
        Ok(())
    }

    fn my_log_times(&self, logs: &[Value], times: &mut Vec<DateTime<Utc>>) -> Result<()> {
        for log in logs {
            if convert::required(&log["author"]["accountId"])? == self.account_id
                && log["timeSpentSeconds"]
                    .as_u64()
                    .ok_or(AppError::InvalidResponse)?
                    > 0
            {
                times.push(convert::date(&log["started"])?);
            }
        }
        Ok(())
    }

    async fn worklog_times(&self, items: &[Value]) -> Result<Vec<DateTime<Utc>>> {
        let mut times = vec![];
        let mut incomplete = vec![];
        for item in items {
            let embedded = &item["fields"]["worklog"];
            match embedded["worklogs"].as_array() {
                Some(logs)
                    if embedded["total"].as_u64() == Some(logs.len() as u64)
                        && embedded["startAt"].as_u64().unwrap_or(0) == 0 =>
                {
                    self.my_log_times(logs, &mut times)?
                }
                _ => incomplete.push(number(convert::required(&item["id"])?)?),
            }
        }
        let mut calls = stream::iter(incomplete)
            .map(|id| async move { self.pages(&format!("issue/{id}/worklog"), "worklogs").await })
            .buffered(3);
        while let Some(logs) = calls.try_next().await? {
            self.my_log_times(&logs, &mut times)?;
        }
        Ok(times)
    }

    pub(super) async fn sprint_metrics(
        &self,
        project: u64,
        sprint: &mut SprintRef,
        field: Option<&str>,
        items: &[Value],
        at: DateTime<Utc>,
    ) -> Result<Observed> {
        let mut o = Observed::default();
        let mut auto = Automatic {
            defects_complete: true,
            ..Default::default()
        };
        for item in items {
            record(&mut o, &mut auto, item, false)?;
        }
        sprint.details = field.and_then(|f| convert::selected_sprint(items, f, sprint.id));
        let needs_dates = sprint.details.and_then(|s| s.window(at)).is_none();
        match self
            .team_counts(sprint.id, field.filter(|_| needs_dates))
            .await
        {
            Ok((team, dates)) => {
                sprint.details = dates.or(sprint.details);
                if team.total > 0
                    && team.total >= o.subtasks.len() as u32
                    && team.done >= o.done.len() as u32
                {
                    auto.team = Some(team)
                } else {
                    auto.gaps.push("Team totals are empty or inconsistent with your sub-tasks. Refresh to check again.".into());
                }
            }
            Err(AppError::Unauthorized) => return Err(AppError::Unauthorized),
            _ => auto.gaps.push(
                "Team completion is unavailable. Check sprint visibility and sub-task types."
                    .into(),
            ),
        }
        if let Some(period) = sprint.details.and_then(|s| s.window(at)) {
            auto.start = Some(period.start);
            auto.through = Some(period.through);
            if let Err(error) = self.untagged(project, period, &mut o, &mut auto).await {
                if error == AppError::Unauthorized {
                    return Err(error);
                }
                auto.defects_complete = false;
            }
            if let Some(zone) = self.timezone {
                auto.timezone = Some(zone.name().into());
                let times = match self.worklog_times(items).await {
                    Ok(times) => Some(times),
                    Err(AppError::Unauthorized) => return Err(AppError::Unauthorized),
                    Err(_) => {
                        auto.gaps.push("Some Jira worklogs could not be read. The logged-day count is unavailable.".into());
                        None
                    }
                };
                let calendar = period.calendar(zone, times);
                if calendar.days.is_empty() {
                    auto.gaps
                        .push("No working days have elapsed in this sprint.".into());
                }
                auto.calendar = Some(calendar);
            } else {
                auto.gaps.push(
                    "Jira profile time zone is unavailable. Worklog days need review.".into(),
                );
            }
        } else {
            auto.defects_complete = false;
            auto.gaps.push("Sprint dates are unavailable. Quality, untagged bugs and worklogs need a dated sprint.".into());
        }
        if auto.start.is_some() && !auto.defects_complete {
            auto.gaps.push("Untagged issues or bug labels could not be verified. Review the bug and finding counts.".into());
        }
        o.automatic = Some(auto);
        Ok(o)
    }
}
