//! Optional, anonymous reads of the public thumbnails Jira supplied.
use super::WorkItem;
use base64::{Engine, engine::general_purpose::STANDARD};
use futures_util::{StreamExt, stream};
use reqwest::{Client, Url};
use serde_json::Value;
use std::{
    collections::{BTreeMap, BTreeSet},
    time::Duration,
};

const MAX_BYTES: usize = 128 * 1024;

fn public_url(raw: &str) -> Option<Url> {
    if raw.len() > 2048 {
        return None;
    }
    let mut url = Url::parse(raw).ok()?;
    if url.scheme() != "https"
        || url.port().is_some()
        || !url.username().is_empty()
        || url.password().is_some()
        || url.path() == "/"
    {
        return None;
    }
    // Never persist query tokens or forward arbitrary Gravatar fallback URLs.
    url.set_query(None);
    url.set_fragment(None);
    match url.host_str()? {
        host if host.starts_with("avatar-management--avatars.")
            && host.ends_with(".prod.public.atl-paas.net") => {}
        "secure.gravatar.com" | "www.gravatar.com" | "gravatar.com" => {
            let hash = url.path().strip_prefix("/avatar/")?;
            if !matches!(hash.len(), 32 | 64) || !hash.bytes().all(|b| b.is_ascii_hexdigit()) {
                return None;
            }
            url.set_query(Some("s=48&d=404"));
        }
        _ => return None,
    }
    Some(url)
}

pub(super) fn photo(user: &Value) -> Option<String> {
    ["48x48", "32x32", "24x24", "16x16"]
        .iter()
        .find_map(|size| public_url(user["avatarUrls"][*size].as_str()?))
        .map(Into::into)
}

async fn download(http: &Client, url: Url) -> Option<String> {
    // Jira's client disables redirects. No API authorization on image requests.
    let mut response = http
        .get(url)
        .timeout(Duration::from_secs(3))
        .send()
        .await
        .ok()?;
    if response.status() != reqwest::StatusCode::OK
        || response
            .content_length()
            .is_some_and(|size| size > MAX_BYTES as u64)
    {
        return None;
    }
    let mut bytes = Vec::new();
    while let Some(chunk) = response.chunk().await.ok()? {
        if bytes.len() + chunk.len() > MAX_BYTES {
            return None;
        }
        bytes.extend_from_slice(&chunk);
    }
    let kind = match bytes.as_slice() {
        [0xff, 0xd8, 0xff, ..] => "jpeg",
        b if b.starts_with(b"\x89PNG\r\n\x1a\n") => "png",
        b if b.starts_with(b"RIFF") && b.get(8..12) == Some(b"WEBP") => "webp",
        b if b.starts_with(b"GIF89a") || b.starts_with(b"GIF87a") => "gif",
        _ => return None,
    };
    Some(format!(
        "data:image/{kind};base64,{}",
        STANDARD.encode(bytes)
    ))
}

pub(super) async fn load(
    http: &Client,
    issues: &[WorkItem],
    mut cached: BTreeMap<String, String>,
) -> BTreeMap<String, String> {
    let urls: BTreeSet<_> = issues
        .iter()
        .flat_map(|item| {
            item.profiles
                .comments
                .values()
                .chain(item.profiles.assignees.values())
                .chain(item.profiles.reporters.values())
                .chain(item.profiles.uploaders.values())
        })
        .collect();
    cached.retain(|key, _| urls.contains(key));
    let missing: Vec<_> = urls
        .into_iter()
        .filter(|url| !cached.contains_key(*url))
        .cloned()
        .collect();
    let mut requests = stream::iter(missing)
        .map(|key| {
            let http = http.clone();
            async move {
                let image = download(&http, public_url(&key)?).await?;
                Some((key, image))
            }
        })
        .buffer_unordered(5);
    // Large scopes and unavailable image hosts must not hold up the Jira report.
    let _ = tokio::time::timeout(Duration::from_secs(5), async {
        while let Some(result) = requests.next().await {
            if let Some((key, image)) = result {
                cached.insert(key, image);
            }
        }
    })
    .await;
    cached
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use wiremock::{Mock, MockServer, ResponseTemplate, matchers::path};

    #[test]
    fn selects_public_profile_images_without_secrets() {
        let cdn =
            "https://avatar-management--avatars.us-west-2.prod.public.atl-paas.net/user/photo/48";
        assert_eq!(photo(&json!({"avatarUrls":{"48x48":format!("{cdn}?token=private"),"32x32":"https://other.invalid/a"}})).as_deref(), Some(cdn));
        assert_eq!(
            photo(&json!({"avatarUrls":{"48x48":"http://localhost/a","24x24":cdn}})).as_deref(),
            Some(cdn)
        );
        for url in [
            "file:///local",
            "https://localhost/photo",
            "https://secure.gravatar.com/untrusted",
            "https://avatar-management--avatars.us-west-2.prod.public.atl-paas.net.example.org/avatar",
        ] {
            assert!(public_url(url).is_none());
        }
    }

    #[tokio::test]
    async fn only_embeds_small_raster_images_without_jira_auth_or_redirects() {
        let server = MockServer::start().await;
        let client = Client::builder()
            .no_proxy()
            .redirect(reqwest::redirect::Policy::none())
            .build()
            .unwrap();
        for (route, response) in [
            (
                "/image",
                ResponseTemplate::new(200)
                    .set_body_bytes(include_bytes!("../../../icons/icon.png").to_vec()),
            ),
            (
                "/html",
                ResponseTemplate::new(200).set_body_string("<html>login</html>"),
            ),
            (
                "/large",
                ResponseTemplate::new(200).set_body_bytes(vec![1; MAX_BYTES + 1]),
            ),
            ("/missing", ResponseTemplate::new(404)),
            (
                "/redirect",
                ResponseTemplate::new(302).insert_header("location", "/image"),
            ),
        ] {
            Mock::given(path(route))
                .respond_with(response)
                .expect(1)
                .mount(&server)
                .await;
            let result = download(
                &client,
                Url::parse(&format!("{}{route}", server.uri())).unwrap(),
            )
            .await;
            if route == "/image" {
                assert!(result.unwrap().starts_with("data:image/png;base64,"));
            } else {
                assert!(result.is_none());
            }
        }
        assert!(
            server
                .received_requests()
                .await
                .unwrap()
                .iter()
                .all(|req| !req.headers.contains_key("authorization"))
        );
    }
}
