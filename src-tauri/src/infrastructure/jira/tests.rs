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
        timezone: Some(chrono_tz::Asia::Baghdad),
        custom_fields: OnceLock::new(),
        discovered_links: HashSet::new(),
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
            details: None,
        }),
    }
}

fn answer(value: Value) -> ResponseTemplate {
    ResponseTemplate::new(200).set_body_json(value)
}

#[test]
fn issue_and_link_badges_keep_jira_categories_for_custom_status_names() {
    let mut raw = issue();
    for (key, category) in [
        ("new", "toDo"),
        ("indeterminate", "inProgress"),
        ("done", "done"),
    ] {
        let status = json!({"name":"Custom stage", "statusCategory":{"key":key}});
        raw["fields"]["status"] = status.clone();
        raw["fields"]["issuelinks"][0]["inwardIssue"]["fields"]["status"] = status;
        let details = convert::ticket_details(&raw["fields"], None);
        let item = convert::issue(&raw).unwrap();
        assert_eq!(
            serde_json::to_value(details).unwrap()["statusCategory"],
            category
        );
        assert_eq!(
            serde_json::to_value(&item.links[0]).unwrap()["statusCategory"],
            category
        );
    }
}

#[test]
fn ticket_details_keep_visible_jira_fields_and_distinguish_missing_time() {
    let f = json!({
        "description":{"type":"doc","content":[
            {"type":"paragraph","content":[{"type":"text","text":"First"}]},
            {"type":"heading","attrs":{"level":2,"localId":"private-id"},"content":[{"type":"text","text":"Second","marks":[{"type":"strong"},{"type":"link","attrs":{"href":"private-url"}}]}]},
            {"type":"orderedList","attrs":{"order":2},"content":[{"type":"listItem","content":[
                {"type":"paragraph","content":[{"type":"text","text":"Check"}]}]}]}
        ]},
        "attachment":[{"id":"3","filename":"Sample.png","mimeType":"image/png","content":"private-url",
            "author":{"displayName":"Tester","emailAddress":"hidden@example.invalid"}}],
        "priority":{"name":"Medium"},
        "assignee":{"displayName":"Dev","accountId":"private-id"},
        "reporter":{"displayName":"Tester","emailAddress":"hidden@example.invalid"},
        "customfield_90":[{"name":"Sprint A"},{"name":"Sprint B"}],
        "components":[{"name":"Web"}],
        "parent":{"key":"WEB-12","fields":{"summary":"Search","issuetype":{"name":"Story"},"status":{"name":"Open"}}},
        "timeoriginalestimate":7200, "timespent":0, "timetracking":{"remainingEstimateSeconds":3600}
    });
    let details = convert::ticket_details(&f, Some("customfield_90"));
    let output = serde_json::to_value(&details).unwrap();
    let nodes = &output["document"]["content"];
    assert_eq!(nodes[1]["attrs"], json!({"level":2}));
    assert_eq!(nodes[1]["content"][0]["marks"][0]["type"], "strong");
    assert_eq!(nodes[2]["attrs"]["order"], 2);
    assert_eq!(
        nodes[2]["content"][0]["content"][0]["content"][0]["text"],
        "Check"
    );
    assert_eq!(output["priority"], "Medium");
    assert_eq!(output["attachments"][0]["name"], "Sample.png");
    assert_eq!(output["attachments"][0]["image"], true);
    assert!(!output.to_string().contains("private-url"));
    assert_eq!(details.assignee.as_deref(), Some("Dev"));
    assert_eq!(details.reporter.as_deref(), Some("Tester"));
    assert_eq!(details.sprints.as_ref().unwrap(), &["Sprint A", "Sprint B"]);
    assert_eq!(details.components.as_ref().unwrap(), &["Web"]);
    assert_eq!(details.parent.as_ref().unwrap().key, "WEB-12");
    assert_eq!(
        (
            details.original_seconds,
            details.spent_seconds,
            details.remaining_seconds
        ),
        (Some(7200), Some(0), Some(3600))
    );
    let encoded = serde_json::to_string(&details).unwrap();
    assert!(!encoded.contains("private-id") && !encoded.contains("hidden@"));
    let missing = convert::ticket_details(&json!({"assignee":null}), None);
    assert_eq!(missing.assignee.as_deref(), Some("Unassigned"));
    assert!(missing.spent_seconds.is_none() && missing.parent.is_none());
}

#[tokio::test]
async fn velocity_counts_all_project_stories_once_without_assignee_filter() {
    let server = MockServer::start().await;
    let client = fixture(&server);
    client.custom_fields.get_or_init(|| {
        CustomFields::discover(&[json!({"id":"customfield_233","name":"Story Points"})])
    });
    let mut sprint = scope().sprint.unwrap();
    sprint.details =
        convert::sprint_details(&json!({"state":"active","startDate":"2020-01-01T00:00:00Z"}));
    let story = |id: &str, points: Value, state: &str| {
        json!({"id":id,"fields":{
            "issuetype":{"name":"Story"},"project":{"id":"101"},"created":"2020-01-01T12:00:00Z",
            "assignee":null,"status":{"name":state},"customfield_233":points
        }})
    };
    let first = story("1", json!(5), "Open");
    let mut other = story("2", json!(2), "To Do");
    other["fields"]["assignee"] = json!({"accountId":"teammate"});
    let mut carried = story("3", json!(1), "Done");
    carried["fields"]["created"] = json!("2019-12-01T00:00:00Z");
    Mock::given(method("GET"))
        .and(path("/issue/3/changelog"))
        .respond_with(answer(
            json!({"total":1,"values":[{"id":"1","created":"2020-01-02T12:00:00Z",
            "items":[{"field":"status","fromString":"To Do","toString":"Done"}]}]}),
        ))
        .expect(1)
        .mount(&server)
        .await;
    let mut subtask = story("4", json!(20), "Done");
    subtask["fields"]["issuetype"]["name"] = json!("Sub-task");
    let mut elsewhere = story("5", json!(12), "Done");
    elsewhere["fields"]["project"]["id"] = json!("202");
    let query = "project = 101 AND sprint = 7 AND issuetype = Story";
    Mock::given(method("GET")).and(path("/search/jql")).and(query_param("jql",query))
        .and(query_param("nextPageToken","more"))
        .respond_with(answer(json!({"isLast":true,"issues":[first,carried,subtask,elsewhere,story("6",Value::Null,"Done")]})))
        .expect(1).mount(&server).await;
    Mock::given(method("GET"))
        .and(path("/search/jql"))
        .and(query_param("jql", query))
        .respond_with(answer(
            json!({"isLast":false,"nextPageToken":"more","issues":[first,other]}),
        ))
        .expect(1)
        .mount(&server)
        .await;
    let totals = client.story_velocity(101, &sprint).await.unwrap().unwrap();
    assert_eq!(
        (totals.estimated_points, totals.completed_points),
        (8., Some(1.))
    );
    assert_eq!(
        (totals.estimated_stories, totals.unestimated_stories),
        (3, 1)
    );
    assert!(!serde_json::to_string(&totals).unwrap().contains("teammate"));
}

