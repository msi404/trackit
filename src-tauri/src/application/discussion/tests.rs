use super::*;
use crate::domain::{Event, timeline};
use Reason::{
    AccidentalMove, Bug, BusinessQuestion, Clarification, DependencyBlocker, DeploymentDelay,
    MissingAccess, MissingTestData, TestEnvironment, Uncategorized,
};
use Status::*;
use jiff::SignedDuration as Duration;

fn time(minute: i64) -> Timestamp {
    Timestamp::UNIX_EPOCH + Duration::from_mins(minute)
}

fn evaluate(
    statuses: &[(i64, Status)],
    messages: &[(i64, &str, &str)],
    links: &[Link],
) -> BTreeMap<usize, PendingReview> {
    let history = timeline(
        statuses
            .iter()
            .map(|(t, s)| Event {
                at: time(*t),
                status: s.clone(),
            })
            .collect(),
        time(5000),
    )
    .unwrap();
    let comments = messages
        .iter()
        .enumerate()
        .map(|(i, (t, author, text))| Comment {
            id: i.to_string(),
            author: author.to_string(),
            at: time(*t),
            text: text.to_string(),
            mentions: vec![],
            reply: None,
        })
        .collect::<Vec<_>>();
    ConversationEngine.classify(&history.visits, &comments, links, time(5000))
}

fn review(messages: &[&str]) -> PendingReview {
    let notes = messages
        .iter()
        .enumerate()
        .map(|(i, &text)| (i as i64 * 35, "Reviewer", text))
        .collect::<Vec<_>>();
    evaluate(&[(0, Pending)], &notes, &[]).remove(&0).unwrap()
}

#[test]
fn a_linked_answer_is_visible_only_on_its_question_and_visit() {
    use crate::domain::Reply;
    let history = timeline(
        [InQa, Pending, InQa, Pending]
            .into_iter()
            .enumerate()
            .map(|(i, status)| Event {
                at: time(i as i64 * 10),
                status,
            })
            .collect(),
        time(60),
    )
    .unwrap();
    let note = |at, text: &str, reply| Comment {
        id: format!("c{at}"),
        at: time(at),
        author: "Tester".into(),
        text: text.into(),
        mentions: vec![],
        reply,
    };
    let reply = || Some(Reply::Parent("c9".into()));
    let comments = vec![
        note(
            9,
            "Should we allow editing old versions? We need a product decision.",
            None,
        ),
        note(11, "Thanks, I'll check.", reply()),
        note(12, "Is this the intended behavior?", reply()),
        note(
            13,
            "> This is the intended behavior.\nStill waiting.",
            reply(),
        ),
        note(14, "Yes, this is the intended behavior.", None),
        note(
            40,
            "Based on the latest story, yes, this is the intended behavior. I hope this answers your question.",
            reply(),
        ),
    ];
    let mut cases = ConversationEngine.classify(&history.visits, &comments, &[], time(60));
    assert!(follow_ups(&history.visits, &comments, &mut cases, time(30)).is_empty());
    let answers = follow_ups(&history.visits, &comments, &mut cases, time(60));
    assert_eq!(answers["c9"], "c40");
    assert_eq!(cases[&1].reason, BusinessQuestion);
    assert!(
        cases[&1]
            .sources
            .iter()
            .any(|s| s.comment_id == "c40" && s.signals.contains(&Answer))
    );
    assert!(
        !cases[&3]
            .sources
            .iter()
            .any(|s| s.signals.contains(&Answer))
    );
}

#[test]
fn only_current_done_on_the_ticket_marks_a_bug_resolved() {
    for (statuses, resolved) in [
        (vec![InQa, Pending], None),
        (vec![InQa, Pending, Development, InQa], None),
        (vec![InQa, Pending, Done], Some(time(20))),
        (vec![InQa, Pending, Done, Development], None),
        (vec![InQa, Pending, Done, InQa, Done], Some(time(40))),
    ] {
        let history = timeline(
            statuses
                .into_iter()
                .enumerate()
                .map(|(i, status)| Event {
                    at: time(i as i64 * 10),
                    status,
                })
                .collect(),
            time(60),
        )
        .unwrap();
        let mut cases = BTreeMap::from([(1, review(&["QA verification failed."]))]);
        follow_ups(&history.visits, &[], &mut cases, time(60));
        assert_eq!(cases[&1].reason, Bug);
        assert_eq!(cases[&1].resolved_at, resolved);
        assert_eq!(ids(&cases[&1]), ["0"]);
    }
}

