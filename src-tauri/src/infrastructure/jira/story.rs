use super::{Jira, convert, valid_key};
use crate::{
    application::{
        story::{self, Source, Story},
        workspace::{Cache, Scope},
    },
    error::{AppError, Result},
};
use serde_json::Value;

fn append_criteria(text: &mut String, fields: &Value, ids: &[String]) -> bool {
    let mut complete = true;
    for id in ids {
        if !fields[id].is_null() {
            if let Some(value) = convert::plain_text(&fields[id]) {
                if !value.is_empty() {
                    text.push_str(&format!("\nAcceptance criteria\n{value}"));
                }
            } else {
                complete = false;
            }
        }
    }
    complete
}

impl Jira {
    // Only follow the parent recorded on a ticket from this account and selected scope.
    pub async fn story(&self, cache: &Cache, scope: &Scope, key: &str) -> Result<Story> {
        if self.auth.site != cache.site || self.account_id != cache.account_id {
            return Err(AppError::Scope);
        }
        let item = story::selected(cache, scope, key)?;
        let parent = story::parent_key(item)
            .filter(|k| valid_key(k))
            .ok_or(AppError::Scope)?;
        let fields = self.field_catalog().await;
        let mut partial = fields.is_err();
        let acceptance = fields.map(|c| c.acceptance.as_slice()).unwrap_or_default();
        let mut fields = "summary,description,subtasks".to_string();
        for id in acceptance {
            fields.push(',');
            fields.push_str(id);
        }
        let issue = self
            .get(&format!("issue/{parent}"), &[("fields", fields)])
            .await?;
        if issue["key"] != parent {
            return Err(AppError::InvalidResponse);
        }
        let fields = &issue["fields"];
        let mut text = format!("{parent} · {}", convert::required(&fields["summary"])?);
        let description = convert::plain_text(&fields["description"]);
        if let Some(value) = description.filter(|v| !v.is_empty()) {
            text.push_str(&format!("\n{value}"));
        } else {
            partial = true
        }
        partial |= !append_criteria(&mut text, fields, acceptance);
        let mut task_criteria = String::new();
        if parent != key && !acceptance.is_empty() && valid_key(key) {
            match self
                .get(&format!("issue/{key}"), &[("fields", acceptance.join(","))])
                .await
            {
                Ok(task) if task["key"] == key => {
                    partial |= !append_criteria(&mut task_criteria, &task["fields"], acceptance);
                }
                _ => partial = true,
            }
        }
        let siblings = fields["subtasks"].as_array().and_then(|items| {
            items
                .iter()
                .filter(|sub| sub["key"] != key)
                .map(|sub| {
                    Some(Source {
                        label: format!(
                            "Sibling · {}",
                            sub["key"].as_str().filter(|s| valid_key(s))?
                        ),
                        text: sub["fields"]["summary"].as_str()?.to_string(),
                    })
                })
                .collect::<Option<Vec<_>>>()
        });
        let comments = self
            .pages(&format!("issue/{parent}/comment"), "comments")
            .await
            .ok()
            .and_then(|records: Vec<Value>| convert::notes(records).ok());
        Ok(Story {
            text,
            task_criteria,
            comments,
            siblings,
            partial,
        })
    }
}