#[test]
fn discovers_optional_estimates_and_flags_without_treating_missing_fields_as_zero() {
    let custom = CustomFields::discover(&[
        json!({"id":"customfield_233", "name":"Story Points"}),
        json!({"id":"customfield_234", "name":"Story point estimate"}),
        json!({"id":"customfield_235", "name":"Flagged"}),
        json!({"id":"customfield_236,description", "name":"Flagged"}),
    ]);
    let mut fields = String::from("status");
    custom.append(&mut fields);
    assert_eq!(
        fields,
        "status,customfield_233,customfield_234,customfield_235"
    );
    let data = custom
        .indicators(&json!({"customfield_234":2.5,"customfield_235":[{"value":"Impediment"}]}));
    assert_eq!(data.points, Some(2.5));
    assert_eq!(data.flagged, Some(true));
    let unknown = custom.indicators(&json!({"customfield_233":5,"customfield_234":2}));
    assert_eq!(unknown.points, None);
    assert_eq!(unknown.flagged, None);
    assert_eq!(
        custom.indicators(&json!({"customfield_235":null})).flagged,
        Some(false)
    );
}

fn issue() -> Value {
    json!({"key":"WEB-1","id":"10","fields":{
        "worklog":{"total":0,"worklogs":[]},"summary":"Test","created":"2026-12-18T16:00:00.000+0000","issuetype":{"name":"Sub-task","subtask":true},
        "project":{"id":"101"},"assignee":{"accountId":"me"},
        "status":{"name":"Done","statusCategory":{"key":"done"}},
        "issuelinks":[
          {"type":{"outward":"blocks","inward":"is blocked by"},"inwardIssue":{"key":"API-1","fields":{"summary":"API update","status":{"name":"In Progress"},"issuetype":{"name":"Bug"},"priority":{"name":"High"}}}},
          {"type":{"outward":"blocks","inward":"is blocked by"},"outwardIssue":{"key":"TEST-4","fields":{"summary":"Integration testing"}}}
        ]
    }})
}

#[test]
fn keeps_task_and_custom_subtask_metadata_and_reads_older_snapshots() {
    let mut raw = issue();
    for (name, subtask) in [("Task", false), ("QA check", true)] {
        raw["fields"]["issuetype"] = json!({"name":name, "subtask":subtask});
        let item = convert::issue(&raw).unwrap();
        assert_eq!(item.kind.issue_type.as_deref(), Some(name));
        assert_eq!(item.kind.subtask, Some(subtask));
    }
    let mut saved = serde_json::to_value(convert::issue(&raw).unwrap()).unwrap();
    saved.as_object_mut().unwrap().remove("kind");
    let old: crate::application::workspace::WorkItem = serde_json::from_value(saved).unwrap();
    assert_eq!(old.kind.issue_type, None);
    assert_eq!(old.kind.subtask, None);
}

#[tokio::test]
async fn detects_sprint_closure_without_ticket_changes_and_preserves_the_planned_end() {
    let server = MockServer::start().await;
    let client = fixture(&server);
    let at = "2026-12-23T12:00:00Z".parse().unwrap();
    let mut raw = issue();
    raw["fields"]["updated"] = json!("2026-12-21T12:00:00Z");
    let active = json!({"id":7, "state":"active", "startDate":"2026-12-15T10:00Z", "endDate":"2026-12-22T10:00:00Z"});
    let mut closed = active.clone();
    closed["state"] = json!("CLOSED");
    closed["completeDate"] = json!("2026-12-23T11:00:00+03:00");
    raw["fields"]["customfield_999"] = json!([{"id":9,"state":"active"},closed]);
    let mut saved = Snapshot {
        freshness: Default::default(),
        velocity: None,
        avatars: Some(Default::default()),
        worklogs: None,
        scope: scope(),
        kpi: Default::default(),
        as_of: at,
        minute_precision: false,
        issues: vec![convert::issue(&raw).unwrap()],
    };
    saved.scope.sprint.as_mut().unwrap().details = convert::sprint_details(&active);
    Mock::given(method("GET")).and(path("/field"))
        .respond_with(answer(json!([{"id":"customfield_999","schema":{"custom":"com.pyxis.greenhopper.jira:gh-sprint"}}])))
        .expect(1).mount(&server).await;
    Mock::given(method("GET"))
        .and(path("/search/jql"))
        .and(query_param("fields", "assignee,updated,customfield_999"))
        .respond_with(answer(json!({"isLast":true,"issues":[raw]})))
        .expect(2)
        .mount(&server)
        .await;
    assert!(client.needs_sync(&saved, at).await.unwrap());
    let info = convert::sprint_details(&closed).unwrap();
    assert_eq!(
        info.window(at).unwrap().through,
        "2026-12-23T08:00:00Z"
            .parse::<chrono::DateTime<Utc>>()
            .unwrap()
    );
    assert_ne!(info.end_date, info.complete_date);
    saved.scope.sprint.as_mut().unwrap().details = Some(info);
    assert!(!client.needs_sync(&saved, at).await.unwrap());
    assert_eq!(
        serde_json::to_value(&saved.scope).unwrap()["sprint"]["details"]["state"],
        "closed"
    );
    assert!(
        convert::sprint_details(&json!({"state":"future"}))
            .unwrap()
            .window(at)
            .is_none()
    );
    assert!(convert::sprint_details(&json!({"state":"unknown"})).is_none());
}

