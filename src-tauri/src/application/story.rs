//! Read-only drafting and evidence. Never feeds Pending classifications or scores.
pub mod planning;
pub mod reviewer;
use super::{
    discussion::related_questions,
    workspace::{Cache, Note, Scope, WorkItem},
};
use crate::error::{AppError, Result};
use serde::{Deserialize, Serialize};
use std::collections::HashSet;

#[derive(Clone, Serialize, Deserialize)]
pub struct Source {
    pub label: String,
    pub text: String,
}

#[derive(Default, Serialize)]
pub struct Context {
    pub story: String,
    pub task: String,
    pub sources: Vec<Source>,
    pub warnings: Vec<String>,
}

pub struct Story {
    pub text: String,
    pub task_criteria: String,
    pub comments: Option<Vec<Note>>,
    pub siblings: Option<Vec<Source>>,
    pub partial: bool,
}

pub fn selected<'a>(cache: &'a Cache, scope: &Scope, key: &str) -> Result<&'a WorkItem> {
    cache
        .snapshots
        .iter()
        .find(|s| s.scope.same_as(scope))
        .and_then(|s| s.issues.iter().find(|item| item.key == key))
        .ok_or(AppError::Scope)
}

pub fn parent_key(item: &WorkItem) -> Option<&str> {
    if item.kind.inherits_sprint() || item.kind.subtask == Some(true) {
        item.details
            .as_ref()?
            .parent
            .as_ref()
            .map(|p| p.key.as_str())
    } else {
        Some(&item.key)
    }
}

fn describe(item: &WorkItem) -> String {
    let description = item
        .details
        .as_ref()
        .and_then(|d| d.description.as_deref())
        .unwrap_or_default();
    format!("{} · {}\n{}", item.key, item.title, description)
        .trim()
        .into()
}

fn comment(key: &str, note: &Note) -> Source {
    Source {
        label: format!("{key} · comment {} · {}", note.id, note.at),
        text: note.text.clone(),
    }
}

impl Context {
    fn comments(&mut self, key: &str, notes: Option<&[Note]>) {
        if let Some(notes) = notes {
            let mut ordered = notes.iter().collect::<Vec<_>>();
            ordered.sort_by_key(|n| n.at);
            self.sources
                .extend(ordered.into_iter().map(|n| comment(key, n)));
        } else {
            self.warnings
                .push(format!("Comments for {key} are unavailable."));
        }
    }

    pub fn build(cache: &Cache, scope: &Scope, key: &str, live: Option<Story>) -> Result<Self> {
        let item = selected(cache, scope, key)?;
        let parent = parent_key(item);
        let mut result = Self::default();
        if parent != Some(key) {
            result.task = describe(item);
            result.comments(key, item.comments.as_deref());
        }
        let mut seen = HashSet::from([key]);
        let saved = || {
            cache
                .snapshots
                .iter()
                .filter(|s| s.scope.project.id == scope.project.id)
                .flat_map(|s| &s.issues)
        };
        if let Some(parent) = parent {
            seen.insert(parent);
            if let Some(story) = live {
                result.story = story.text;
                result.task.push_str(&story.task_criteria);
                result.comments(parent, story.comments.as_deref());
                if story.partial {
                    result.warnings.push("Some Jira fields could not be read. Check the story and add any missing acceptance criteria.".into());
                }
                if let Some(siblings) = story.siblings {
                    result.sources.extend(siblings);
                } else {
                    result
                        .warnings
                        .push("Jira did not return a complete sibling list.".into());
                }
            } else {
                result.warnings.push("Using saved context only. Check for missing criteria, related subtasks and later replies.".into());
                if let Some(story) = saved()
                    .filter(|t| t.key == parent)
                    .max_by_key(|t| t.updated)
                {
                    result.story = describe(story);
                    result.comments(parent, story.comments.as_deref());
                } else {
                    result.story = item
                        .details
                        .as_ref()
                        .and_then(|d| d.parent.as_ref()?.title.clone())
                        .unwrap_or_default();
                    result.warnings.push(format!(
                        "Paste the full story and acceptance criteria for {parent}."
                    ));
                }
                for other in saved().filter(|t| parent_key(t) == Some(parent)) {
                    if seen.insert(&other.key) {
                        result.sources.push(Source {
                            label: format!("Sibling · {}", other.key),
                            text: describe(other),
                        });
                    }
                }
            }
        } else {
            result
                .warnings
                .push("Parent unavailable. Paste the story and acceptance criteria.".into());
        }
        // Keep the most recent exchanges in the prompt when the thread is long.
        let mut budget = 5200usize;
        let mut slots = 60usize;
        let original = result.sources.len();
        result.sources.reverse();
        result.sources.retain(|s| {
            let size = s.text.chars().count() + s.label.chars().count();
            if slots == 0 || s.text.trim().is_empty() || size > budget {
                return false;
            }
            budget -= size;
            slots -= 1;
            true
        });
        result.sources.reverse();
        if original != result.sources.len() {
            result.warnings.push("Some comments or sibling details were omitted for length. Add any important corrections to the input.".into());
        }
        let mut candidates = Vec::new();
        let mut ids = HashSet::new();
        for other in saved().filter(|t| !seen.contains(t.key.as_str())) {
            for note in other.comments.iter().flatten() {
                if candidates.len() >= 160 {
                    break;
                }
                if note.text.contains(['?', '؟'])
                    && note.text.chars().count() <= 400
                    && ids.insert(&note.id)
                {
                    candidates.push((format!("{} {}", other.title, note.text), other, note));
                }
            }
        }
        if !candidates.is_empty() {
            let examples = candidates
                .iter()
                .map(|(text, _, _)| text.clone())
                .collect::<Vec<_>>();
            for index in related_questions(&item.title, &examples) {
                let (_, other, note) = &candidates[index];
                let mut example = comment(&other.key, note);
                example.label = format!("Historical question · {}", example.label);
                result.sources.push(example);
            }
        }
        Ok(result)
    }
}