#[test]
fn identifies_member_progress_and_qa_reports_without_requiring_pending() {
    for update in [
        "Part of the Frontend work is already covered under DEMO-1 and DEMO-2, including the API models.\nHowever, the catalog status and version history still need to be updated.",
        "Retested on DEV. Five sessions completed successfully. One check was inconclusive.\nThe reported issue is no longer reproducible following successful session renewal.\nQA Result: Passed on DEV.",
        "QA Result: Passed on DEV.",
        "The backend implementation is in progress.",
        "I have completed the API changes.",
        "The fix has shipped.",
        "تم إنجاز التعديلات وجاري العمل على الاختبار",
        "نتيجة الفحص: ناجحة",
    ] {
        assert!(is_status_update(update), "{update}");
    }
    for text in [
        "What is the status of this ticket?",
        "Are the changes ready for QA?",
        "Please confirm the work is done.",
        "If the work is complete, deploy it.",
        "The status field has the wrong value.",
        "> QA result: Passed\nThanks!",
        "```\nRetested on DEV\n```",
        "هل تم تحديث الحقل؟",
        "Thanks for the update.",
    ] {
        assert!(!is_status_update(text), "{text}");
    }
    let progress =
        "Part of the frontend work is already covered. The rest still needs to be updated.";
    assert_eq!(review(&[progress]).reason, Uncategorized);
    assert_eq!(
        review(&["QA verification failed.", "Retest passed."]).reason,
        Bug
    );
}

fn blocker(relation: &str) -> Link {
    Link {
        key: "API-17".into(),
        title: "[BE] Repair empty lookups".into(),
        relation: relation.into(),
        status_category: None,
        status: Some("Done".into()),
        kind: Default::default(),
        priority: None,
        assignee: None,
    }
}

fn ids(review: &PendingReview) -> Vec<&str> {
    review
        .sources
        .iter()
        .map(|s| s.comment_id.as_str())
        .collect()
}

#[test]
fn accidental_move_and_later_qa_failure_with_developer_reply_are_separate() {
    let cases = evaluate(
        &[
            (0, Development),
            (20, ReadyForQa),
            (21, Pending),
            (21, Development),
            (21, CodeReview),
            (30, ReadyForQa),
            (130, InQa),
            (200, Pending),
            (3000, ReadyForQa),
            (3050, InQa),
        ],
        &[
            (
                10,
                "Developer",
                "Waiting for the backend to deploy an unrelated change.",
            ),
            (
                21,
                "Developer",
                "I moved this from Ready for QA to Pending by mistake.",
            ),
            (
                207,
                "Tester",
                "QA verification failed on DEV. API-17 returns empty lists. Several defects have been raised and linked.",
            ),
            (
                217,
                "Developer",
                "The frontend changes are complete. QA confirmed that the empty lists occur when calling the APIs directly, which confirms the issue is on the backend side. No further frontend changes are required. This ticket will remain Pending until API-17 is resolved and deployed for retesting.",
            ),
            (2220, "Another tester", "Thanks for the update."),
            (3100, "Tester", "Ready to verify."),
        ],
        &[blocker("is blocked by")],
    );
    assert_eq!(cases.len(), 2);
    assert_eq!(cases[&2].reason, AccidentalMove);
    assert!(cases[&2].sources[0].signals.contains(&Correction));
    assert_eq!(ids(&cases[&2]), ["1"]);
    let second = &cases[&7];
    assert_eq!(second.reason, Bug);
    assert_eq!(second.area, Some(Area::Backend));
    assert_eq!(second.related_keys, ["API-17"]);
    assert_eq!(ids(second), ["2", "3"]);
    let summary = second.explanation.as_deref().unwrap();
    assert!(summary.contains("backend dependency"));
    assert!(summary.contains("rules out a frontend change"));
    assert!(
        second.sources[1]
            .signals
            .contains(&RuledOut(Area::Frontend))
    );
}

#[test]
fn reads_the_last_reply_in_long_threads_and_combines_expected_and_observed_results() {
    let mut discussion = vec!["Thanks for the update."; 120];
    discussion[2] = "Expected: logged out.";
    discussion[118] = "Actual: session still active.";
    discussion[119] = "Blocked by the backend.";
    let result = review(&discussion);
    assert_eq!(result.reason, Bug);
    assert_eq!(result.area, Some(Area::Backend));
    assert_eq!(ids(&result), ["2", "118", "119"]);
    assert_eq!(result.reviewed_count, 120);
}

