use super::*;
use crate::{
    application::workspace::{Cache, analyze},
    domain::Reason,
};
use serde_json::json;
use wiremock::{
    Mock, MockServer, ResponseTemplate,
    matchers::{method, path, query_param},
};

fn fixture(server: &MockServer) -> Jira {
    Jira {
        http: Client::builder()
            .no_proxy()
            .redirect(Policy::none())
            .build()
            .unwrap(),
        base: server.uri(),
        auth: Credentials {
            site: "test.atlassian.net".into(),
            email: "agent@example.invalid".into(),
            token: "synthetic-token".into(),
        },
        account_id: "me".into(),
    }
}

fn scope() -> Scope {
    Scope {
        project: Project {
            id: "101".into(),
            key: "WEB".into(),
            name: "Front end".into(),
        },
        sprint: Some(SprintRef {
            id: 7,
            name: "Test".into(),
        }),
    }
}

fn answer(value: Value) -> ResponseTemplate {
    ResponseTemplate::new(200).set_body_json(value)
}

fn issue() -> Value {
    json!({"key":"WEB-1","id":"10","fields":{
        "summary":"Test","created":"2026-12-18T16:00:00.000+0000",
        "project":{"id":"101"},"assignee":{"accountId":"me"},
        "status":{"name":"Done","statusCategory":{"key":"done"}},
        "issuelinks":[
          {"type":{"outward":"blocks","inward":"is blocked by"},"inwardIssue":{"key":"API-1","fields":{"summary":"API update","status":{"name":"In Progress"}}}},
          {"type":{"outward":"blocks","inward":"is blocked by"},"outwardIssue":{"key":"TEST-4","fields":{"summary":"Integration testing"}}}
        ]
    }})
}

#[test]
fn accepts_only_canonical_atlassian_sites() {
    assert_eq!(
        host(" HTTPS://Team-42.atlassian.net/ ").unwrap(),
        "team-42.atlassian.net"
    );
    for s in [
        "team.atlassian.net.invalid",
        "example.org",
        "user@team.atlassian.net",
        "team.atlassian.net:443",
        "http://team.atlassian.net",
        "team.atlassian.net/path",
        "test.foo.atlassian.net",
        "my site.atlassian.net",
        "",
    ] {
        assert!(host(s).is_err());
    }
    assert!(number("123 OR status = Done").is_err());
}

#[tokio::test]
async fn boards_are_not_required_to_select_a_sprint() {
    let server = MockServer::start().await;
    for (offset, last) in [(0, false), (1, true)] {
        Mock::given(method("GET")).and(path("/project/search")).and(query_param("startAt",offset.to_string()))
            .respond_with(answer(json!({"startAt":offset,"total":2,"isLast":last,"values":[{"id":(101+offset).to_string(),"key":"WEB","name":"Front end"}]}))).mount(&server).await;
    }
    Mock::given(method("GET"))
        .and(path("/field"))
        .respond_with(answer(json!([
           {"id":"customfield_999","schema":{"custom":"com.pyxis.greenhopper.jira:gh-sprint"}}
        ])))
        .mount(&server)
        .await;
    Mock::given(method("GET")).and(path("/search/jql")).and(query_param("fields","assignee,customfield_999"))
       .and(query_param("jql","project = 101 AND assignee = currentUser() AND sprint IN openSprints()"))
       .respond_with(answer(json!({"isLast":true,"issues":[
         {"id":"1","fields":{"assignee":{"accountId":"me"},"customfield_999":[{"id":7,"name":"New","state":"active"},{"id":2,"name":"Old","state":"closed"}]}},
         {"id":"2","fields":{"assignee":{"accountId":"me"},"customfield_999":[{"id":7,"name":"New","state":"active"}]}},
         {"id":"3","fields":{"assignee":{"accountId":"other"},"customfield_999":[{"id":3,"name":"Other","state":"active"}]}}
       ]}))).mount(&server).await;
    let api = fixture(&server);
    assert_eq!(api.projects().await.unwrap().len(), 2);
    let sprints = api.sprints("101").await.unwrap();
    assert_eq!(sprints.len(), 1);
    assert_eq!(sprints[0].id, 7);
}

