//! A small, offline semantic fallback for indirect English phrasing.
//! Context, negation and the final decision stay in the conversation engine.
use crate::domain::Signal;
use model2vec_rs::model::StaticModel;
use std::sync::LazyLock;

use Signal::{Clarification, Decision, Failure};

// Synthetic examples describe intents, never real tickets. Neutral examples
// compete with all three positive classes so routine updates can win too.
const EXAMPLES: &[(Option<Signal>, &[&str])] = &[
    (
        Some(Failure),
        &[
            "After saving the form all my changes disappear",
            "The display goes blank when I click submit",
            "The app freezes every time I open the menu",
            "Users get an error when they try to log in",
            "The screen goes white instead of showing the order",
            "The new settings are lost as soon as I reload",
            "The list is empty even though data exists",
            "The total shown is wrong and does not match the invoice",
            "Testing failed because duplicate rows are created",
            "The checkout button does nothing when pressed",
            "I am getting the wrong results on every attempt",
            "The request times out every time we try",
            "The server sends the wrong value in the response",
            "Attempting to edit an item crashes the application",
            "I lost my edits on page refresh",
            "The screen stays blank after pressing the button",
            "When I reload the page the values disappear",
            "The order history is empty after applying a filter",
        ],
    ),
    (
        Some(Decision),
        &[
            "Should archived records be included in the default report",
            "Which roles should be allowed to edit a payment",
            "Do we allow customers to cancel after delivery",
            "Is this field mandatory or optional for guests",
            "We need a decision from product before continuing",
            "Waiting on business approval of the refund policy",
            "There is no requirement covering this situation",
            "We have to agree on the expected behavior",
            "What is the business rule for eligibility",
            "Can the product owner confirm which option to implement",
            "The acceptance criteria leave this scenario undefined",
            "Who should be eligible for a discount",
            "Do we charge tax on international orders",
        ],
    ),
    (
        Some(Clarification),
        &[
            "Can someone walk me through how to reproduce this",
            "Which account can I use to test this feature",
            "I need the steps to verify this change",
            "How can we reach this screen in the test environment",
            "Please explain what this existing setting means",
            "Could you share the test data and setup instructions",
            "Where can I find the documentation for this test",
            "Can you give an example of the input you used",
            "Which browser and device were you using",
            "Would you provide a recording of the steps",
            "I need more information to understand the current behavior",
            "How do I enable the feature flag for testing",
            "Could you show me which page you opened",
            "Can you tell me the exact procedure you followed",
        ],
    ),
    (
        None,
        &[
            "I have completed the changes and opened a pull request",
            "Ready to test please proceed with verification",
            "The acceptance criteria have been updated",
            "The validation message is shown as expected",
            "The user can save changes and reopen the page",
            "All the records are visible when I refresh the list",
            "This feature is working correctly",
            "The backend will be deployed later",
            "Waiting for the release to be deployed",
            "The issue has been fixed and retested successfully",
            "No errors or unexpected behavior observed",
            "The new account is ready to use for testing",
            "Please test the checkout button",
            "I sent you the example and the screenshots",
            "Use the staging environment to test this",
            "Let's discuss this in the next meeting",
            "Could you take another look at this ticket",
            "Thanks for the quick response",
            "We will come back to this later",
            "The specification says this field is optional",
            "All the steps are documented above",
            "What is the status of this task",
            "Please retry after the server is updated",
            "Click the button to open the page",
            "The table is empty by design until you set a filter",
            "Users can log in and select a different order",
            "The feature is now available for all customers",
        ],
    ),
];

struct Index {
    model: StaticModel,
    classes: Vec<(Option<Signal>, Vec<Vec<f32>>)>,
}

static INDEX: LazyLock<Option<Index>> = LazyLock::new(|| {
    let model = StaticModel::from_bytes(
        include_bytes!("../../../model/tokenizer.json"),
        include_bytes!("../../../model/potion-int8.safetensors"),
        include_bytes!("../../../model/config.json"),
        Some(true),
    )
    .map_err(|_| tracing::warn!("Local text model unavailable, using explicit evidence only"))
    .ok()?;
    let classes = EXAMPLES
        .iter()
        .map(|(signal, examples)| {
            (
                *signal,
                examples
                    .iter()
                    .map(|text| model.encode_single(text))
                    .collect(),
            )
        })
        .collect();
    Some(Index { model, classes })
});

// All embeddings are unit length. Average two neighbors to reduce the
// influence of a single coincidental match. Similarity is not probability.
fn score(query: &[f32], examples: &[Vec<f32>]) -> f32 {
    let (mut best, mut second) = (0.0_f32, 0.0_f32);
    for example in examples {
        let similarity = query.iter().zip(example).map(|(a, b)| a * b).sum::<f32>();
        second = second.max(similarity.min(best));
        best = best.max(similarity);
    }
    (best + second) / 2.0
}

// Retrieve examples for review only. No matches feed the Pending classifier.
pub(crate) fn related_questions(query: &str, candidates: &[String]) -> Vec<usize> {
    let Some(index) = INDEX.as_ref() else {
        return Vec::new();
    };
    let query = index.model.encode_single(query);
    let mut hits = candidates
        .iter()
        .enumerate()
        .filter_map(|(i, text)| {
            let vector = index.model.encode_single(text);
            let similarity: f32 = query.iter().zip(vector).map(|(a, b)| a * b).sum();
            (similarity >= 0.45).then_some((i, similarity))
        })
        .collect::<Vec<_>>();
    hits.sort_by(|a, b| b.1.total_cmp(&a.1));
    hits.into_iter().take(3).map(|(i, _)| i).collect()
}

pub(super) fn infer(sentence: &str, request: bool) -> Option<Signal> {
    if sentence
        .split_whitespace()
        .filter(|word| word.is_ascii())
        .take(4)
        .count()
        < 4
    {
        return None;
    }
    let index = INDEX.as_ref()?;
    let vector = index.model.encode_single(sentence);
    let mut scores = index
        .classes
        .iter()
        .map(|(signal, examples)| (*signal, score(&vector, examples)))
        .collect::<Vec<_>>();
    scores.sort_by(|a, b| b.1.total_cmp(&a.1));
    let (signal, best) = scores[0];
    if best < 0.47 || best - scores[1].1 < 0.11 {
        return None;
    }
    match signal {
        Some(Decision | Clarification) if request => signal,
        Some(Failure) if !request => signal,
        _ => None,
    }
}
#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn embedded_model_handles_indirect_english_and_abstains_on_routine_updates() {
        assert!(INDEX.is_some());
        for (text, request, expected) in [
            (
                "pressing save leaves me with a blank screen",
                false,
                Some(Failure),
            ),
            (
                "customer details vanish as soon as i reload",
                false,
                Some(Failure),
            ),
            (
                "can a customer cancel the order once shipped",
                true,
                Some(Decision),
            ),
            (
                "could you show me how you reached this page",
                true,
                Some(Clarification),
            ),
            (
                "the changes are saved and visible after refresh",
                false,
                None,
            ),
            ("all records show correctly on the new page", false, None),
            (
                "the frontend changes are complete and merged into develop",
                false,
                None,
            ),
            ("please retry when the server is updated", true, None),
            ("ready for verification", false, None),
        ] {
            assert_eq!(infer(text, request), expected, "{text}");
        }
    }
}