#[test]
fn correction_after_exit_and_failure_in_next_visit_never_share_a_comment() {
    let cases = evaluate(
        &[
            (0, InQa),
            (20, Pending),
            (21, InQa),
            (150, Pending),
            (160, Done),
            (500, InQa),
            (501, Pending),
        ],
        &[
            (30, "Reviewer", "Moved it to Pending by mistake."),
            (145, "Tester", "QA verification failed."),
            (152, "Owner", "Waiting for the backend."),
            (165, "Another", "Please clarify the test setup."),
            (5050, "Future", "Bug found."),
        ],
        &[],
    );
    assert_eq!(ids(&cases[&1]), ["0"]);
    assert_eq!(cases[&1].reason, AccidentalMove);
    assert_eq!(ids(&cases[&3]), ["1", "2"]);
    assert_eq!(cases[&3].reason, Bug);
    assert!(cases[&6].sources.is_empty());
    assert_eq!(cases[&6].reason, Uncategorized);
    assert_eq!(cases[&6].reviewed_count, 4);
}

#[test]
fn a_specific_follow_up_can_explain_a_closed_visit_without_taking_over_the_next_one() {
    let cases = evaluate(
        &[(0, Pending), (50, Development), (400, InQa), (500, Pending)],
        &[
            (5, "Tester", "Bug found."),
            (
                250,
                "Developer",
                "After checking, the root cause is on the backend.",
            ),
            (470, "Product", "Which requirement is still in scope?"),
        ],
        &[],
    );
    assert_eq!(cases[&0].area, Some(Area::Backend));
    assert_eq!(ids(&cases[&0]), ["0", "1"]);
    assert_eq!(cases[&3].reason, BusinessQuestion);
    assert_eq!(ids(&cases[&3]), ["2"]);
}

#[test]
fn requires_a_referenced_incoming_blocker_and_never_guesses_from_a_link_alone() {
    for (relation, message, area, reason) in [
        (
            "is blocked by",
            "Waiting for api-17.",
            Some(Area::Backend),
            DependencyBlocker,
        ),
        ("is blocked by", "QA verification failed.", None, Bug),
        (
            "blocks",
            "Pending until API-17 is deployed.",
            None,
            DeploymentDelay,
        ),
        (
            "relates to",
            "Pending until API-17 is deployed.",
            None,
            DeploymentDelay,
        ),
        (
            "is blocked by",
            "Pending until API-170 is deployed.",
            None,
            DeploymentDelay,
        ),
        ("is blocked by", "See API-17.", None, Uncategorized),
    ] {
        let results = evaluate(
            &[(0, Pending)],
            &[(0, "Reviewer", message)],
            &[blocker(relation)],
        );
        assert_eq!(results[&0].area, area, "{relation} {message}");
        assert_eq!(results[&0].reason, reason, "{relation} {message}");
    }
}

#[test]
fn separates_personal_ownership_from_the_reported_area() {
    let discussed = review(&[
        "QA verification failed.",
        "It is a frontend issue.",
        "Not a frontend issue. The problem is on the backend.",
    ]);
    assert_eq!(discussed.reason, Bug);
    assert_eq!(discussed.area, Some(Area::Backend));
    let conflicting = review(&[
        "QA verification failed.",
        "It is a frontend issue.",
        "It is a backend issue.",
    ]);
    assert_eq!(conflicting.area, None);
    assert_eq!(conflicting.reason, Bug);
    assert_eq!(review(&["QA verification failed."]).area, None);
}

#[test]
fn retraction_is_different_from_a_fix_or_a_second_question() {
    for (discussion, reason) in [
        (
            vec!["Bug found.", "Not a defect. Working as designed."],
            Uncategorized,
        ),
        (
            vec!["Bug found.", "Not a bug. We need a product decision."],
            BusinessQuestion,
        ),
        (
            vec!["QA verification failed.", "Fixed. Retest passed."],
            Bug,
        ),
        (
            vec![
                "QA verification failed.",
                "Can you share the steps to reproduce?",
            ],
            Bug,
        ),
        (
            vec!["Please clarify the business rule. QA verification failed."],
            Uncategorized,
        ),
        (
            vec![
                "QA verification failed.",
                "Waiting for the business analyst.",
            ],
            Uncategorized,
        ),
        (
            vec!["Can you clarify this?", "We need a product decision."],
            BusinessQuestion,
        ),
    ] {
        let result = review(&discussion);
        assert_eq!(result.reason, reason, "{discussion:?}");
        assert_eq!(result.sources.len(), discussion.len(), "{discussion:?}");
    }
}

