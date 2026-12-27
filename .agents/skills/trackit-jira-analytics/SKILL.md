---
name: trackit-jira-analytics
description: Implement or review Trackit ticket eligibility, status history reconstruction, elapsed hours, and evidence-based Pending categories. Use when changes could affect personal metrics or their explanation.
---

# Trackit Jira analytics

Use the product commitments in [AGENTS.md](../../../AGENTS.md). Keep the recorded Jira events, computed intervals, and inferred reasons distinguishable.

## Establish scope

Resolve the signed-in user by stable identity. Apply the selected project or sprint and the agreed ownership rule. Keep eligible issue IDs separate from linked context. Count an eligible issue once even if it also appears through several links. Where handoffs change assignees, surface any unresolved ownership rule before calculating personal totals.

## Reconstruct the timeline

1. Collect the available status changes across pages. Deduplicate by source event identity, preserve distinct changes at the same instant, and use reliable source ordering to break ties.
2. Compare timestamps as instants. Use the creation time and initial status only when supported by the history. Flag gaps, contradictory transitions, or ambiguous ordering instead of inventing missing durations.
3. Record each visit from entry up to its next exit. Close an open visit at the report's observation time for calculation and mark it as ongoing. Preserve the transition into Done as the completion event. Retain any later reopenings in the history.
4. Sum unrounded durations by status before converting to display hours. For a complete history, verify that consecutive visits cover the measured interval without overlap.

## Explain each Pending event

Read the full available discussion once per ticket. Include all authors and every paginated comment. Associate each relevant post with its specific Pending visit using chronology and explicit references. Include comments before entry and clear follow-ups after exit. Reconcile corrections, retractions and fixes. Keep all posts available at their original timestamps. A nearby comment or linked blocker alone does not establish cause. Retain the source comment IDs, timestamps, and supporting text so the user can check an explanation.

| Category | Supporting evidence |
| --- | --- |
| Bug | A described failure against expected behavior or an acceptance criterion. |
| Clarification | A request to explain existing behavior, reproduction steps, or a test setup. |
| Business question | A product decision or missing business rule is needed. |
| Uncategorized | Evidence is missing, ambiguous, conflicting, or outside the fixed categories. |

Keep competing explanations visible when the evidence is inconclusive. Show the total number reviewed separately from the number cited. Treat the likely technical or product area as separate context. Do not infer who caused a defect or calculate a penalty from a status change.

## Check with synthetic cases

- QA reports a failed check. The developer identifies a backend blocker hours later. Expect one Bug, a backend indication, both comments cited and no personal penalty.
- An accidental Pending move is reversed immediately. A later correction explains only that visit. A separate Pending visit retains its own evidence.
- A ticket spends 90 minutes in QA, leaves, then spends another 45 minutes there. Expect two visits totaling 2.25 hours.
- A ticket enters review Friday at 16:00 UTC and leaves Monday at 09:00 UTC. Expect 65 hours.
- A linked backend ticket waits 20 hours. Its duration contributes zero to the frontend ticket's totals.
- The first Pending event asks for a business decision. A second has no relevant comments. Expect Business question followed by Uncategorized, with evidence attached only to the supported event.
