use super::*;
use serde_json::json;
use wiremock::{
    Mock, MockServer, ResponseTemplate,
    matchers::{method, path, query_param},
};

fn client(server: &MockServer) -> GitHub {
    GitHub {
        http: Client::builder()
            .no_proxy()
            .redirect(Policy::none())
            .build()
            .unwrap(),
        base: server.uri(),
    }
}

fn repo(id: u64) -> serde_json::Value {
    json!({"id":id,"full_name":format!("team/ui-{id}"),"private":true,"owner":{"type":"Organization"}})
}

async fn setup() -> MockServer {
    let server = MockServer::start().await;
    Mock::given(method("GET"))
        .and(path("/user"))
        .respond_with(ResponseTemplate::new(200).set_body_json(json!({"id":42,"login":"casey"})))
        .mount(&server)
        .await;
    server
}

async fn page(server: &MockServer, n: &str, response: ResponseTemplate) {
    Mock::given(method("GET"))
        .and(path("/user/repos"))
        .and(query_param("visibility", "private"))
        .and(query_param("page", n))
        .and(query_param("per_page", "100"))
        .respond_with(response)
        .expect(1)
        .mount(server)
        .await;
}

fn full_page() -> ResponseTemplate {
    ResponseTemplate::new(200).set_body_json((1..=100).map(repo).collect::<Vec<_>>())
}

#[tokio::test]
async fn reads_every_page_and_keeps_only_distinct_private_organization_repos() {
    let server = setup().await;
    page(&server, "1", full_page()).await;
    let mut public = repo(102);
    public["private"] = false.into();
    let mut personal = repo(103);
    personal["owner"]["type"] = "User".into();
    page(
        &server,
        "2",
        ResponseTemplate::new(200).set_body_json([repo(100), repo(101), public, personal]),
    )
    .await;
    let result = client(&server)
        .repositories("", Some("Casey"))
        .await
        .unwrap();
    assert_eq!(result.repositories.len(), 101);
    assert_eq!(result.repositories[100].id, "101");
    assert_eq!(result.repositories[100].name, "team/ui-101");
    assert_eq!(result.account_id, "42");
}

#[tokio::test]
async fn rejects_incomplete_lists_and_never_returns_provider_errors() {
    let server = setup().await;
    page(&server, "1", full_page()).await;
    page(
        &server,
        "2",
        ResponseTemplate::new(403).set_body_string("private provider message"),
    )
    .await;
    let error = client(&server).repositories("", None).await.err().unwrap();
    assert_eq!(error, AppError::GitHubForbidden);
    assert!(
        !serde_json::to_string(&error)
            .unwrap()
            .contains("private provider message")
    );
}

#[tokio::test]
async fn empty_list_differs_from_mismatched_login_or_denied_access() {
    let server = setup().await;
    page(
        &server,
        "1",
        ResponseTemplate::new(200).set_body_json(json!([])),
    )
    .await;
    let github = client(&server);
    assert!(matches!(
        github.repositories("", Some("other")).await,
        Err(AppError::GitHubCredentials)
    ));
    assert!(
        github
            .repositories("", None)
            .await
            .unwrap()
            .repositories
            .is_empty()
    );
}

#[tokio::test]
async fn rejects_redirects_invalid_tokens_and_rate_limits() {
    for (response, expected) in [
        (
            ResponseTemplate::new(302).insert_header("location", "/redirect"),
            AppError::GitHubResponse,
        ),
        (ResponseTemplate::new(401), AppError::GitHubUnauthorized),
        (
            ResponseTemplate::new(403).insert_header("x-ratelimit-remaining", "0"),
            AppError::GitHubRateLimit,
        ),
        (ResponseTemplate::new(429), AppError::GitHubRateLimit),
    ] {
        let server = MockServer::start().await;
        Mock::given(method("GET"))
            .and(path("/user"))
            .respond_with(response)
            .mount(&server)
            .await;
        assert_eq!(
            client(&server).repositories("", None).await.err(),
            Some(expected)
        );
        assert_eq!(server.received_requests().await.unwrap().len(), 1);
    }
}
