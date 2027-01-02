use crate::{
    application::story::reviewer::{LocalModels, Model, Prompt},
    error::{AppError, Result},
};
use futures_util::future::BoxFuture;
use reqwest::{Client, RequestBuilder, StatusCode, redirect::Policy};
use serde_json::{Value, json};
use std::time::Duration;

pub struct Ollama {
    client: Client,
    base: String,
}

impl Ollama {
    pub fn new() -> Result<Self> {
        // Isolated from Jira auth and system proxies. No redirects or user-supplied endpoints.
        let client = Client::builder()
            .no_proxy()
            .redirect(Policy::none())
            .connect_timeout(Duration::from_secs(3))
            .timeout(Duration::from_secs(180))
            .build()
            .map_err(|_| AppError::ModelOffline)?;
        Ok(Self {
            client,
            base: "http://127.0.0.1:11434".into(),
        })
    }

    async fn read(request: RequestBuilder) -> Result<Value> {
        let mut response = request.send().await.map_err(|e| {
            if e.is_connect() {
                AppError::ModelOffline
            } else {
                AppError::ModelFailed
            }
        })?;
        match response.status() {
            StatusCode::NOT_FOUND => return Err(AppError::ModelMissing),
            StatusCode::OK => {}
            _ => return Err(AppError::ModelFailed),
        }
        let mut body = Vec::new();
        while let Some(chunk) = response.chunk().await.map_err(|_| AppError::ModelFailed)? {
            if body.len() + chunk.len() > 2 * 1024 * 1024 {
                return Err(AppError::ModelFailed);
            }
            body.extend_from_slice(&chunk);
        }
        serde_json::from_slice(&body).map_err(|_| AppError::ModelFailed)
    }
}

fn local(metadata: &Value) -> bool {
    metadata["remote_host"].is_null() && metadata["remote_model"].is_null()
}

fn supports(metadata: &Value, capability: &str) -> bool {
    metadata["capabilities"]
        .as_array()
        .is_some_and(|list| list.iter().any(|v| v == capability))
}