#[test]
fn recognizes_explicit_and_indirect_english_and_arabic() {
    for (text, reason) in [
        (
            "Please clarify which account to use for testing.",
            Clarification,
        ),
        ("يرجى توضيح كيفية إعادة الاختبار", Clarification),
        ("بحاجة لتوضيح خطوات الاختبار", Clarification),
        ("نحتاج قرار من محلل الأعمال", BusinessQuestion),
        ("هل يجب أن يكون الحقل إلزامي؟", BusinessQuestion),
        ("فشل الاختبار بسبب خطأ برمجي", Bug),
        ("Expected: logged out. Actual: session active.", Bug),
        ("QA verification failed.", Bug),
        ("Which requirement is still in scope?", BusinessQuestion),
        (
            "Should archived orders be visible to everyone?",
            BusinessQuestion,
        ),
        ("How do I test this?", Clarification),
        ("Customer details vanish as soon as I reload.", Bug),
        (
            "Could you show me how you reached this page?",
            Clarification,
        ),
        (
            "Can a customer cancel the order once shipped?",
            BusinessQuestion,
        ),
    ] {
        assert_eq!(review(&[text]).reason, reason, "{text}");
    }
}

#[test]
fn identifies_concrete_pending_reasons_and_cites_the_supporting_comment() {
    for (text, reason) in [
        (
            "Blocked on the backend. The endpoint has not shipped.",
            DependencyBlocker,
        ),
        ("Waiting for CS-112.", DependencyBlocker),
        ("بانتظار حل التذكرة", DependencyBlocker),
        ("The staging environment is down.", TestEnvironment),
        (
            "Waiting for the QA environment to be ready.",
            TestEnvironment,
        ),
        ("بيئة الاختبار لا تعمل", TestEnvironment),
        ("Could you grant me access to staging?", MissingAccess),
        (
            "Cannot login because credentials are missing.",
            MissingAccess,
        ),
        ("نحتاج صلاحيات", MissingAccess),
        ("لا أملك صلاحية", MissingAccess),
        ("Please provide test data.", MissingTestData),
        (
            "Testing failed because test data is missing.",
            MissingTestData,
        ),
        ("بيانات الاختبار غير متوفرة", MissingTestData),
        (
            "Waiting for the backend fix to be deployed.",
            DeploymentDelay,
        ),
        ("The fix has not been deployed yet.", DeploymentDelay),
        ("Deployment delayed until tomorrow.", DeploymentDelay),
        ("بانتظار النشر", DeploymentDelay),
        ("Moved to Pending by mistake.", AccidentalMove),
        ("Sorry, I moved it by mistake.", AccidentalMove),
        ("I mistakenly moved it to Pending.", AccidentalMove),
        ("تم تحويلها إلى Pending بالخطأ", AccidentalMove),
    ] {
        let result = review(&["Thanks.", text]);
        assert_eq!(result.reason, reason, "{text}");
        assert_eq!(ids(&result), ["1"], "{text}");
    }
}

#[test]
fn preserves_competing_blockers_and_specific_follow_ups() {
    let mixed = review(&["Test data is missing.", "We need access to staging."]);
    assert_eq!(mixed.reason, Uncategorized);
    assert_eq!(ids(&mixed), ["0", "1"]);
    let wait = review(&["Blocked by CS-42.", "Waiting for deployment."]);
    assert_eq!(wait.reason, DeploymentDelay);
    assert_eq!(ids(&wait), ["0", "1"]);
    assert_eq!(wait.sources[0].signals, BTreeSet::from([Blocker]));
    let failure = review(&["QA verification failed.", "Waiting for deployment."]);
    assert_eq!(failure.reason, Bug);
    assert_eq!(ids(&failure), ["0", "1"]);
    let corrected = review(&["Bug found.", "Not a defect. Test data is missing."]);
    assert_eq!(corrected.reason, MissingTestData);
    assert_eq!(ids(&corrected), ["0", "1"]);
}

