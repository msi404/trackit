use super::{Jira, SprintRef, convert, number};
use crate::{
    application::reports::{Story, Velocity},
    error::{AppError, Result},
};
use futures_util::{StreamExt, TryStreamExt, stream};
use jiff::Timestamp;

impl Jira {
    pub(super) async fn story_velocity(
        &self,
        project: u64,
        sprint: &SprintRef,
    ) -> Result<Option<Velocity>> {
        let Some(custom) = self.custom_fields.get().filter(|c| !c.estimates.is_empty()) else {
            return Ok(None);
        };
        let Some(details) = sprint.details else {
            return Ok(None);
        };
        let fields = format!(
            "issuetype,project,created,status,{}",
            custom.estimates.join(",")
        );
        let jql = format!(
            "project = {project} AND sprint = {} AND issuetype = Story",
            sprint.id
        );
        let rows = self.search(&jql, &fields).await?;
        let now = Timestamp::now();
        let Some(window) = details.window(now) else {
            return Ok(None);
        };
        let mut totals = Velocity::new();
        let mut stories = stream::iter(rows)
            .map(|row| async move {
                let f = &row["fields"];
                if number(convert::required(&f["project"]["id"])?)? != project
                    || !convert::required(&f["issuetype"]["name"])?
                        .trim()
                        .eq_ignore_ascii_case("Story")
                {
                    return Ok(None);
                }
                let created = convert::date(&f["created"])?;
                if created > window.through {
                    return Ok(None);
                }
                let points = custom.indicators(f).points;
                if points.is_none() {
                    return Ok(Some((None, None)));
                }
                let story = Story {
                    created,
                    current: convert::required(&f["status"]["name"])?,
                    done: f["status"]["statusCategory"]["key"] == "done",
                };
                let completed = if let Some(done) = story.known_result(window, now) {
                    Some(done)
                } else {
                    let id = number(convert::required(&row["id"])?)?;
                    match self
                        .pages(&format!("issue/{id}/changelog"), "values")
                        .await
                        .and_then(convert::changes)
                    {
                        Ok(history) => story.completed_in(window, now, &history),
                        Err(AppError::Unauthorized) => return Err(AppError::Unauthorized),
                        Err(_) => None,
                    }
                };
                Ok(Some((points, completed)))
            })
            .buffered(3);
        while let Some(row) = stories.try_next().await? {
            if let Some((points, done)) = row {
                totals.record(points, done);
            }
        }
        Ok(Some(totals))
    }
}