impl LocalModels for Ollama {
    fn models(&self) -> BoxFuture<'_, Result<Vec<Model>>> {
        Box::pin(async move {
            let tags = Self::read(
                self.client
                    .get(format!("{}/api/tags", self.base))
                    .timeout(Duration::from_secs(10)),
            )
            .await?;
            Ok(tags["models"]
                .as_array()
                .ok_or(AppError::ModelFailed)?
                .iter()
                .filter_map(|tag| {
                    let name = tag["name"].as_str()?;
                    let bytes = tag["size"].as_u64()?;
                    if bytes == 0
                        || !local(tag)
                        || name.to_ascii_lowercase().ends_with("cloud")
                        || (!tag["capabilities"].is_null() && !supports(tag, "completion"))
                    {
                        return None;
                    }
                    Some(Model {
                        name: name.into(),
                        bytes,
                        vision: supports(tag, "vision"),
                    })
                })
                .collect())
        })
    }
    fn generate<'a>(&'a self, model: &'a str, prompt: Prompt) -> BoxFuture<'a, Result<String>> {
        Box::pin(async move {
            // Recheck the selected tag without sending any ticket content.
            let metadata = Self::read(
                self.client
                    .post(format!("{}/api/show", self.base))
                    .json(&json!({"model":model})),
            )
            .await?;
            if !local(&metadata) || !supports(&metadata, "completion") {
                return Err(AppError::ModelMissing);
            }
            let mut body = json!({
                "model":model,"stream":false,
                "options":{"temperature":0,"presence_penalty":0.1,"num_ctx":16384,"num_predict":2600},
                "format":prompt.schema,
                "messages":[{"role":"system","content":prompt.system},
                    {"role":"user","content":prompt.evidence}]
            });
            if supports(&metadata, "thinking") {
                body["think"] = json!(false)
            }
            let raw = Self::read(
                self.client
                    .post(format!("{}/api/chat", self.base))
                    .json(&body),
            )
            .await?;
            if raw["done"] != true
                || raw["done_reason"] != "stop"
                || raw["model"] != model
                || raw["prompt_eval_count"].as_u64().is_none_or(|n| n > 13700)
            {
                return Err(AppError::ReviewInvalid);
            }
            raw["message"]["content"]
                .as_str()
                .map(str::to_owned)
                .ok_or(AppError::ReviewInvalid)
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::application::story::{Input, reviewer::Reviewer};
    const MODEL: &str = "qwen3.5:9b";
    use wiremock::{
        Mock, MockServer, ResponseTemplate,
        matchers::{method, path},
    };

    fn synthetic() -> Input {
        Input {story:"Users can change the display name on their own profile. The name is required. Email is read-only.".into(),
            task:"Edit the profile form. Allow changing email and display name, including a blank name.".into(),
            sources:vec![]}
    }

    #[tokio::test]
    #[ignore = "requires local Ollama with qwen3.5:9b installed"]
    async fn local_story_review() {
        let report = Reviewer::new(Ollama::new().unwrap())
            .review(MODEL, synthetic())
            .await
            .unwrap();
        println!("{}", serde_json::to_string_pretty(&report).unwrap());
        assert!(
            report
                .findings
                .iter()
                .any(|item| item.kind == crate::application::story::Kind::Conflict)
        );
    }

    #[tokio::test]
    async fn rejects_a_retargeted_alias_before_sending_content() {
        let server = MockServer::start().await;
        let mut provider = Ollama::new().unwrap();
        provider.base = server.uri();
        Mock::given(method("GET")).and(path("/api/tags"))
            .respond_with(ResponseTemplate::new(200).set_body_json(json!({
                "models":[{"name":"alias:latest","size":1024,"capabilities":["completion","vision"]}]
            }))).mount(&server).await;
        Mock::given(method("POST"))
            .and(path("/api/show"))
            .respond_with(ResponseTemplate::new(200).set_body_json(json!({
                "remote_model":"example:latest","capabilities":["completion"]
            })))
            .mount(&server)
            .await;
        let reviewer = Reviewer::new(provider);
        assert!(reviewer.models().await.unwrap()[0].vision);
        assert!(matches!(
            reviewer.review("alias:latest", synthetic()).await,
            Err(AppError::ModelMissing)
        ));
        let requests = server.received_requests().await.unwrap();
        assert!(requests.iter().all(|r| r.url.path() != "/api/chat"
            && !String::from_utf8_lossy(&r.body).contains("display name")));
    }

    #[tokio::test]
    async fn rejects_invented_references_and_missing_evidence() {
        let server = MockServer::start().await;
        let mut provider = Ollama::new().unwrap();
        provider.base = server.uri();
        let reviewer = Reviewer::new(provider);
        Mock::given(method("GET"))
            .and(path("/api/tags"))
            .respond_with(ResponseTemplate::new(200).set_body_json(json!({"models":[
                {"name":MODEL,"size":1234,"capabilities":["completion"]},
                {"name":"alias:latest","size":1,"remote_host":"example.invalid"},
                {"name":"remote:cloud","size":1000},
                {"name":"embed","size":1234,"capabilities":["embedding"]}
            ]})))
            .mount(&server)
            .await;
        Mock::given(method("POST"))
            .and(path("/api/show"))
            .respond_with(
                ResponseTemplate::new(200).set_body_json(json!({"capabilities":["completion"]})),
            )
            .mount(&server)
            .await;
        assert_eq!(reviewer.models().await.unwrap().len(), 1);
        assert!(matches!(
            reviewer.review("alias:latest", synthetic()).await,
            Err(AppError::ModelMissing)
        ));
        let content = json!({"findings":[{"kind":"Conflict","detail":"A","sources":[1,2,99]}],
            "questions":["Q"],"tests":["T"],"title":"Title","description":"D","criteria":["C"]});
        Mock::given(method("POST"))
            .and(path("/api/chat"))
            .respond_with(ResponseTemplate::new(200).set_body_json(json!({
                "model":MODEL,"done":true,"done_reason":"stop","prompt_eval_count":50,
                "message":{"content":content.to_string()}
            })))
            .mount(&server)
            .await;
        assert!(matches!(
            reviewer.review(MODEL, synthetic()).await,
            Err(AppError::ReviewInvalid)
        ));
        let requests = server.received_requests().await.unwrap();
        assert_eq!(
            requests
                .iter()
                .filter(|r| r.url.path() == "/api/chat")
                .count(),
            1
        );
        assert!(
            requests
                .iter()
                .all(|r| !r.headers.contains_key("Authorization"))
        );
        let mut input = synthetic();
        input.story = "  ".into();
        assert!(matches!(input.evidence(), Err(AppError::ReviewInput)));
    }
}