#[tokio::test]
async fn complete_read_only_sync_paginates_and_limits_scope() {
    let server = MockServer::start().await;
    let jql = "project = 101 AND assignee = currentUser() AND sprint = 7 ORDER BY updated DESC";
    let mut other = issue();
    other["id"] = json!("22");
    other["fields"]["assignee"]["accountId"] = json!("other");
    Mock::given(method("GET"))
        .and(path("/search/jql"))
        .and(query_param("jql", jql))
        .and(query_param("nextPageToken", "page2"))
        .respond_with(answer(json!({"isLast":true,"issues":[issue(),other]})))
        .expect(1)
        .mount(&server)
        .await;
    Mock::given(method("GET"))
        .and(path("/search/jql"))
        .and(query_param("jql", jql))
        .respond_with(answer(
            json!({"isLast":false,"nextPageToken":"page2","issues":[issue()]}),
        ))
        .expect(1)
        .mount(&server)
        .await;

    let pending = json!({"id":"4","author":{"accountId":"tester"},"created":"2026-12-21T12:00:00.000+0300","items":[
        {"field":"status","fromString":"In QA","toString":"Pending"}]});
    let done = json!({"id":"6","created":"2026-12-21T10:00:00Z","items":[
        {"fieldId":"status","fromString":"Pending","toString":"Done"}]});
    for (start, values) in [(0, json!([pending.clone()])), (1, json!([pending, done]))] {
        Mock::given(method("GET"))
            .and(path("/issue/10/changelog"))
            .and(query_param("startAt", start.to_string()))
            .respond_with(answer(json!({"startAt":start,"total":3,"values":values})))
            .expect(1)
            .mount(&server)
            .await;
    }
    let comment = json!({"id":"15","author":{"accountId":"tester","displayName":"QA"},
    "created":"2026-12-21T09:01:00Z","body":{"type":"doc","content":[{"type":"paragraph","content":[
      {"type":"text","text":"Please clarify the test setup."},{"type":"hardBreak"},{"type":"text","text":"How should I sign in?"}
    ]}]}});
    let later = json!({"id":"16","author":{"accountId":"someone-else"},"created":"2026-12-21T09:00:00Z","body":"Bug found"});
    for (start, c) in [(0, comment), (1, later)] {
        Mock::given(method("GET"))
            .and(path("/issue/10/comment"))
            .and(query_param("startAt", start.to_string()))
            .respond_with(answer(json!({"startAt":start,"total":2,"comments":[c]})))
            .expect(1)
            .mount(&server)
            .await;
    }
    let snapshot = fixture(&server)
        .snapshot(scope(), |_, total| assert_eq!(total, 1))
        .await
        .unwrap();
    let analysis = analyze(snapshot).unwrap();
    assert!(analysis.excluded.is_empty());
    let report = analysis.report;
    assert_eq!(report.tickets.len(), 1);
    assert_eq!(report.counts.get(&Reason::Bug), Some(&1));
    let ticket = &report.tickets[0];
    assert_eq!(ticket.links[0].relation, "is blocked by");
    assert_eq!(ticket.links[1].relation, "blocks");
    assert_eq!(ticket.comments.len(), 2);
    assert_eq!(ticket.timeline.visits.len(), 3);
    let visits = &ticket.timeline.visits;
    assert_eq!(visits[0].elapsed_ms, 65 * 3_600_000);
    assert_eq!(visits[1].elapsed_ms, 3_600_000);
    let sources = &visits[1].review.as_ref().unwrap().sources;
    assert_eq!(
        sources
            .iter()
            .map(|s| s.comment_id.as_str())
            .collect::<Vec<_>>(),
        ["16", "15"]
    );
    assert!(ticket.comments[1].text.contains("\nHow"));
    assert_eq!(visits[2].elapsed_ms, 0);
    let requests = server.received_requests().await.unwrap();
    assert_eq!(requests.len(), 6);
    for r in requests {
        assert_eq!(r.method, "GET");
        assert!(r.body.is_empty() && r.headers.contains_key("authorization"));
        assert!(!r.url.as_str().contains("synthetic-token"));
    }
}

#[tokio::test]
async fn failed_comment_page_reports_unavailable_instead_of_a_partial_conversation() {
    let server = MockServer::start().await;
    Mock::given(path("/issue/10/changelog"))
        .respond_with(answer(json!({"total":0,"values":[]})))
        .mount(&server)
        .await;
    Mock::given(path("/issue/10/comment"))
        .and(query_param("startAt", "0"))
        .respond_with(answer(json!({"startAt":0,"total":2,"comments":[
            {"id":"1","created":"2026-12-20T12:00:00Z","body":"One comment"}
        ]})))
        .mount(&server)
        .await;
    Mock::given(path("/issue/10/comment"))
        .and(query_param("startAt", "1"))
        .respond_with(ResponseTemplate::new(403))
        .expect(1)
        .mount(&server)
        .await;
    let item = fixture(&server).work_item(issue()).await.unwrap();
    let analysis = analyze(Snapshot {
        scope: scope(),
        as_of: "2026-12-25T00:00:00Z".parse().unwrap(),
        minute_precision: false,
        issues: vec![item],
    })
    .unwrap();
    assert_eq!(analysis.missing_comments, ["WEB-1"]);
    assert_eq!(analysis.report.tickets.len(), 1);
}