#[tokio::test]
async fn automatic_checks_compare_all_personal_keys_and_revisions_without_fetching_histories() {
    let server = MockServer::start().await;
    let client = fixture(&server);
    let at = "2026-12-23T12:00:00Z".parse().unwrap();
    let mut first = issue();
    first["fields"]["updated"] = json!("2026-12-23T14:59:00.000+0300");
    let mut second = first.clone();
    second["id"] = json!("11");
    second["key"] = json!("WEB-2");
    let mut saved = Snapshot {
        freshness: Default::default(),
        velocity: None,
        avatars: Some(Default::default()),
        worklogs: None,
        kpi: Default::default(),
        scope: scope(),
        as_of: at,
        minute_precision: false,
        issues: vec![
            convert::issue(&second).unwrap(),
            convert::issue(&first).unwrap(),
        ],
    };
    let jql = "project = 101 AND assignee = currentUser() AND sprint = 7 ORDER BY updated DESC";
    Mock::given(method("GET"))
        .and(path("/search/jql"))
        .and(query_param("nextPageToken", "second"))
        .and(query_param("jql", jql))
        .respond_with(answer(json!({"isLast":true,"issues":[second]})))
        .expect(4)
        .mount(&server)
        .await;
    Mock::given(method("GET"))
        .and(path("/search/jql"))
        .and(query_param("fields", "assignee,updated"))
        .and(query_param("jql", jql))
        .respond_with(answer(
            json!({"isLast":false,"nextPageToken":"second","issues":[first]}),
        ))
        .expect(4)
        .mount(&server)
        .await;
    assert!(!client.needs_sync(&saved, at).await.unwrap());
    saved.issues[0].comments = Some(
        serde_json::from_value(json!([
            {"id":"1","at":at,"author":"Maya Chen","text":"Question"}
        ]))
        .unwrap(),
    );
    assert!(client.needs_sync(&saved, at).await.unwrap());
    saved.issues[0].comments = Some(vec![]);
    assert!(
        client
            .needs_sync(&saved, at + chrono::Duration::minutes(15))
            .await
            .unwrap()
    );
    saved.issues[0].updated = Some(at - chrono::Duration::minutes(2));
    assert!(client.needs_sync(&saved, at).await.unwrap());
    saved.issues[0] = convert::issue(&second).unwrap();
    saved.issues[0].key = "WEB-3".into();
    assert!(client.needs_sync(&saved, at).await.unwrap());
    saved.issues.pop();
    assert!(client.needs_sync(&saved, at).await.unwrap());
    server.reset().await;
    Mock::given(path("/search/jql"))
        .respond_with(ResponseTemplate::new(403))
        .mount(&server)
        .await;
    assert_eq!(
        client.needs_sync(&saved, at).await,
        Err(AppError::Forbidden)
    );
}

#[tokio::test]
async fn opening_a_ticket_updates_only_changed_histories_and_recalculates_the_sprint() {
    let server = MockServer::start().await;
    let client = fixture(&server);
    let mut raw = issue();
    raw["fields"]["created"] = json!("2024-01-01T00:00:00Z");
    raw["fields"]["updated"] = json!("2024-01-02T00:00:00Z");
    raw["fields"]["issuelinks"] = json!([]);
    let mut old = convert::issue(&raw).unwrap();
    old.history = Some(vec![]);
    old.comments = Some(vec![]);
    let mut other = old.clone();
    other.source_id = Some(11);
    other.key = "WEB-2".into();
    let mut removed = other.clone();
    removed.key = "WEB-3".into();
    let mut saved = Snapshot {
        freshness: Default::default(),
        velocity: None,
        avatars: Some(Default::default()),
        worklogs: None,
        kpi: Default::default(),
        scope: scope(),
        as_of: "2024-01-03T00:00:00Z".parse().unwrap(),
        minute_precision: false,
        issues: vec![old, other, removed],
    };
    assert_eq!(
        client
            .refresh(&mut saved, Refresh::Ticket("API-4".into()))
            .await,
        Err(AppError::Scope)
    );
    let mut unchanged = raw.clone();
    unchanged["key"] = json!("WEB-2");
    unchanged["id"] = json!("11");
    raw["fields"]["updated"] = json!("2024-01-04T00:00:00Z");
    raw["fields"]["status"] = json!({"name":"In QA"});
    let jql = "project = 101 AND assignee = currentUser() AND sprint = 7";
    Mock::given(method("GET"))
        .and(path("/search/jql"))
        .and(query_param("jql", format!("{jql} AND key = WEB-1")))
        .respond_with(answer(json!({"isLast":true,"issues":[raw]})))
        .expect(2)
        .mount(&server)
        .await;
    Mock::given(method("GET"))
        .and(path("/search/jql"))
        .and(query_param("jql", format!("{jql} ORDER BY updated DESC")))
        .respond_with(answer(json!({"isLast":true,"issues":[raw,unchanged]})))
        .expect(1)
        .mount(&server)
        .await;
    for (suffix, body) in [
        ("changelog", json!({"total":0,"values":[]})),
        (
            "comment",
            json!({"total":1,"comments":[{"id":"9","created":"2024-01-04T00:00:00Z","body":"Ready for another check"}]}),
        ),
    ] {
        Mock::given(method("GET"))
            .and(path(format!("/issue/10/{suffix}")))
            .respond_with(answer(body))
            .expect(1)
            .mount(&server)
            .await;
        Mock::given(path(format!("/issue/11/{suffix}")))
            .respond_with(ResponseTemplate::new(403))
            .expect(0)
            .mount(&server)
            .await;
    }
    let mut project = saved.clone();
    project.scope.sprint = None;
    let open = || Refresh::Ticket("WEB-1".into());
    assert!(client.refresh(&mut saved, open()).await.unwrap());
    assert_eq!(saved.issues.len(), 2);
    assert_eq!(saved.issues[0].comments.as_ref().unwrap()[0].id, "9");
    let card = saved.scorecard().unwrap();
    assert_eq!(card.inputs.assigned, Some(2));
    assert_eq!(card.inputs.done, Some(1));
    assert!(!client.refresh(&mut saved, open()).await.unwrap());
}

