//! Read the additional fields needed for the selected sprint. A failed
//! optional read leaves the affected input unknown, without losing the sync.
use super::{Jira, convert};
use crate::application::worklog::Worklogs;
use crate::{
    application::kpi::{
        Observed,
        automatic::{Automatic, Team, Window, finding_marker},
        workload::{Load, Workload},
    },
    application::workspace::{SprintDetails, SprintRef},
    error::{AppError, Result},
};
use jiff::{SignedDuration as Duration, Timestamp};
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
        project: u64,
        sprint: u64,
        missing_dates: Option<&str>,
    ) -> Result<(Team, Option<SprintDetails>, Option<Workload>)> {
        let mut team = Team::default();
        let mut fields =
            String::from("issuetype,status,assignee,project,timeoriginalestimate,timetracking");
        let mut workload = Workload::default();
        let mut peers = std::collections::BTreeMap::<String, Load>::new();
        let mut complete = true;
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
                let status = convert::required(&fields["status"]["name"])?;
                team.add(status);
                let Some(id) = fields["project"]["id"]
                    .as_str()
                    .and_then(|s| s.parse::<u64>().ok())
                else {
                    complete = false;
                    continue;
                };
                if id != project {
                    continue;
                }
                let group = match fields.get("assignee") {
                    Some(Value::Null) => &mut workload.unassigned,
                    Some(person) => match convert::required(&person["accountId"]) {
                        Ok(id) if id == self.account_id => &mut workload.mine,
                        Ok(id) => peers.entry(id.to_owned()).or_default(),
                        Err(_) => &mut workload.unknown,
                    },
                    None => &mut workload.unknown,
                };
                group.add(status, convert::original_estimate(fields));
            }
        }
        workload.peers = peers.into_values().collect();
        workload
            .peers
            .sort_by_key(|group| std::cmp::Reverse(group.total));
        Ok((team, dates, complete.then_some(workload)))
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
        let first = (period.start - Duration::from_hours(2 * 24)).strftime("%Y-%m-%d");
        let last = (period.through + Duration::from_hours(2 * 24)).strftime("%Y-%m-%d");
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

    pub(super) async fn sprint_metrics(
        &self,
        project: u64,
        sprint: &mut SprintRef,
        field: Option<&str>,
        items: &[Value],
        worklogs: &Worklogs,
        at: Timestamp,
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
            .team_counts(project, sprint.id, field.filter(|_| needs_dates))
            .await
        {
            Ok((team, dates, workload)) => {
                auto.workload = workload;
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
            if let Some(zone) = &self.timezone {
                auto.timezone = zone.iana_name().map(str::to_owned);
                let times = worklogs.calendar_times();
                if times.is_none() {
                    auto.gaps.push("Some Jira worklogs could not be read. The logged-day count is unavailable.".into());
                }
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