#[test]
fn abstains_on_negation_routine_updates_and_inconclusive_evidence() {
    for text in [
        "Fixed. No bugs remain.",
        "Not a bug. Test is passing now.",
        "We are no longer blocked by CS-42.",
        "Waiting for an update.",
        "Was this moved to Pending by mistake?",
        "It was not moved by mistake.",
        "Removed the field by mistake.",
        "The response contains the wrong status.",
        "Access granted. Test data is available.",
        "We do not need test data.",
        "Deployment completed.",
        "The deployment delay was resolved.",
        "Maybe staging is down.",
        "Debug build uploaded.",
        "Did QA verification fail?",
        "If QA verification failed, please retry.",
        "No clarification required.",
        "Please retest when the server is up.",
        "The business rule is documented.",
        "The changes are saved and visible after refresh.",
        "The API works correctly.",
        "Thank you!",
        "لا يوجد خطأ برمجي",
        "Unrelated: QA verification failed.",
        "> QA verification failed.\nThanks for the clarification.",
        "We need to reschedule our call.",
        "[attachment]",
        "",
    ] {
        assert_eq!(review(&[text]).reason, Uncategorized, "{text}");
    }
}

#[test]
fn reads_the_key_in_a_smart_link_but_ignores_a_different_reference() {
    let cases = evaluate(
        &[(0, Pending)],
        &[
            (1, "QA", "Bug found. Unrelated: API-17."),
            (
                15,
                "Developer",
                "Pending until https://test.atlassian.net/browse/API-17?focusedCommentId=482 is deployed.",
            ),
        ],
        &[blocker("is blocked by")],
    );
    assert_eq!(cases[&0].area, Some(Area::Backend));
    assert_eq!(cases[&0].related_keys, ["API-17"]);
    let unrelated = evaluate(
        &[(0, Pending)],
        &[(3, "Owner", "Waiting on a release. Unrelated: API-17.")],
        &[blocker("is blocked by")],
    );
    assert!(unrelated[&0].area.is_none());
    assert!(unrelated[&0].related_keys.is_empty());
}

#[test]
fn does_not_treat_a_retest_or_a_negated_report_as_a_new_failure() {
    let result = review(&[
        "QA verification failed.",
        "Fixed. No defects remain. Retest passed.",
    ]);
    assert_eq!(result.reason, Bug);
    assert!(result.explanation.unwrap().contains("retest"));
    for text in [
        "No bug found.",
        "No further frontend changes required.",
        "A product decision was made.",
        "I worked on the frontend.",
        "Not a backend bug.",
    ] {
        assert_eq!(review(&[text]).reason, Uncategorized, "{text}");
    }
    let environment = review(&["Test environment is down."]);
    assert_eq!(environment.reason, TestEnvironment);
    assert_eq!(environment.area, Some(Area::TestEnvironment));
    let external = review(&["Blocked by the external vendor."]);
    assert_eq!(external.reason, DependencyBlocker);
    assert_eq!(external.area, Some(Area::External));
}

#[test]
fn a_header_and_return_explanation_can_span_multiple_lines() {
    let result = review(&["Bugs:\nThe counter is negative.\nMoving it to Pending."]);
    assert_eq!(result.reason, Bug);
}

#[test]
fn an_ambiguous_comment_stays_visible_without_becoming_a_new_reason() {
    let result = review(&[
        "QA verification failed.",
        "Thanks, I'll investigate.",
        "Retest passed.",
    ]);
    assert_eq!(result.reason, Bug);
    assert_eq!(ids(&result), ["0", "2"]);
    let silent = review(&["Okay.", "Thanks.", "[attachment]"]);
    assert!(silent.sources.is_empty());
    assert_eq!(silent.reason, Uncategorized);
}
#[test]
fn matching_results_alone_do_not_imply_a_defect() {
    let same = review(&["Expected: signed out.", "Actual result: signed out."]);
    assert_eq!(same.reason, Uncategorized);
    assert_eq!(
        review(&["Expected: signed out, Actual: signed out."]).reason,
        Uncategorized
    );
    assert_eq!(
        review(&["Expected: signed out, Actual: still active."]).reason,
        Bug
    );
    assert_eq!(
        review(&[
            "This is a frontend bug.",
            "Not a defect. Working as designed."
        ])
        .area,
        None
    );
}

#[test]
fn shorthand_in_a_late_reply_can_explain_the_area() {
    let late = review(&[
        "QA failed.",
        "No further FE changes are required. Waiting for the BE fix.",
    ]);
    assert_eq!(late.area, Some(Area::Backend));
    assert_eq!(late.reason, Bug);
    assert!(late.sources[1].signals.contains(&RuledOut(Area::Frontend)));
}