#[tokio::test]
async fn only_expands_known_links_and_keeps_nested_items_out_of_snapshots() {
    let server = MockServer::start().await;
    let mut client = fixture(&server);
    let mut cache = Cache {
        site: client.auth.site.clone(),
        account_id: client.account_id.clone(),
        snapshots: vec![Snapshot {
            freshness: Default::default(),
            velocity: None,
            avatars: Some(Default::default()),
            worklogs: None,
            kpi: Default::default(),
            scope: scope(),
            as_of: "2026-12-19T00:00:00Z".parse().unwrap(),
            minute_precision: false,
            issues: vec![convert::issue(&issue()).unwrap()],
        }],
    };
    for key in ["API-1", "OPS-7"] {
        let mut raw = issue();
        raw["key"] = json!(key);
        raw["fields"]["issuelinks"] = if key == "API-1" {
            json!([{"type":{"outward":"blocks"},"outwardIssue":{"key":"OPS-7","fields":{
                "summary":"Deployment","status":{"name":"To Do"},"issuetype":{"name":"Task"},
                "priority":{"name":"High"},"assignee":null
            }}}])
        } else {
            json!([])
        };
        Mock::given(method("GET"))
            .and(path(format!("/issue/{key}")))
            .respond_with(answer(raw))
            .expect(1)
            .mount(&server)
            .await;
    }
    for (endpoint, body) in [
        ("changelog", json!({"startAt":0,"total":0,"values":[]})),
        ("comment", json!({"startAt":0,"total":0,"comments":[]})),
    ] {
        Mock::given(method("GET"))
            .and(path(format!("/issue/10/{endpoint}")))
            .respond_with(answer(body))
            .expect(2)
            .mount(&server)
            .await;
    }
    assert!(matches!(
        client.linked_item("OPS-7", &cache).await,
        Err(AppError::Scope)
    ));
    let first = client.linked_item("API-1", &cache).await.unwrap();
    assert_eq!(first.links[0].key, "OPS-7");
    let nested = client.linked_item("OPS-7", &cache).await.unwrap();
    let report =
        crate::application::workspace::linked_history(nested, cache.snapshots[0].as_of).unwrap();
    assert_eq!(report.key, "OPS-7");
    assert_eq!(cache.snapshots[0].issues.len(), 1);
    cache.account_id = "other".into();
    assert!(matches!(
        client.linked_item("OPS-7", &cache).await,
        Err(AppError::Scope)
    ));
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
async fn embedded_worklogs_keep_only_unique_personal_time_and_safe_metadata() {
    let server = MockServer::start().await;
    let client = fixture(&server);
    let mut ticket = issue();
    ticket["fields"]["timetracking"] = json!({
        "originalEstimateSeconds": 3600, "remainingEstimateSeconds": 1200,
        "timeSpentSeconds": 965
    });
    let entry = json!({
        "id":"31", "author":{"accountId":"me"}, "timeSpentSeconds":65,
        "started":"2026-12-20T23:00:00+0300", "created":"2026-12-21T08:30:12+0300",
        "updated":"2026-12-21T09:04:56+0300", "comment":"private note"
    });
    ticket["fields"]["worklog"] = json!({"total":4,"worklogs":[
        entry, entry,
        {"id":"32","author":{"accountId":"other"},"timeSpentSeconds":900},
        {"id":"33","author":{"accountId":"me"},"timeSpentSeconds":0}
    ]});
    let logs = client.worklogs(&[ticket]).await.unwrap();
    assert_eq!(logs.original_estimates_seconds["WEB-1"], 3600);
    assert_eq!(logs.jira_seconds["WEB-1"], 965);
    assert!(logs.unavailable.is_empty());
    assert_eq!(
        serde_json::to_value(&logs.entries).unwrap(),
        json!([{
            "id":"31","key":"WEB-1","seconds":65,
            "started":"2026-12-20T20:00:00Z","loggedAt":"2026-12-21T05:30:12Z",
            "updated":"2026-12-21T06:04:56Z"
        }])
    );
    assert!(server.received_requests().await.unwrap().is_empty());
}

#[tokio::test]
async fn sprint_preview_uses_only_personal_history_and_paginated_worklogs() {
    let server = MockServer::start().await;
    let client = fixture(&server);
    let at = "2026-12-23T12:00:00Z".parse().unwrap();
    let mut tasks = vec![];
    for n in 1..=5 {
        let mut t = issue();
        t["key"] = json!(format!("WEB-{n}"));
        t["id"] = json!(n.to_string());
        t["fields"]["customfield_999"] = json!([{"id":6,"state":"active","startDate":"2026-12-01T00:00:00Z"},{"id":7,"state":"active","startDate":"2026-12-17T09:00:00Z"}]);
        t["fields"]["worklog"] = json!({"total":0,"worklogs":[]});
        tasks.push(t);
    }
    tasks[0]["fields"]["worklog"] = json!({"total":6,"worklogs":[]});
    tasks[0]["fields"]["timeoriginalestimate"] = json!(7200);
    tasks[0]["fields"]["timespent"] = json!(8100);
    let mut issues: Vec<_> = tasks
        .iter()
        .map(|t| {
            let mut item = convert::issue(t).unwrap();
            item.history = Some(vec![]);
            item.created = "2026-12-10T05:00:00Z".parse().unwrap();
            item
        })
        .collect();
    let change = |id: u64, from: &str, to: &str| json!({"id":id.to_string(),"created":format!("2026-12-20T0{id}:00:00Z"),"author":{"accountId":"tester"},"items":[{"field":"status","fromString":from,"toString":to}]});
    let mut excluded = change(5, "In QA", "Pending");
    excluded["items"]
        .as_array_mut()
        .unwrap()
        .push(json!({"field":"QA return reason","toString":"Environment"}));
    let mut old = change(0, "In QA", "Pending");
    old["created"] = json!("2026-12-15T09:00:00Z");
    issues[0].history = Some(
        convert::changes(vec![
            old,
            change(1, "Pending", "Progress review"),
            change(2, "Progress review", "In Development"),
            change(3, "In Development", "In QA"),
            excluded,
            change(6, "Pending", "Ready for QA"),
            change(7, "Ready for QA", "Pending"),
            change(7, "Ready for QA", "Pending"),
            change(8, "Pending", "Done"),
        ])
        .unwrap(),
    );
    let bug = |id: u32, author: &str, labels: Value| json!({"id":id.to_string(),"key":format!("B-{id}"),"fields":{"assignee":{"accountId":author},"issuetype":{"subtask":false,"name":"Bug"},"created":"2026-12-20T12:00:00Z","status":{"name":"Done"},"labels":labels,"worklog":{"total":0,"worklogs":[]}}});
    tasks.push(bug(7, "me", json!(["pentest"])));
    tasks.push(bug(8, "me", json!([])));
    let mut team = tasks.clone();
    let mut coworker = issue();
    coworker["fields"]["assignee"]["accountId"] = json!("other");
    coworker["fields"]["status"]["name"] = json!("Pending");
    coworker["fields"]["assignee"]["displayName"] = json!("Private Teammate");
    coworker["fields"]["timetracking"] = json!({"originalEstimateSeconds": 324000});
    team.push(coworker);
    Mock::given(method("GET"))
        .and(path("/search/jql"))
        .and(query_param("jql", "sprint = 7"))
        .and(query_param(
            "fields",
            "issuetype,status,assignee,project,timeoriginalestimate,timetracking",
        ))
        .respond_with(answer(json!({"isLast":true,"issues":team})))
        .expect(1)
        .mount(&server)
        .await;
    let mut early = bug(21, "me", json!([]));
    early["fields"]["created"] = json!("2026-12-17T01:00:00Z");
    Mock::given(method("GET")).and(path("/search/jql")).and(query_param("fields","created,assignee,issuetype,labels"))
        .respond_with(answer(json!({"isLast":true,"issues":[early,bug(22,"me",json!([])),bug(23,"other",json!([]))]}))).expect(1).mount(&server).await;
    let log = |author: &str, date: &str| json!({"id":date,"author":{"accountId":author},"started":date,"timeSpentSeconds":60});
    for (start, rows) in [
        (
            0,
            json!([
                log("me", "2026-12-19T22:00:00Z"),
                log("me", "2026-12-20T09:00:00Z"),
                log("me", "2026-12-18T09:00:00Z")
            ]),
        ),
        (
            3,
            json!([
                log("other", "2026-12-22T09:00:00Z"),
                log("me", "2026-12-21T09:00:00Z"),
                log("me", "2026-12-23T14:00:00Z")
            ]),
        ),
    ] {
        Mock::given(method("GET"))
            .and(path("/issue/1/worklog"))
            .and(query_param("startAt", start.to_string()))
            .respond_with(answer(json!({"startAt":start,"total":6,"worklogs":rows})))
            .expect(1)
            .mount(&server)
            .await;
    }
    let mut sprint = scope().sprint.unwrap();
    let logs = client.worklogs(&tasks).await.unwrap();
    assert_eq!(logs.original_estimates_seconds["WEB-1"], 7200);
    assert_eq!(logs.jira_seconds["WEB-1"], 8100);
    assert_eq!(logs.entries.len(), 5);
    let mut observed = client
        .sprint_metrics(101, &mut sprint, Some("customfield_999"), &tasks, &logs, at)
        .await
        .unwrap();
    assert_eq!(sprint.details.unwrap().state, SprintState::Active);
    observed.count_returns(&issues, at);
    let data = crate::application::kpi::SprintData {
        observed: Some(observed),
        ..Default::default()
    };
    let card = data.scorecard(sprint.details).unwrap();
    let i = &card.inputs;
    assert_eq!((i.assigned, i.done), (Some(5), Some(5)));
    assert_eq!((i.team_done, i.team_total), (Some(5), Some(6)));
    assert_eq!((i.review_returns, i.qa_returns), (Some(1), Some(1)));
    assert_eq!((i.bugs, i.findings), (Some(2), Some(1)));
    assert_eq!((i.days_logged, i.working_days), (Some(2), Some(5)));
    assert!(card.measured.is_some() && card.overall.is_none());
    let auto = card.observed.as_ref().unwrap().automatic.as_ref().unwrap();
    let load = auto.workload.as_ref().unwrap();
    assert_eq!(load.mine.total, 5);
    assert_eq!(load.peers[0].total, 1);
    assert_eq!(load.mine.estimated_seconds, 7200);
    assert_eq!(load.mine.estimated_count, 1);
    assert!(load.mine.utilization.is_none());
    assert_eq!(load.peers[0].estimated_seconds, 324000);
    assert_eq!(
        load.peers[0].utilization.as_ref().unwrap().percent.round(),
        129.
    );
    assert!(
        !serde_json::to_string(&data)
            .unwrap()
            .contains("Private Teammate")
    );
    assert_eq!(auto.returns.as_ref().unwrap().len(), 3);
    assert_eq!(auto.outside.as_ref().unwrap().before.len(), 1);
    assert!(auto.outside.as_ref().unwrap().after.is_empty());
    let mut cached = Snapshot {
        freshness: Default::default(),
        velocity: None,
        avatars: Some(Default::default()),
        worklogs: None,
        scope: scope(),
        as_of: at,
        minute_precision: false,
        issues,
        kpi: data,
    };
    cached
        .kpi
        .observed
        .as_mut()
        .unwrap()
        .automatic
        .as_mut()
        .unwrap()
        .outside = None;
    let loaded = cached.scorecard().unwrap();
    assert_eq!(loaded.measured, card.measured);
    assert_eq!(
        loaded
            .observed
            .unwrap()
            .automatic
            .unwrap()
            .outside
            .unwrap()
            .before
            .len(),
        1
    );
    let visible = serde_json::to_string(&card).unwrap();
    assert!(!visible.contains("other") && !visible.contains("B-23") && !visible.contains("B-21"));
    assert!(visible.contains("Environment"));
}

#[tokio::test]
async fn restricted_team_and_failed_worklog_page_do_not_score_as_zero() {
    let server = MockServer::start().await;
    let client = fixture(&server);
    let mut t = issue();
    t["fields"]["worklog"] = Value::Null;
    t["fields"]["sprint"] = json!([{"id":7,"state":"closed","startDate":"2026-12-20T00:00:00Z","completeDate":"2026-12-21T18:00:00Z"}]);
    Mock::given(path("/search/jql"))
        .respond_with(ResponseTemplate::new(403))
        .mount(&server)
        .await;
    Mock::given(path("/issue/10/worklog")).and(query_param("startAt","0"))
        .respond_with(answer(json!({"total":2,"worklogs":[{"author":{"accountId":"me"},"started":"2026-12-20T06:00:00Z","timeSpentSeconds":300}]}))).mount(&server).await;
    Mock::given(path("/issue/10/worklog"))
        .and(query_param("startAt", "1"))
        .respond_with(ResponseTemplate::new(403))
        .expect(1)
        .mount(&server)
        .await;
    let at = "2026-12-23T12:00:00Z".parse().unwrap();
    let mut sprint = scope().sprint.unwrap();
    let logs = client.worklogs(std::slice::from_ref(&t)).await.unwrap();
    assert_eq!(logs.unavailable, ["WEB-1"]);
    assert!(logs.entries.is_empty());
    let mut o = client
        .sprint_metrics(101, &mut sprint, Some("sprint"), &[t], &logs, at)
        .await
        .unwrap();
    assert_eq!(sprint.details.unwrap().state, SprintState::Closed);
    o.count_returns(&[], at);
    let card = crate::application::kpi::SprintData {
        observed: Some(o),
        ..Default::default()
    }
    .scorecard(sprint.details)
    .unwrap();
    let i = card.inputs;
    assert!(
        i.review_returns.is_none()
            && i.team_total.is_none()
            && i.findings.is_none()
            && i.days_logged.is_none()
    );
    assert_eq!(i.working_days, Some(2));
    assert_eq!(card.observed.unwrap().automatic.unwrap().gaps.len(), 4);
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
    assert_eq!(sprints[0].details.unwrap().state, SprintState::Active);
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
      {"type":"mention","attrs":{"id":"someone-else","text":"@Alex Kim"}},{"type":"text","text":" "},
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
    Mock::given(method("GET"))
        .and(path("/search/jql"))
        .and(query_param("jql", "key in (API-1,TEST-4)"))
        .and(query_param("fields", "status,issuetype,priority,assignee"))
        .respond_with(answer(json!({"isLast":true, "issues":[
            {"id":"55", "key":"API-1", "fields":{"assignee":{"accountId":"other","displayName":"Morgan Lee"}}},
            {"id":"56", "key":"TEST-4", "fields":{"assignee":null,"priority":{"name":"Low"},"status":{"name":"To Do"}}}
        ]})))
        .expect(1)
        .mount(&server)
        .await;
    let snapshot = fixture(&server)
        .snapshot(scope(), |_, total| assert_eq!(total, 1))
        .await
        .unwrap();
    let card = snapshot.scorecard().unwrap();
    assert_eq!(card.inputs.assigned, Some(1));
    assert_eq!(card.inputs.done, Some(1));
    assert_eq!(card.inputs.bugs, None); // no sprint dates in this fixture
    let analysis = analyze(snapshot).unwrap();
    assert!(analysis.excluded.is_empty());
    let report = analysis.report;
    assert_eq!(report.tickets.len(), 1);
    assert_eq!(report.counts.get(&Reason::Bug), Some(&1));
    let ticket = &report.tickets[0];
    assert_eq!(ticket.links[0].relation, "is blocked by");
    assert_eq!(ticket.links[1].relation, "blocks");
    assert_eq!(ticket.kind.issue_type.as_deref(), Some("Sub-task"));
    assert_eq!(ticket.kind.subtask, Some(true));
    assert_eq!(ticket.links[0].kind.issue_type.as_deref(), Some("Bug"));
    assert_eq!(ticket.links[1].kind.issue_type, None);
    assert_eq!(ticket.links[0].priority.as_deref(), Some("High"));
    assert_eq!(ticket.links[0].assignee.as_deref(), Some("Morgan Lee"));
    assert_eq!(ticket.links[1].assignee.as_deref(), Some("Unassigned"));
    assert_eq!(ticket.links[1].priority.as_deref(), Some("Low"));
    assert_eq!(ticket.links[1].status.as_deref(), Some("To Do"));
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
    assert!(matches!(&ticket.comments[1].reply,
        Some(crate::domain::Reply::AddressedToPrevious(id)) if id == "16"));
    assert_eq!(visits[2].elapsed_ms, 0);
    let requests = server.received_requests().await.unwrap();
    assert_eq!(requests.len(), 9);
    for r in requests {
        assert_eq!(r.method, "GET");
        assert!(r.body.is_empty() && r.headers.contains_key("authorization"));
        assert!(!r.url.as_str().contains("synthetic-token"));
    }
}

#[tokio::test]
async fn author_and_assignee_share_a_cached_photo_and_status_does_not_require_pending() {
    let server = MockServer::start().await;
    let client = fixture(&server);
    let url =
        "https://avatar-management--avatars.us-west-2.prod.public.atl-paas.net/person/photo/48";
    let user = json!({"displayName":"Tester","avatarUrls":{"48x48":url}});
    for (suffix, body) in [
        ("changelog", json!({"total":0,"values":[]})),
        (
            "comment",
            json!({"total":1,"comments":[{"id":"123","author":user,
            "created":"2026-12-21T09:00:00Z","body":{"type":"doc","content":[
              {"type":"paragraph","content":[{"type":"text","text":"QA Result: Passed on DEV.","marks":[{"type":"strong"}]}]}
            ]}}]}),
        ),
    ] {
        Mock::given(path(format!("/issue/10/{suffix}")))
            .respond_with(answer(body))
            .expect(1)
            .mount(&server)
            .await;
    }
    Mock::given(path("/search/jql"))
        .respond_with(answer(json!({"isLast":true,"issues":[
            {"key":"API-1","id":"123","fields":{"assignee":user}}
        ]})))
        .expect(1)
        .mount(&server)
        .await;
    let mut raw = issue();
    raw["fields"]["updated"] = json!("2026-12-21T09:00:00Z");
    let item = client.work_item(raw.clone(), None).await.unwrap();
    let mut item = client.work_item(raw, Some(item)).await.unwrap();
    client
        .complete_links(std::slice::from_mut(&mut item))
        .await
        .unwrap();
    assert_eq!(item.profiles.comments["123"], url);
    assert_eq!(item.profiles.assignees["API-1"], url);
    let images = avatars::load(
        &client.http,
        std::slice::from_ref(&item),
        BTreeMap::from([
            (url.into(), "data:image/png;base64,iVBORw0KGgo=".into()),
            ("old".into(), "unused".into()),
        ]),
    )
    .await;
    let snapshot = Snapshot {
        freshness: Default::default(),
        velocity: None,
        avatars: Some(images),
        worklogs: None,
        kpi: Default::default(),
        scope: scope(),
        as_of: "2026-12-22T00:00:00Z".parse().unwrap(),
        minute_precision: false,
        issues: vec![item],
    };
    let cached = serde_json::to_value(snapshot).unwrap();
    let view =
        crate::commands::snapshot_view(serde_json::from_value(cached.clone()).unwrap()).unwrap();
    let output = serde_json::to_value(view).unwrap();
    assert_eq!(output["avatars"]["images"].as_array().unwrap().len(), 1);
    assert_eq!(output["avatars"]["comments"]["123"], 0);
    assert_eq!(
        output["commentDocuments"]["123"]["content"][0]["content"][0]["marks"][0]["type"],
        "strong"
    );
    assert_eq!(
        output["report"]["tickets"][0]["comments"][0]["text"],
        "QA Result: Passed on DEV."
    );
    assert_eq!(output["avatars"]["assignees"]["API-1"], 0);
    assert!(!output.to_string().contains(url));
    assert_eq!(output["report"]["pendingCount"], 0);
    assert_eq!(
        output["report"]["tickets"][0]["comments"][0]["statusUpdate"],
        true
    );
    let mut legacy = cached;
    legacy.as_object_mut().unwrap().remove("avatars");
    legacy["issues"][0]
        .as_object_mut()
        .unwrap()
        .remove("profiles");
    let legacy: Snapshot = serde_json::from_value(legacy).unwrap();
    assert!(client.needs_sync(&legacy, legacy.as_of).await.unwrap());
}

#[tokio::test]
async fn restricted_link_metadata_preserves_visible_fields_and_old_snapshots() {
    let server = MockServer::start().await;
    Mock::given(method("GET"))
        .and(path("/search/jql"))
        .and(query_param("jql", "key in (API-1,TEST-4)"))
        .respond_with(ResponseTemplate::new(403))
        .expect(1)
        .mount(&server)
        .await;
    let mut item = convert::issue(&issue()).unwrap();
    item.links.push(
        serde_json::from_value(json!({
            "key":"API-1", "title":"Old link", "relation":"relates to", "status":null
        }))
        .unwrap(),
    );
    item.links.push(
        serde_json::from_value(json!({
            "key":"API-1) OR id in (3", "title":"Invalid key", "relation":"blocks", "status":null
        }))
        .unwrap(),
    );
    fixture(&server)
        .complete_links(std::slice::from_mut(&mut item))
        .await
        .unwrap();
    assert_eq!(item.links[0].priority.as_deref(), Some("High"));
    assert!(item.links.iter().all(|link| link.assignee.is_none()));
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
    let item = fixture(&server).work_item(issue(), None).await.unwrap();
    let analysis = analyze(Snapshot {
        freshness: Default::default(),
        velocity: None,
        avatars: Some(Default::default()),
        worklogs: None,
        kpi: Default::default(),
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
async fn a_timed_out_read_retries_once_with_the_same_connection() {
    let server = MockServer::start().await;
    Mock::given(path("/myself"))
        .respond_with(answer(json!({})).set_delay(Duration::from_secs(2)))
        .up_to_n_times(1)
        .expect(1)
        .mount(&server)
        .await;
    Mock::given(path("/myself"))
        .respond_with(answer(json!({"accountId":"me"})))
        .expect(1)
        .mount(&server)
        .await;
    let mut api = fixture(&server);
    api.http = Client::builder()
        .no_proxy()
        .timeout(Duration::from_millis(500))
        .build()
        .unwrap();
    assert_eq!(api.get("myself", &[]).await.unwrap()["accountId"], "me");
    let requests = server.received_requests().await.unwrap();
    assert_eq!(requests.len(), 2);
    let auth = requests[0].headers.get("authorization");
    assert!(auth.is_some() && auth == requests[1].headers.get("authorization"));
}

#[tokio::test]
async fn outages_and_access_denials_do_not_prompt_for_credentials() {
    let server = MockServer::start().await;
    let api = fixture(&server);
    for (status, attempts, kind) in [
        (503, 2, "network"),
        (408, 2, "network"),
        (401, 1, "authentication"),
        (403, 1, "other"),
        (429, 2, "rateLimit"),
    ] {
        Mock::given(path(format!("/{status}")))
            .respond_with(ResponseTemplate::new(status).insert_header("retry-after", "0"))
            .expect(attempts)
            .mount(&server)
            .await;
        let error = api.get(&status.to_string(), &[]).await.unwrap_err();
        let response = serde_json::to_value(&error).unwrap();
        assert_eq!(
            response,
            json!({"kind": kind, "message": error.to_string()})
        );
    }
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
        freshness: Default::default(),
        velocity: None,
        avatars: Some(Default::default()),
        worklogs: None,
        kpi: Default::default(),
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
            freshness: Default::default(),
            velocity: None,
            avatars: Some(Default::default()),
            worklogs: None,
            kpi: Default::default(),
            scope: s,
            as_of: Utc::now(),
            minute_precision: false,
            issues: vec![],
        });
    }
    assert_eq!(cache.snapshots.len(), 2);
    assert_eq!(cache.snapshots[0].scope.sprint.as_ref().unwrap().id, 1);
    cache.snapshots[0].kpi.draft = Some(crate::application::kpi::Inputs {
        assigned: Some(12),
        ..Default::default()
    });
    let mut next_scope = scope();
    next_scope.sprint.as_mut().unwrap().id = 1;
    cache.update(Snapshot {
        freshness: Default::default(),
        velocity: None,
        avatars: Some(Default::default()),
        worklogs: None,
        kpi: Default::default(),
        scope: next_scope,
        as_of: Utc::now(),
        minute_precision: false,
        issues: vec![],
    });
    let card = cache.snapshots[0].scorecard().unwrap();
    assert!(card.needs_review);
    assert_eq!(card.inputs.assigned, Some(12));
    assert!(cache.snapshots[1].kpi.draft.is_none());
}

#[test]
fn comment_mentions_preserve_text_and_only_expose_display_ranges() {
    let mut item = convert::issue(&issue()).unwrap();
    item.history = Some(vec![]);
    let mention = json!({"type":"mention","attrs":{"id":"private-id","text":"@Alex Kim"}});
    item.comments = Some(convert::notes(vec![
        json!({"id":"41","created":"2026-12-21T09:00:00Z","author":{"accountId":"private-id"},"body":"Question"}),
        json!({"id":"42","created":"2026-12-21T09:01:00Z","body":{"type":"doc","content":[
            {"type":"paragraph","content":[{"type":"text","text":"  🙂 "},mention,{"type":"text","text":" @Alex Kim"}]},
            {"type":"blockquote","content":[{"type":"paragraph","content":[
                {"type":"text","text":"Earlier"},{"type":"hardBreak"},mention
            ]}]}
        ]}}),
        json!({"id":"43","created":"2026-12-21T09:02:00Z","parentId":41,"body":"a@b.test"})
    ]).unwrap());
    let analysis = analyze(Snapshot {
        freshness: Default::default(),
        velocity: None,
        avatars: Some(Default::default()),
        worklogs: None,
        kpi: Default::default(),
        scope: scope(),
        as_of: "2026-12-22T00:00:00Z".parse().unwrap(),
        minute_precision: false,
        issues: vec![item],
    })
    .unwrap();
    let data = serde_json::to_value(crate::presentation::Dashboard::from(analysis.report)).unwrap();
    let notes = &data["tickets"][0]["comments"];
    assert_eq!(
        notes[1]["text"],
        "🙂 @Alex Kim @Alex Kim\n> Earlier\n> @Alex Kim"
    );
    assert_eq!(notes[1]["mentions"], json!([[3, 12], [35, 44]]));
    assert!(notes[1].get("reply").is_none());
    assert!(notes[2].get("mentions").is_none());
    assert_eq!(notes[2]["reply"], json!({"id":"41","inferred":false}));
    assert!(!notes.to_string().contains("private-id"));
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
        freshness: Default::default(),
        velocity: None,
        avatars: Some(Default::default()),
        worklogs: None,
        kpi: Default::default(),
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

#[tokio::test]
async fn incremental_refresh_downloads_only_two_revisions_and_detects_removal() {
    let server = MockServer::start().await;
    let client = fixture(&server);
    let now = Utc::now();
    let mut rows: Vec<_> = (1..=33)
        .map(|i| {
            let mut row = issue();
            row["id"] = json!(i.to_string());
            row["key"] = json!(format!("WEB-{i}"));
            row["fields"]["updated"] = json!("2026-12-19T08:00:00Z");
            row["fields"]["issuelinks"] = json!([]);
            row
        })
        .collect();
    let mut saved = Snapshot {
        scope: scope(),
        as_of: now,
        minute_precision: false,
        velocity: None,
        worklogs: None,
        kpi: Default::default(),
        avatars: Some(Default::default()),
        freshness: crate::application::workspace::Freshness {
            reconciled: Some(now),
            ..Default::default()
        },
        issues: rows
            .iter()
            .map(|raw| {
                let mut item = convert::issue(raw).unwrap();
                item.history = Some(vec![]);
                item.comments = Some(vec![]);
                item
            })
            .collect(),
    };
    for id in [1, 2] {
        rows[id - 1]["fields"]["updated"] = json!("2026-12-20T08:00:00Z");
        rows[id - 1]["fields"]["summary"] = json!("Edited in Jira");
        for (suffix, field) in [("changelog", "values"), ("comment", "comments")] {
            Mock::given(path(format!("/issue/{id}/{suffix}")))
                .respond_with(answer(json!({"total":0,(field):[]})))
                .expect(1)
                .mount(&server)
                .await;
        }
    }
    Mock::given(path("/field"))
        .respond_with(answer(json!([])))
        .expect(1)
        .mount(&server)
        .await;
    Mock::given(path("/search/jql"))
        .and(query_param("fields", "assignee,updated"))
        .respond_with(answer(json!({"isLast":true,"issues":rows})))
        .expect(2)
        .mount(&server)
        .await;
    Mock::given(path("/search/jql"))
        .and(query_param(
            "jql",
            "project = 101 AND assignee = currentUser() AND sprint = 7 AND key in (WEB-1,WEB-2)",
        ))
        .respond_with(answer(json!({"isLast":true,"issues":&rows[..2]})))
        .expect(1)
        .mount(&server)
        .await;
    assert!(client.refresh(&mut saved, Refresh::Check).await.unwrap());
    assert_eq!(saved.issues.len(), 33);
    assert_eq!(
        saved
            .issues
            .iter()
            .filter(|i| i.title == "Edited in Jira")
            .count(),
        2
    );
    assert!(!client.refresh(&mut saved, Refresh::Check).await.unwrap());
    assert_eq!(saved.freshness.reconciled, Some(now));
    assert_eq!(server.received_requests().await.unwrap().len(), 8);
    server.verify().await;
    server.reset().await;
    Mock::given(path("/search/jql"))
        .and(query_param("fields", "assignee,updated"))
        .respond_with(answer(json!({"isLast":true,"issues":&rows[1..]})))
        .expect(1)
        .mount(&server)
        .await;
    assert!(client.refresh(&mut saved, Refresh::Check).await.unwrap());
    assert_eq!(saved.issues.len(), 32);
    assert!(!saved.issues.iter().any(|i| i.key == "WEB-1"));
}

#[tokio::test]
async fn opening_missing_details_reuses_saved_history_and_only_reads_comments_once() {
    let server = MockServer::start().await;
    let client = fixture(&server);
    let mut raw = issue();
    raw["fields"]["updated"] = json!("2026-12-23T08:00:00Z");
    raw["fields"]["issuelinks"] = json!([]);
    raw["fields"]["comment"] = json!({"total":1});
    Mock::given(path("/field"))
        .respond_with(answer(json!([])))
        .expect(1)
        .mount(&server)
        .await;
    Mock::given(path("/search/jql"))
        .respond_with(answer(json!({"isLast":true,"issues":[raw]})))
        .expect(3)
        .mount(&server)
        .await;
    Mock::given(path("/issue/10/changelog"))
        .respond_with(answer(json!({"total":0,"values":[]})))
        .expect(1)
        .mount(&server)
        .await;
    Mock::given(path("/issue/10/comment")).respond_with(answer(json!({"total":1,"comments":[{"id":"81","body":"Visible note","created":"2026-12-19T08:00:00Z"}]}))).expect(1).mount(&server).await;
    let mut saved = client.initial(scope(), &[], |_, _| {}).await.unwrap();
    assert_eq!(saved.issues[0].deferred_comments, Some(1));
    assert!(
        saved.issues[0].details.is_none()
            && saved.worklogs.is_none()
            && saved.kpi.observed.is_none()
    );
    let mut project = saved.clone();
    project.scope.sprint = None;
    let open = || Refresh::Ticket("WEB-1".into());
    assert!(client.refresh(&mut saved, open()).await.unwrap());
    assert!(saved.issues[0].details.is_some());
    let mut restored: Snapshot =
        serde_json::from_slice(&serde_json::to_vec(&saved).unwrap()).unwrap();
    assert_eq!(restored.issues[0].comments.as_ref().unwrap()[0].id, "81");
    assert!(!client.refresh(&mut restored, open()).await.unwrap());
    let selection = project.scope.clone();
    let mut cache = Cache {
        site: client.auth.site.clone(),
        account_id: client.account_id.clone(),
        snapshots: vec![project, restored],
    };
    cache.snapshots[0].issues[0].source_id = Some(99);
    assert!(!cache.share_details(&selection));
    cache.snapshots[0].issues[0].source_id = Some(10);
    assert!(cache.share_details(&selection));
    assert!(cache.snapshots[0].issues[0].details.is_some());
    assert_eq!(cache.snapshots[0].issues[0].deferred_comments, None);
    assert!(!cache.share_details(&selection));
}