#[derive(Deserialize)]
pub struct Input {
    pub story: String,
    pub task: String,
    pub sources: Vec<Source>,
}

impl Input {
    pub fn evidence(self) -> Result<Vec<Source>> {
        let mut sources = vec![
            Source {
                label: "Story and acceptance criteria".into(),
                text: self.story.trim().into(),
            },
            Source {
                label: "Subtask draft".into(),
                text: self.task.trim().into(),
            },
        ];
        sources.extend(self.sources);
        if sources.len() > 100
            || sources
                .iter()
                .any(|s| s.text.trim().is_empty() || s.label.len() > 256)
            || sources
                .iter()
                .map(|s| s.text.chars().count() + s.label.chars().count())
                .sum::<usize>()
                > 20000
        {
            return Err(AppError::ReviewInput);
        }
        Ok(sources)
    }
}

#[derive(Serialize, Deserialize, PartialEq)]
pub enum Kind {
    Aligned,
    Conflict,
    Clarify,
    Gap,
}

#[derive(Serialize, Deserialize)]
pub struct Finding {
    pub kind: Kind,
    pub detail: String,
    pub sources: Vec<usize>,
}

#[derive(Serialize, Deserialize)]
pub struct Review {
    pub findings: Vec<Finding>,
    pub questions: Vec<String>,
    pub tests: Vec<String>,
    pub title: String,
    pub description: String,
    pub criteria: Vec<String>,
}

impl Review {
    pub fn validate(self, count: usize) -> Result<Self> {
        let valid = |s: &String| !s.trim().is_empty() && s.chars().count() <= 2400;
        let lists = [&self.questions, &self.tests, &self.criteria];
        if !valid(&self.title)
            || !valid(&self.description)
            || lists
                .iter()
                .any(|list| list.is_empty() || list.len() > 10 || !list.iter().all(valid))
            || self.findings.is_empty()
            || self.findings.len() > 12
            || self.findings.iter().any(|f| {
                !valid(&f.detail)
                    || f.sources.is_empty()
                    || f.sources.len() > 8
                    || f.sources.iter().any(|&id| id == 0 || id > count)
                    || !f.sources.iter().any(|&id| id <= 2)
                    || (matches!(f.kind, Kind::Aligned | Kind::Conflict)
                        && !(f.sources.contains(&1) && f.sources.contains(&2)))
            })
        {
            return Err(AppError::ReviewInvalid);
        }
        Ok(self)
    }
}