#[tokio::test]
async fn failed_next_page_cannot_masquerade_as_an_empty_or_complete_sync() {
    let server = MockServer::start().await;
    Mock::given(path("/search/jql"))
        .and(query_param("nextPageToken", "next"))
        .respond_with(ResponseTemplate::new(401).set_body_string("sensitive provider message"))
        .mount(&server)
        .await;
    Mock::given(path("/search/jql"))
        .respond_with(answer(
            json!({"issues":[issue()],"isLast":false,"nextPageToken":"next"}),
        ))
        .mount(&server)
        .await;
    let err = fixture(&server)
        .snapshot(scope(), |_, _| {})
        .await
        .err()
        .unwrap();
    assert_eq!(err, AppError::Unauthorized);
    let message = serde_json::to_string(&err).unwrap();
    assert!(!message.contains("sensitive provider message"));
    assert!(!message.contains("synthetic-token"));
}

#[tokio::test]
async fn a_redirect_is_never_followed_and_rate_limits_are_bounded() {
    let server = MockServer::start().await;
    Mock::given(path("/project/search"))
        .respond_with(ResponseTemplate::new(302).insert_header("location", "/forbidden"))
        .mount(&server)
        .await;
    Mock::given(path("/forbidden"))
        .respond_with(ResponseTemplate::new(200))
        .expect(0)
        .mount(&server)
        .await;
    Mock::given(path("/field"))
        .respond_with(ResponseTemplate::new(429).insert_header("retry-after", "120"))
        .expect(1)
        .mount(&server)
        .await;
    let api = fixture(&server);
    assert_eq!(api.projects().await.unwrap_err(), AppError::InvalidResponse);
    assert_eq!(api.sprints("101").await.unwrap_err(), AppError::RateLimit);
}

#[test]
fn missing_history_is_reported_and_new_data_only_replaces_its_scope() {
    let invalid = convert::issue(&issue()).unwrap();
    let s = Snapshot {
        scope: scope(),
        as_of: Utc::now(),
        minute_precision: false,
        issues: vec![invalid],
    };
    let a = analyze(s).unwrap();
    assert_eq!(a.excluded, ["WEB-1"]);
    assert!(a.report.tickets.is_empty());
    let mut cache = Cache {
        site: "site.atlassian.net".into(),
        account_id: "me".into(),
        snapshots: vec![],
    };
    for id in [1, 2, 1] {
        let mut s = scope();
        s.sprint.as_mut().unwrap().id = id;
        cache.update(Snapshot {
            scope: s,
            as_of: Utc::now(),
            minute_precision: false,
            issues: vec![],
        });
    }
    assert_eq!(cache.snapshots.len(), 2);
    assert_eq!(cache.snapshots[0].scope.sprint.as_ref().unwrap().id, 1);
}

#[test]
fn quoted_reports_and_code_stay_readable_without_overriding_the_actual_request() {
    let mut item = convert::issue(&issue()).unwrap();
    item.current = "Pending".into();
    item.completed = false;
    item.history = Some(vec![]);
    item.comments = Some(convert::notes(vec![json!({
        "id":"47","created":"2026-12-21T09:01:00Z",
        "body":{"type":"doc","content":[
            {"type":"blockquote","content":[{"type":"paragraph","content":[
                {"type":"text","text":"Bug found."},{"type":"hardBreak"},{"type":"text","text":"QA failed."}
            ]}]},
            {"type":"codeBlock","content":[{"type":"text","text":"throw Error('Confirmed bug')"}]},
            {"type":"paragraph","content":[{"type":"text","text":"Which test account should I use?"}]}
        ]}
    })]).unwrap());
    let a = analyze(Snapshot {
        scope: scope(),
        as_of: "2026-12-22T00:00:00Z".parse().unwrap(),
        minute_precision: false,
        issues: vec![item],
    })
    .unwrap();
    let ticket = &a.report.tickets[0];
    assert!(
        ticket.comments[0]
            .text
            .contains("> Bug found.\n> QA failed.")
    );
    assert!(ticket.comments[0].text.contains("Confirmed bug"));
    assert_eq!(a.report.counts.get(&Reason::Clarification), Some(&1));
    assert_eq!(
        ticket.timeline.visits[0].review.as_ref().unwrap().sources[0].comment_id,
        "47"
    );
}
