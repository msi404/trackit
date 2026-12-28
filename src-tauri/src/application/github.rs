//! A GitHub selection adds context to the workspace. It never changes Jira scope.
use crate::error::{AppError, Result};
use serde::{Deserialize, Serialize};
use std::collections::HashSet;

#[derive(Clone, Deserialize, Serialize)]
pub struct Repository {
    pub id: String,
    pub name: String,
}

#[derive(Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Catalog {
    pub account_id: String,
    pub login: String,
    pub repositories: Vec<Repository>,
}

impl Catalog {
    // Resolve IDs against the authenticated list. Never accept repository names
    // or account identity supplied by the webview.
    pub fn selection(&self, ids: &[String]) -> Result<Self> {
        let wanted: HashSet<_> = ids.iter().collect();
        let repositories: Vec<_> = self
            .repositories
            .iter()
            .filter(|repo| wanted.contains(&repo.id))
            .cloned()
            .collect();
        if ids.is_empty() || repositories.len() != ids.len() {
            return Err(AppError::GitHubSelection);
        }
        Ok(Self {
            account_id: self.account_id.clone(),
            login: self.login.clone(),
            repositories,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_distinct_visible_repository_ids_can_be_saved() {
        let catalog = Catalog {
            account_id: "1".into(),
            login: "developer".into(),
            repositories: vec![Repository {
                id: "21".into(),
                name: "org/web".into(),
            }],
        };
        for ids in [vec![], vec!["22".into()], vec!["21".into(), "21".into()]] {
            assert!(matches!(
                catalog.selection(&ids),
                Err(AppError::GitHubSelection)
            ));
        }
        let saved = catalog.selection(&["21".into()]).unwrap();
        assert_eq!(saved.repositories[0].name, "org/web");
        assert_eq!(saved.account_id, "1");
    }
}
