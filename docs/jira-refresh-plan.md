# Trackit refresh plan

**Goal** — Load the data needed for the current view, save it once, and reuse it everywhere the signed-in user is allowed to see it. Keep the last successful view usable during a refresh.

## What the user will see

| Situation | Trackit behavior |
| --- | --- |
| First opening of a page or ticket | Show known fields immediately. Show Atlaskit skeletons only for missing sections while loading them. |
| Return to a page or reopen a ticket | Show saved data immediately, including after an app restart. Reuse a recent check or a request already running. |
| Jira changes while Trackit is open | Check visible data every 60 seconds. Replace affected values together without clearing search, filters, selection, or scroll position. |
| Return from another app | Validate visible data once, combining duplicate focus events and any overlapping scheduled check. |
| Minimized, editing KPI inputs, or managing settings | Pause automatic checks. Catch up when active again. |
| Offline or refresh fails | Keep saved data with its last successful check time. Offer retry. Show unavailable sections explicitly when no data exists. |
| Manual refresh | Bypass freshness limits for the selected scope. Preserve the existing full refresh option, including rereading histories and comments. |
| Automatic refresh disabled | No automatic Jira requests. Offer an explicit load or refresh for missing data. |

Use “Checked 1 minute ago” for a successful validation. Keep the report observation time separate. Show a quiet “Syncing…” after two seconds and keep failures visible. A cached empty result is different from a section that has never loaded.

## Delivery order

### 1. Stop redundant requests first

- Measure startup, page changes, ticket reopen, request counts, queue time, network time, local analysis, and storage time with synthetic projects. Collect timings and counts only. Keep credentials, issue content, and personal identifiers out of logs.
- In `useAutoRefresh.ts` and `useWorkspace.ts`, replace the per-path refresh key and immediate eviction with a shared query per connected account, project, and optional sprint. Keep one visible-scope timer. Routes declare the resources they need. Visiting Worklog, KPI Center, or Node view no longer forces a full reconciliation.
- Share ticket requests between `useReportView.ts` and Node view. A successful validation in the past 60 seconds can satisfy another open for the same revision and fields. Force a check on explicit refresh. Coalesce overlapping requests, including ticket reads already covered by a scope check.
- Retain the current encrypted snapshot format for this step. Preserve offline mode, authentication errors, automatic retry, and the existing account and project switching protections.

**Exit check** — Switching between fully loaded pages within the freshness window starts zero extra Jira requests. A first visit to a missing feature can still load that feature.

### 2. Share saved data across views

- Keep the durable cache in Rust. Use the existing encrypted SQLite store in `infrastructure/storage.rs`. React Query holds the current display data. Do not create separate persistent caches for each page.
- Identify a ticket by site, signed-in account, and stable Jira issue ID. Keep its current key for display. Store project and sprint membership separately. Reuse matching ticket revisions across views without replacing a closed sprint's historical inputs with today's values.
- Track which sections are available, complete, and last validated for each revision. Separate core fields, details, history, comments, attachment metadata, links, and worklogs. Keep team aggregates, sprint dates, and local capacity or KPI overrides scoped to the relevant sprint.
- Read existing snapshots without a reset. Treat unknown sections as missing and migrate them on a successful read. Preserve locally saved corrections. Keep the previous valid data if migration fails. Clear memory and persisted data on disconnect.
- Start with the current encrypted storage layout. Measure the cost of reading and writing the whole workspace before deciding whether to split it into smaller encrypted records.

**Exit check** — Reopening Trackit restores previously loaded tickets offline. Switching accounts cannot expose earlier data. A partial ticket response cannot overwrite a complete section.

### 3. Load only what the view needs

| View | Required inputs |
| --- | --- |
| Overview counts and ticket table | Personal membership, current fields, and required status histories for displayed time totals. Load comment counts separately from full discussion where available. |
| Burndown, Burnup, cumulative flow, Control, Created vs. Resolved, Sprint report and Aging WIP | Relevant ticket fields, ordered status visits, and sprint window. Fetch only inputs missing from the shared cache. |
| Ticket dialog | Reuse the title, status, and cached details immediately. Load missing formatted description, people, estimates, time tracking, attachment metadata, links, history, and comments. |
| Pending review | Complete ordered visits and full visible conversation from every author, including later corrections. Keep evidence IDs and avoid final classification from partial pages. |
| Node view | Reuse the selected ticket. Load missing linked context on expansion. A link alone never adds a ticket to personal totals. |
| Worklog | Relevant worklog entries and time zone. Include edited, backdated, and removed entries. |
| Velocity | Story estimates and completion evidence for the sprint, including unassigned Stories and those assigned to others. Reuse saved sprint totals for comparisons. |
| Workload and KPI Center | Required team aggregates, anonymous sub-task estimates, sprint dates, capacity, relevant personal histories and worklogs. Preserve existing calculation rules and overrides. |

