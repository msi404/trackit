use super::{Jira, number};
use crate::application::story::planning::StoryImage;
use futures_util::{StreamExt, stream};
use serde_json::Value;
use std::{collections::HashMap, time::Duration};
use uuid::Uuid;

// ADF uses file UUIDs while the Jira attachment API uses numeric IDs.
// Never follow the media redirect or retain its signed URL.
impl Jira {
    async fn file_id(&self, id: &str) -> Option<Uuid> {
        let id = number(id).ok()?;
        let response = self
            .http
            .get(format!("{}/attachment/content/{id}", self.base))
            .query(&[("redirect", "true")])
            .basic_auth(&self.auth.email, Some(&self.auth.token))
            .send()
            .await
            .ok()?;
        if !response.status().is_redirection() {
            return None;
        }
        let location = response
            .headers()
            .get(reqwest::header::LOCATION)?
            .to_str()
            .ok()?;
        let url = reqwest::Url::parse(location).ok()?;
        if url.scheme() != "https" || url.host_str() != Some("api.media.atlassian.com") {
            return None;
        }
        let mut path = url.path_segments()?;
        if path.next()? != "file" {
            return None;
        }
        Uuid::parse_str(path.next()?).ok()
    }
}

#[derive(Default)]
pub(super) struct Images {
    pub files: Vec<StoryImage>,
    media: HashMap<Uuid, usize>,
}

impl Images {
    pub async fn load(client: &Jira, fields: &Value, criteria: &[String]) -> Self {
        let mut images = Self::default();
        for item in fields["attachment"].as_array().into_iter().flatten() {
            if !item["mimeType"]
                .as_str()
                .is_some_and(|mime| mime.starts_with("image/"))
            {
                continue;
            }
            let id = match &item["id"] {
                Value::String(s) => s.clone(),
                Value::Number(n) => n.to_string(),
                _ => continue,
            };
            let Some(name) = item["filename"].as_str() else {
                continue;
            };
            if number(&id).is_err() {
                continue;
            }
            if let Some(uuid) = item["mediaId"]
                .as_str()
                .and_then(|s| Uuid::parse_str(s).ok())
            {
                images.media.insert(uuid, images.files.len());
            }
            images.files.push(StoryImage {
                id,
                name: name.into(),
                inline: false,
            });
        }
        if !images.files.is_empty()
            && (images.needs_lookup(&fields["description"])
                || criteria.iter().any(|id| images.needs_lookup(&fields[id])))
        {
            // Bound optional metadata reads. Unresolved pictures stay in the gallery.
            let requests: Vec<_> = images
                .files
                .iter()
                .enumerate()
                .take(24)
                .map(|(i, file)| async move { (i, client.file_id(&file.id).await) })
                .collect();
            let mut lookups = stream::iter(requests).buffer_unordered(3);
            let _ = tokio::time::timeout(Duration::from_secs(4), async {
                while let Some((i, id)) = lookups.next().await {
                    if let Some(uuid) = id {
                        images.media.insert(uuid, i);
                    }
                }
            })
            .await;
        }
        images
    }

    fn needs_lookup(&self, node: &Value) -> bool {
        if matches!(node["type"].as_str(), Some("media" | "mediaInline")) {
            let attrs = &node["attrs"];
            return attrs["type"] == "file"
                && attrs["id"]
                    .as_str()
                    .is_some_and(|s| Uuid::parse_str(s).is_ok())
                && self.find(attrs).is_none();
        }
        node["content"]
            .as_array()
            .is_some_and(|children| children.iter().any(|c| self.needs_lookup(c)))
    }

    fn find(&self, attrs: &Value) -> Option<usize> {
        if attrs["type"] != "file" {
            return None;
        }
        if let Some(id) = attrs["id"].as_str() {
            if let Ok(uuid) = Uuid::parse_str(id)
                && let Some(index) = self.media.get(&uuid)
            {
                return Some(*index);
            }
            if let Some(index) = self.files.iter().position(|f| f.id == id) {
                return Some(index);
            }
        }
        let alt = attrs["alt"].as_str()?.trim();
        let mut matches = self
            .files
            .iter()
            .enumerate()
            .filter(|(_, f)| !alt.is_empty() && f.name == alt);
        let (index, _) = matches.next()?;
        matches.next().is_none().then_some(index)
    }

    pub fn resolve(&mut self, attrs: &Value) -> Option<String> {
        let index = self.find(attrs)?;
        self.files[index].inline = true;
        Some(self.files[index].id.clone())
    }
}

#[test]
fn unique_filenames_resolve_but_duplicates_and_external_images_never_guess() {
    use serde_json::json;
    let mut images = Images::default();
    for (id, name) in [
        ("11", "واجهة.png"),
        ("12", "draft.png"),
        ("13", "draft.png"),
    ] {
        images.files.push(StoryImage {
            id: id.into(),
            name: name.into(),
            inline: false,
        });
    }
    assert_eq!(
        images
            .resolve(&json!({"type":"file","alt":"واجهة.png"}))
            .as_deref(),
        Some("11")
    );
    assert!(
        images
            .resolve(&json!({"type":"file","alt":"draft.png"}))
            .is_none()
    );
    assert!(
        images
            .resolve(&json!({"type":"external","alt":"واجهة.png","url":"https://example.invalid"}))
            .is_none()
    );
    assert!(images.files[0].inline);
    assert!(!images.files[1].inline);
}