Split the current all-in-one `read_scope` and `snapshot_view` work into reusable reads and local calculations. Load the active selection first. Other saved sprints need only picker metadata and any totals used by the visible report. Keep typed Tauri responses and runtime validation in the frontend. Do not silently substitute zero for missing sources.

**Exit check** — Opening an uncached ticket from Aging WIP and reopening it from the Control chart uses one saved revision. Opening Worklog does not download unrelated Story histories.

### 4. Detect changes and refresh affected results

1. Compare a lightweight list of scoped IDs, update timestamps, and sprint metadata with the last complete check. Compare membership as well as timestamps to catch additions, removals, and reassignment.
2. Reuse unchanged complete sections. Fetch changed or missing sections and compare their contents. A change timestamp alone does not identify which fields changed. Recheck independent data such as team work, worklogs, links, and sprint dates on their own schedule.
3. Validate active data every minute. Reconcile independent sources for the selected scope every 15 minutes while active, including changes missed by ticket timestamps. Keep a separate last-reconciled time so frequent ticket edits cannot indefinitely postpone this check. Validate stale inactive data on next use.
4. Calculate affected results in Rust at a common observation time. Start with the existing full local calculation when the dependency is uncertain. Optimize individual calculations only after comparing results against the full calculation.
5. Save and publish a consistent revision. Never treat a failed or partial page as proof of deletion. On confirmed loss of access, remove restricted content from the view and cache. Preserve the last valid result for transient failures and label stale sections.

| Changed input | Results to revisit |
| --- | --- |
| Status, creation, completion, or reopening | Counts, timeline, duration totals, flow and delivery reports, WIP, Pending visits, and applicable KPI inputs |
| Assignment, membership, issue type, or sprint window | Scope membership and all results that use the affected tickets or dates |
| Comment edit, addition, or deletion | Discussion, comment counts, and affected Pending evidence, including earlier visits |
| Description or attachment metadata alone | Ticket details |
| Story estimate or completion evidence | Velocity and affected sprint summaries |
| Sub-task estimate, assignment, or capacity | Anonymous workload and applicable estimate-based results |
| Worklog change | Worklog, time tracking, and applicable KPIs |
| Linked issue change | Linked work, Node view, and any dependent evidence |
| Time passing | Advance ongoing elapsed time and WIP thresholds locally, including nights and weekends. Keep closed sprint cutoffs fixed. |

**Exit check** — With 33 tickets and two changed revisions, a normal check only reloads the necessary ticket sections for those two, plus any separately due sources. A description-only change does not cause a team refresh.

### 5. Keep updates safe and verify performance

- In `commands.rs`, deduplicate work before it enters the existing connection queue. If measurements show queue delays, use bounded parallel reads and short serialized commits. Reject late results from an old session or superseded revision. A background update must never overwrite a newer manual refresh or local edit.
- Keep Jira read-only. Handle network failures, rate limits, expired sign-in, partial pagination, and reconnects explicitly. Do not retry authentication failures in a tight loop.
- Add deterministic Rust tests for migration, revision reuse, changed and removed records, incomplete evidence, independent team updates, and equality with full calculations. Add React tests with controlled time and delayed responses for navigation, focus, manual mode, stale results, skeletons, and preserved UI state.
- Measure the 95th percentile for warm navigation and opening a cached ticket on the same Windows machine before and after the work. Target under 100 ms to show cached content. Report cold loads and Jira latency separately.
- Run Biome, TypeScript, frontend and Rust tests, then verify the Windows app in both themes and offline. Update the settings copy and README. Build and verify only the root `Trackit.exe` when delivering the implementation.

**Release gate** — No duplicate fetches for the same resource, no cross-account data, no lost edits, and the same report results as a full refresh using identical data and observation time.
