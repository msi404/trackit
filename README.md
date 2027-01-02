# Trackit

Trackit is a Windows desktop app for reviewing elapsed time on your own Jira Cloud tickets. All Jira calls are reads. You can open saved snapshots offline and refresh a selected scope after connecting.

Preview the sample workspace in the [light theme](docs/previews/overview.png) or [dark theme](docs/previews/dark.png), or explore the [ticket dialog](docs/previews/history.png) and [Node view](docs/previews/ticket-tree.png).

## Install Trackit on Windows

Run **Trackit-Setup.exe** on a 64-bit Windows PC (x64). Choose the destination folder and select **Install**. The wizard adds Trackit to the current user's Start menu. On the last page you can create a desktop shortcut and launch Trackit. Setup needs internet access if it has to install Microsoft Edge WebView2.

Each person connects their own Jira account. To remove a saved connection and snapshots, use **Jira settings → Disconnect and remove local data** before uninstalling Trackit in **Settings → Apps → Installed apps**.

### Build an installer to share

On an x64 Windows build machine with the [build prerequisites](#run-from-source), double-click **Build Installer.cmd**. Wait for the success message, then share only **Trackit-Setup.exe** from this folder. The versioned copy is in `src-tauri/target/release/bundle/nsis/`. The first build downloads the packaging tools and WebView2 bootstrapper.

For a local test build, run `& ".\Build Trackit.cmd" test` in PowerShell with Trackit closed. This creates both **Trackit.exe** and **Trackit-Setup.exe**. The build creates or reuses a self-signed **Trackit Local Test** certificate in the current user's Personal store with a non-exportable private key. It leaves Windows trust settings unchanged. Windows can still warn about the publisher.

The default build is unsigned. For wider distribution, configure [Windows code signing](https://v2.tauri.app/distribute/sign/windows/) before building.

## Open the portable Windows app

Double-click **Trackit.exe** in this folder. If Windows hides file extensions, choose **Trackit** with type **Application**. If the build includes `WebView2Loader.dll`, keep it beside the executable. This copy runs without a terminal or a development server.

A fresh checkout contains only the source. Install the [build prerequisites](#run-from-source), then double-click **Build Trackit.cmd**. It installs missing dependencies and builds **Trackit.exe** in this folder without creating an installer. The first build needs internet access and can take several minutes. Close Trackit before rebuilding.

## Explore About

Choose **About** in the top bar before or after signing in. The [About page](docs/previews/about.png) works offline. Its six tabs cover the workspace, time and scope, Pending reasons, local AI, KPI Center and privacy.

In **Local AI**, check whether the optional story tools are on and learn how the built-in Pending model works independently. In **KPI Center**, practice excluding and restoring one return without changing a saved score.

Under **How it works**, compare **No visit to Pending** with **An indirect failure**. Both use the same comment. Only the second ticket needs a reason for a Pending visit. The fictional examples cover all ten reasons. A Rust test checks their results and citations against the classifier. Under **Time & scope**, try the weekend conversion without changing workspace settings.

## Connect your personal Jira Cloud account

1. Choose **Connect Jira**. Confirm the site name, such as `your-team.atlassian.net`. A clean installation opens the connection screen directly.
2. Open [Atlassian API tokens](https://id.atlassian.com/manage-profile/security/api-tokens). Choose **Create API token with scopes**, select Jira, and grant only `read:jira-work` and `read:jira-user`. Follow [Atlassian's token instructions](https://support.atlassian.com/atlassian-account/docs/manage-api-tokens-for-your-atlassian-account/). Your organization may restrict token use.
3. In Trackit, select **Continue with Windows**. In the native Windows prompt, enter your Atlassian account email in **User name** and paste the token into **Password**. Never enter an account password or share a token in chat.
4. Choose a project and an active sprint with assigned tickets, or select the entire project. On first connection from an imported snapshot, Trackit refreshes that scope. Use **+** for additional scopes. The timestamp shows when the current snapshot was built.

Trackit opens the saved selection first. When connected, it checks the selected project or sprint once a minute while visible and on return to the window. Switching pages reuses a recent check or one already running. **Checked** shows the last successful check. **Syncing** appears only for longer requests. Checks pause while you edit KPI inputs or manage Jira settings.

The first import reads assigned tickets and status histories. It reads the full visible discussion for tickets that have visited Pending. Where Jira supplies a comment count, other discussions can wait until you open the ticket. The dialog shows available fields immediately and fills in missing sections. Trackit saves those details in its encrypted workspace for other views and future sessions.

Automatic checks compare ticket membership, issue IDs, update times and sprint dates. Trackit reloads changed tickets and updates reports from saved evidence. Worklog, Node view, Velocity and the shared Workload and KPI inputs load on demand. Previously used sources are also checked in the background on a separate 15-minute cycle. Existing capacity overrides and KPI corrections are retained.

With automatic refresh enabled, Trackit rechecks saved discussions in the active selection every 15 minutes and on ticket reads. A change in group or role can hide comments even when the ticket's update time stays the same. When a read shows lost access, Trackit removes the affected discussion from older saved selections as well. Offline or with automatic refresh off, saved discussions may reflect older permissions.

If Jira is unavailable, the last saved snapshot stays visible. **Retry now** reuses your existing connection. Automatic checks retry after 30 seconds following a network failure and resume when connectivity returns. **Reconnect** is reserved for missing or rejected credentials.

Choose **Jira settings → Refresh automatically from Jira** to turn automatic checks off or on. **Refresh from Jira** forces a full read of the selection, including histories and comments. Use it to load missing sections when automatic checks are off.

The sprint menu shows the last state reported by Jira for each saved sprint. **KPI Center** shows its start, planned end, actual close when available, and the team's Done sub-task count. A planned end date alone never marks a sprint closed. Older snapshots show **Unknown** until Jira supplies the state. The project-wide view has no sprint status.

### Worklog

Open **Worklog** for your positive time entries on tickets currently assigned to you in the selected project or sprint. Refresh from Jira once if your saved snapshot predates this feature.

- **Work started** is the start time entered for the work. **Logged at** is when Jira recorded the entry. Later edits show an **Updated** timestamp. **Time spent** is the duration you logged.
- **By day** opens first. Each bar fills at seven hours and **Today** follows your Jira profile time zone. **By ticket** compares Jira's total time logged by all contributors across all dates with the original estimate. Orange shows time over the estimate. **Your time**, the entries and the summary include only your work in the selected period. Missing or zero estimates have no progress bar.
- Expand a day or ticket to see its entries. In **Entries**, search by ticket key, summary or worklog ID and sort by logging time, start time or duration.
- A dated sprint includes work started within its window, including weekends and work entered after the sprint closed. Project views cover all work starts through the snapshot time. Days use your Jira profile time zone, with UTC clearly marked if unavailable.
- A warning lists tickets Jira could not return worklogs for. The encrypted snapshot stores entry IDs, ticket keys, timestamps and durations. Worklog descriptions are omitted.

### Overview reports

Open **Overview**. Your summary, selected report and tickets share one page. Choose a report from the list or use the report menu in compact windows. The ticket table filters apply only to the table. In Aging WIP, select a ticket row or its key to open the details and history.

- **Burndown** and **Burnup** track ticket counts. New tickets enter scope at creation and reopened tickets return to remaining work. **Cumulative flow** shows the number in each status. Use **Show full sprint** to include any empty time before the first ticket.
- **Scope chart** counts your tasks, stories and subtasks first added after sprint start. The dashed guideline stays at zero for unchanged scope. The solid line rises once per new ticket, excluding bugs and user feedback. The chart uses Jira's Sprint field history through the snapshot or actual close. A subtask can inherit the sprint from a parent, which only counts separately if it qualifies on its own. **Show additions** lists entry dates and marks dates inferred from creation or parent history. **Show full sprint** includes the initial period at zero.

When a current member was created after the active sprint started, it must have joined during that sprint. If the entry date is missing, the chart uses creation as the earliest possible date and labels it. Older tickets with missing history stay out of the count. With automatic refresh enabled, opening the chart checks Jira for missing history.
- **Created vs. resolved** plots cumulative creations and final completions in the period. **Control chart** measures cycle time from the first active status (using the Aging WIP queue rules) through final completion. Select a point or a ticket key to open its history. You can also tab to a point and press Enter or Space. The mean and population standard deviation include time before the sprint, nights, weekends and rework. Tickets still open at cutoff have no final completion. Completed tickets with no recorded active start still count toward resolutions and velocity but have no measurable cycle time.
- **Sprint report** groups tickets by completion at the cutoff.
- **Velocity** compares estimated and completed Story points across saved sprints in the selected project. It includes unassigned Stories and Stories assigned to anyone. A single sprint shows its totals. Active sprints are provisional. Only estimated Stories count toward points. Missing or conflicting estimates are reported separately. Missing completion history can leave completed points unavailable. Refresh older snapshots to load the team totals.
- **Aging WIP** separates total work age from continuous time in the current status. Age starts at the first non-queue status after creation or reopening. The queue names are To Do, Todo, Open, New, Backlog and Ready for development. **Show thresholds** lists the healthy, warning and critical ranges for each status in 24-hour days. Progress review and Code review share the same risk thresholds. Each new visit restarts the risk timer. Unmapped statuses remain unrated. Risk is a visual flag with no KPI effect.
- **Workload** groups visible sub-tasks by current assignee for the selected project and sprint. Member numbers are anonymous and local to one snapshot. Utilization is assigned Jira original estimate hours divided by capacity, times 100. Amber is below 70%, green is 70–100% and red is above 100%. Completed sub-tasks count. Missing estimates, zero capacity, unassigned work and unknown assignees have no utilization percentage. Refresh older snapshots to load estimates.

Workload capacity uses 7 hours per Sunday–Thursday workday across the full planned sprint in your Jira profile time zone. Each workday touched by the sprint counts once. An end at midnight excludes that date. Missing dates or time zone leave the 70-hour default in place. Use **Save capacity** to override the hours per developer for that project and sprint, for example to account for holidays. **Use sprint capacity** restores the automatic calculation. Overrides stay local, survive refreshes and have no effect on KPI scores.

Personal reports use the tickets assigned to you in the saved selection and their available histories. Sprint charts use the recorded sprint window when available. Tickets since removed from the sprint or reassigned to someone else are outside the selection. Only the Scope chart uses sprint membership changes. Historical assignments and estimate revisions are unavailable.

### Sprint insights

Open **Overview → Sprint report** for [sprint insights](docs/previews/sprint-insights.png) and select a sprint from the top bar. The page compares completed work with the percentage of planned sprint time elapsed. Time can exceed 100% if the sprint continues past its planned end.

Use the sprint ticket filter to choose **Needs attention**, **Remaining**, **Done** or **All tickets** to inspect your assigned work. Each row shows the status at the reporting cutoff, when that visit began, time in that status for unfinished work, and the current estimate when available. Select a ticket to open its full history. For closed sprints with a recorded close time, the page shows status at closure even if the history includes later changes.

**Needs attention** includes Pending, Blocked, Stuck and flagged tickets alongside tickets that have stayed in development, code review or QA for at least 72 continuous hours. These reminders do not affect KPI scores. Historical flags are unavailable for closed sprints.

Progress uses Jira story points when every included ticket has a single estimate and the total is positive. Otherwise it uses ticket counts. The burndown uses the current assigned sprint list and current estimates. It adds work at creation, removes completed work and adds reopened work back. It cannot reconstruct past membership or estimate edits. The dotted line marks the snapshot or actual close, and the guideline reaches zero at the planned end. Tickets with incomplete histories are excluded. Missing dates leave the chart unavailable.

Rust resolves the site's cloud ID and calls the scoped Jira API over HTTPS. No token enters React. **Remember this connection on this device** is off by default. Opting in saves the connection in Windows Credential Manager for this Windows user on this computer. Trackit converts older roaming entries to device-local storage when it next reads them. This cannot remove copies already synced to other computers. Without Remember, the token lives in the current process only. A second launch exits while another copy holds the workspace lock. Snapshot data is stored in a current-user DPAPI-encrypted SQLite record under `%LOCALAPPDATA%\app.trackit.desktop\jira.sqlite3`. The installer and executable contain no workspace data. **Jira settings → Disconnect and remove local data** clears saved snapshots and credentials. Use Atlassian's token page to revoke the token itself.

## How to use the workspace

- Switch the project or sprint in the top bar. Use the sidebar to move between **Overview**, **Worklog**, **Node view**, **Pending review** and **KPI Center**. The sidebar button beside Trackit toggles the compact view. **Appearance** offers **Match Windows**, **Light** and **Dark**. Trackit saves these preferences on this device.
- **Overview** shows your tickets, time in each status and Pending reasons. Select **All tickets** or a current status in the sidebar to open the ticket list without charts. Choose **Overview** to return to the charts.
- Open a ticket for its title, description, assignee, reporter, sprints, components and parent link. **Time tracking** shows the original estimate, total time logged in Jira and remaining estimate. Logged work is separate from elapsed time in each status. The two sides scroll independently. Collapse the details or expand the window to read longer descriptions. The attachment list shows file names, dates and authors. Select **View in Jira** to access the files. Refresh older snapshots to load these details.
- Select an image filename under **Attachments** to preview it while connected. Images fit the window automatically. Zoom in to inspect text, scroll to move around and use the arrows to switch images. Press Escape to return to the ticket. Trackit fetches only the selected image and leaves it out of saved snapshots. For images over 10 MiB or 32 megapixels, Trackit tries to create a preview locally with a longest edge of up to 4,096 pixels. It requests a Jira thumbnail if the original exceeds the local processing limits. **Reduced preview** identifies these images. Use **View in Jira** for the original.
- Open **Worklog** for daily hours and targets or **KPI Center** for sprint scores. To inspect Pending evidence, choose **Review** on Overview and filter by reason.
- Open **Node view** or choose **Node view** in a ticket. Search by key or title. Select **Status history** or **Linked work** to collapse or expand that branch. The stacked bar shows elapsed time in visit order. Select a segment or its numbered row to open timestamps, comments and any Pending evidence. Long histories open at the latest visit. Scroll through the timeline continuously. The linked work list also has page arrows.
- In **Linked work**, select a row to expand its own timeline and links, or use the info button to inspect its details. **Jump to a node** brings an offscreen row into view.
- Drag a node or stack header to move it. **Alt-drag** moves a whole visible branch. **Shift-drag** on the canvas to draw a selection box, or **Ctrl-click** nodes to add or remove them, then drag the group. Click empty space to clear the selection. **Fit all nodes** adjusts the view and **Reset layout** restores automatic placement. Positions stay local to the current ticket in Node view.
- Click a linked ticket to expand its history and links in place. Click again to collapse it. Opening or closing a ticket, **Linked work** or **Status history** keeps the camera and the clicked card in place. Pan or choose **Fit all nodes** to see branches outside the window. Follow **Back to** to return to a ticket already on the path. The information button opens Jira details.
- Node view uses the selected snapshot for your tickets. Expanding an outside ticket requires a Jira connection. Trackit reads that ticket on demand and keeps its history only while you explore the current ticket. These reads never change your saved snapshot or totals.
- Drag the canvas to pan and scroll to zoom. Pan freely until only a small part of the last visible node remains. You can still slide along the edge or drag back. Use **Fit all nodes** for an overview without changing the layout. **Jump to a node** finds root visits and links, plus visible nodes in expanded tickets. Larger layouts include a draggable minimap.
- The sidebar counts tickets by their **current** status. Select a status or use the dropdown above the table to apply the same filter. **All tickets** clears that status selection.
- Use the [page controls](docs/previews/pagination.png) below each long list to move between pages or choose 5, 10, 25 or 50 items per page. Most lists start at 10 items. Linked work items start at 5. Each Sprint report ticket filter keeps its own page. Charts and totals include all pages.
- On **Overview**, open [Filters](docs/previews/filters.png) beside search and current status to narrow tickets by issue type, linked work, comments or Pending history. Select multiple values in one group to include any of them. A ticket must match each selected group. Search, filters and sorting apply across all pages and return you to the first page.
- In **Filters → Over 24h in one visit**, choose **Progress review**, **In QA**, **Ready for QA** or **Pending**. A ticket matches if one continuous visit to any selected status exceeded 24 hours, even if the ticket has moved on. Exactly 24 hours and separate visits of 15 and 12 hours do not qualify. Open visits count through the last snapshot.
- **Comments** counts all comments visible in each ticket's saved snapshot. Click the count to open the conversation, or click the column heading to sort. A dash means comments were unavailable. A zero means the read succeeded and returned no visible comments.
- Hover over a chart segment or focus its legend button to inspect the value and percentage. Select a status to see tickets that spent time there, including completed tickets. Select a Pending reason to see tickets with at least one matching transition. You can combine both with search and current status. The charts keep the full scope totals. Select an item again or remove its filter above the table to clear it.
- In a ticket’s **Time in status** panel, choose **Lead time** (from creation) or **Cycle time** (from the first active status, using the Control chart rules). Trackit remembers the choice on this device. Both measure elapsed time to final completion or the snapshot for open tickets, including waits, rework and any interval before reopening. Without an active start, cycle time is unavailable. Select a status to see visits within the chosen period. Clear the selection to restore full history.
- Use the clock menu near the page title to choose **Auto**, **Precise**, **Hours**, **Days**, **Weeks** or **Months**. Auto picks the largest applicable unit for each duration and keeps hours and minutes for durations under a day. Precise shows whole days, hours and minutes, so 53 hours appears as **2d and 5h**. A day is 24 hours, a week is 7 days and a month is 30 days. Hover over a converted value for hours and minutes. The choice is saved on this device and affects display only.
- Each selected project or sprint includes tickets assigned to the authenticated user at sync time. A linked ticket only contributes time if it independently qualifies.
- On **Pending review**, search by key or title, choose a reason, or select **Ongoing only**. Tickets stay grouped and sort by their latest or longest matching visit. Select a row to see its evidence directly below it. Select the same row to collapse it or another row to switch visits. Select a ticket key to open History.
- **With replies** groups the original comments and their replies across status changes. **Visit context** adds comments posted during the visit to the cited evidence. **All comments** shows the complete visible discussion in chronological order inline. **Open discussion** opens it in a larger window. Only sources for the selected visit carry an evidence badge inline.
- Select the link icon in **Tickets** or the **Linked work items** tab in a ticket. Each table shows the relationship, work item, priority, assignee, and status. Use the column menu to hide fields. Each ticket has its own pages of linked work items.
- Refresh from Jira to load details missing from older snapshots. Trackit uses read-only searches for linked fields and shows unavailable values when Jira omits them. An explicit empty assignee appears as **Unassigned**.
- Overview durations cover the ticket's complete visible history from creation, including time before the selected sprint, nights, weekends and repeated visits. Completed intervals add no time to Overview totals. The observation cutoff is the snapshot timestamp. Incomplete histories and inaccessible comments are identified separately.
- **History** shows all visits in one continuous timeline, with each visible comment under the status at posting time. **Comments** shows the entire conversation even when a status filter is active. These views include all authors, late replies and comments after completion. Refresh to load new activity. Access failures are flagged separately.
- **Status** marks comments that report progress, remaining work or QA outcomes at any stage. These labels can appear alongside Pending evidence and never create transitions or change scores.
- **Answered** identifies a question with a linked reply that contains answer language. Check the reply ID and the full thread for any remaining questions. **Resolved** on a Bug visit means the same ticket subsequently reached Done and is still Done. Expand the visit for the date. Reopening removes the badge. Neither badge changes the original reason or the score.
- Refresh an older snapshot once to load profile photos for comment authors and linked assignees. Trackit retrieves public Atlassian or Gravatar thumbnails without Jira credentials and stores them with the encrypted snapshot. Missing photos fall back to initials.
- **Pending review** examines the entire visible discussion once per ticket, including your own replies. Each visit shows its suggested reason, likely area when supported, the number of comments reviewed and how many it cites. In **History**, select a source to jump to the original comment. When you filter to Pending, the cited comments stay readable even if someone posted them under a different status.
- Select a ticket key, a linked issue, or a comment ID to open it in the browser. The browser uses its own Atlassian session.

## Developer KPI preview

Select a sprint and open [KPI Center](docs/previews/kpi-center.png). Saved snapshots from earlier versions need one refresh, which runs automatically when connected with automatic refresh enabled. Trackit uses fixed Jira ownership. Linked work only contributes if it independently qualifies. The preview uses current statuses, so check cancellations and QA rejections at sprint close.

- **Achievement** counts your assigned sub-tasks and those in Done.
- **Quality** counts Progress review → In Development or Pending and Ready for QA, In QA or Done → Pending on your sub-tasks during the selected sprint. Trackit applies an exception to the December 2026 draft. Moves to **To Do** remain visible under **Jira evidence → Returns** as excluded and never increase the automatic QA return count. Existing snapshots apply this rule on load. Review any retained manual QA counts.
- The **Returns** tab opens on the selected sprint and shows the dates covered by the snapshot. Select **Before sprint** or **After sprint** when available to inspect returns outside those dates. They do not affect the sprint’s automatic Quality score. An Environment value recorded in the QA return reason or Tester return reason field in the same transition is shown as excluded. Check tester attribution and any exceptions recorded only in comments. Pending suggestions never generate deductions.
- **Team sprint success** uses all visible sub-tasks in the selected sprint. Trackit saves the Done and total counts only. Jira permissions may limit the set.
- To correct a single code review or QA return, open **Returns → During sprint** and find the row by ticket, time and reason tag. Select the row to open the evidence dialog, check the cited comments and select **Exclude from Quality**. The row stays visible. **Restore to Quality** reverses that decision. Trackit saves exclusions locally by sprint and Jira change ID across refreshes and input resets. Manual totals still take priority. To resume automatic scoring for a count, set **Code review returns** or **QA returns** to the corresponding value shown under **After exclusions** in **Review inputs**.
- **Bug score** includes assigned Bugs in the sprint and your bugs without a sprint created during its dates in the same project. Explicit finding types and labels such as `code-review-finding`, `security-finding` and `pentest` count as half a bug, once. Check the counts if your site uses different labels or parallel sprints.
- **Daily worklog** uses distinct Sunday–Thursday dates in your Jira profile time zone, through today for active sprints. Only your positive time entries on your assigned sprint issues count. See **Jira evidence → Worklog days** and open **View Worklog** for the individual entries.

**Review inputs** shows the automatic counts beside the editable values. Leave unknowns blank. **Save inputs** stores corrections and assessor scores with the encrypted sprint snapshot. On refresh, unmodified counts update automatically. Review any retained overrides. **Use latest Jira counts** restores the measured inputs while keeping assessor scores in the form. **Reset to Jira** clears the entire saved draft after confirmation. The browser demo uses synthetic data.

The December 2026 draft weights achievement at 40%, quality at 20%, and team success, bug score, daily worklog and manual assessment at 10% each. The first five components produce the measured score rescaled to 100. Enter the Tech Lead, PM and Code Reviewer scores to see the assessed result. Fewer than five assigned sub-tasks yields **Insufficient data**. Phase 1 shows a single sprint preview. Sprint-close verification and the three-sprint, 20-sub-task evaluation period remain outside this preview.

## Plan subtasks from user stories

Local AI is off by default. Open **Jira settings** (the gear in the top bar) and select **Enable local AI** to show **User stories** and **Story review**. Trackit remembers this choice for the current Windows user. Turning it off hides both tools, leaves the planner and cancels outstanding requests to Ollama. Pending review and KPI calculations work independently.

Open **User stories** to browse stories across all assignees in the selected sprint or project. Trackit looks for the Jira issue types **Story** and **User Story**. It reads the list from Jira separately from your personal dashboard. Team stories never enter your personal metrics through this list.

1. Search by key or title, or select **No subtasks** to find stories without existing child tasks. Use **Refresh stories** to get recent changes.
2. Read the formatted description, acceptance criteria and images. Select an image to zoom in. Use **Hide story list** and **Hide details** for more reading space. The progress bar counts visible subtasks by Jira status category. Linked work is shown separately. Story fields are read-only.
3. In the floating bar at the bottom of the story, choose **Full story**, **Frontend**, **Backend** or **QA**, then select **Generate subtasks**. Trackit sends the local model configured under [Story review](#story-review) the story title, requirements text, existing subtask keys and titles, and selected focus. Images are only for viewing. The model can suggest up to five drafts or ask for clarification. Check each draft against its quoted requirement and any work already covered.
4. Review the read-only title and formatted description. Each description includes the parent key, objective, scope, acceptance criteria and QA scenarios. Dependencies and questions appear when applicable. **Copy all** includes shared questions. You can also copy each title and description separately. Creating issues remains a manual step in Jira.

Trackit remembers the story list, opened stories, filters, selected story, focus and generated drafts for each project or sprint during this session. You can leave the page during generation and return to the drafts. **Refresh stories** updates the list and selected story. Other stories update when you open them again. Trackit reuses recently viewed images and keeps up to 128 MiB of inactive encoded previews in memory.

**Restore previous version** brings back the preceding draft set after regeneration. Copy drafts you want to keep before reconnecting, disconnecting or closing Trackit. The planner never writes to Jira.

## Story review

Select **Enable local AI** in **Jira settings**, open a ticket and select **Story review** in its header. On a subtask, check the parent story and edit the prefilled subtask. On a story, describe the subtask you plan to create. You can edit both fields before review. Changes are local to this dialog.

1. Start [Ollama for Windows](https://ollama.com/download/windows) and install a local chat model. Trackit prefers `qwen3.5:9b` when available. Install it with `ollama pull qwen3.5:9b` if needed. The model is a separate download. Reviews use text only, even when the selected model supports images.
2. Use **Refresh model list** after installing a model. The **Local model** menu remembers your selection on this PC. Use a chat model that supports structured JSON output. Switching installed models requires no rebuild.
3. Check the story, acceptance criteria and proposed subtask. Inspect the optional context or clear **Include related context** to send only the two text fields. Choose **Review subtask** to start local inference.
4. Under **Story alignment**, select a source beneath a finding to read the original text alongside it. Use **QA checklist** to track questions and tests during the review. Edit the **Suggested draft** before using **Copy draft**. Confirm the details with your team before using them. **Edit inputs** lets you revise the draft or switch models and run again.

Trackit reads the parent description, visible comments, subtask summaries and recognized acceptance criteria fields from Jira. It uses the selected ticket's saved details and comments. If Jira cannot be reached, choose **Use saved context** and supply any missing story text. Up to three similar questions from other saved tickets in the project can appear as historical examples. Their authors may have any role. These examples do not establish requirements. Some long discussions may be omitted. Trackit shows a warning when context is incomplete.

The Windows app sends analysis input to Ollama on `127.0.0.1:11434` only. No model runs automatically. Trackit checks source references but cannot verify that a model interpreted them correctly. Review results never change Jira, Pending classifications or KPI calculations. Closing the dialog discards the draft and checklist. Browser previews cannot run local inference.

The Rust [LocalModels interface](src-tauri/src/application/story/reviewer.rs) separates model discovery and structured generation from the review prompt and validation. The [Ollama adapter](src-tauri/src/infrastructure/ollama.rs) checks local availability before sending ticket text. To add a different local runtime, implement both methods and supply the adapter to `Reviewer::new` in `src-tauri/src/commands/local_ai.rs`. The opt-in synthetic model test runs with `cargo test --manifest-path src-tauri/Cargo.toml --locked --lib local_story_review -- --ignored`.

## How Pending analysis works

Trackit reads the saved comments locally whenever a workspace opens or refreshes. Reopen Trackit to apply the current engine to an existing snapshot. Use **Refresh from Jira** for new replies, edits and newly marked quote or code blocks. Only comments available to your Jira account can be reviewed.

1. Rust restores chronological order, removes duplicate Jira comment IDs and examines every comment between ticket creation and the snapshot cutoff. The same logic runs on the demo data. There is no author restriction or 30-minute cutoff.
2. The engine associates evidence with one Pending visit at a time. It considers the preceding status, the whole Pending interval, explicit explanations of an earlier move and follow-ups about a referenced blocker. A correction can arrive after a quick exit. A resolved earlier issue and unrelated later activity remain separate.
3. English and Arabic rules identify explicit requests, reported failures, corrections, denials and dependencies. For indirect English phrasing, an embedded [Potion Base 8M](https://huggingface.co/minishlab/potion-base-8M) model compares sentences with synthetic examples and routine updates. The app marks a match as **Similar wording**. It skips weak or closely matched alternatives. No external inference service receives Jira text.
4. Each Pending visit counts once in charts and filters. Trackit suggests **Bug**, **Clarification**, **Business question**, **Dependency blocker**, **Test environment**, **Missing access**, **Missing test data**, **Deployment delay**, **Accidental move** or **Uncategorized**. A later wait or successful retest can follow a real defect. An explicit correction can change the diagnosis. Vague waits and competing blockers with no clear cause remain Uncategorized. Suggestions do not change KPI scores.
5. **Likely area** describes where the discussion points. For example, QA can report a failure and a later developer reply can identify a backend dependency. A linked issue alone cannot establish that. The engine never attributes personal fault or deducts KPI points.

The classifier can miss sarcasm, indirect references or local terminology. Check the author, timestamp and text of the cited comments before using a suggestion. Code blocks and quotations remain readable in the history. Trackit does not open attachments or download linked pages for analysis.

## Run from source

Use Node.js 24.15.0 or later in the 24.x series, npm, stable Rust with Cargo, a matching Windows linker, and WebView2. The standard MSVC Rust host uses Visual Studio C++ Build Tools and the Windows SDK. For a GNU Rust host, put MinGW-w64's bin directory on PATH. Open a fresh terminal after installing tools.

```powershell
npm ci
npm run tauri dev
```

For a browser preview, use `npm run dev`. The browser preview uses a checked-in synthetic fixture. The desktop app uses local Rust commands. A failed read never switches a desktop account to sample tickets.

To build the Windows release from source, run `npm run tauri build`. The executable is `src-tauri/target/release/trackit.exe`. If copying it elsewhere, include the adjacent `WebView2Loader.dll` on GNU builds. The NSIS installer is under `src-tauri/target/release/bundle/nsis/`. These generated files are excluded from version control.

## Stack decision

Use the [Atlassian Design System](https://atlassian.design/components) first. Use compatible official `@atlaskit/*` components, icons and tokens throughout Trackit. Check the existing libraries for gaps before adding another dependency. The table uses Atlaskit Dynamic Table with TanStack Table owning sorting, filtering and pagination. The interactive charts keep Recharts and the existing shadcn/ui chart container, with Atlaskit controls and color tokens.

The desktop app loads its UI locally. AppProvider manages colors and typography. The npm overrides keep a single copy of React and React DOM across Atlaskit packages. The icon imports in `src/lib/icons.ts` normalize the CommonJS glyph exports for Vite and Vitest.

| Responsibility | Choice |
| --- | --- |
| Windows shell and commands | Tauri 2 with stable Rust and Cargo |
| UI | React, TypeScript, Vite, Atlaskit, Tailwind CSS |
| Navigation, async data, ticket grid | TanStack Router, Query, and Table |
| IPC validation and charts | Zod, Recharts and the shadcn/ui chart container |
| Jira and storage | Reqwest, Tokio, SQLx with SQLite, Windows DPAPI and keyring |
| Time, data, errors, diagnostics | Chrono, Serde, thiserror, tracing |
| Local discussion analysis | Rust regex, Unicode normalization and [Model2Vec](https://github.com/MinishLab/model2vec-rs) with an embedded int8 model |
| Testing | Vitest, React Testing Library, Rust tests |

The [project rules](AGENTS.md) define the layer boundaries. Keep credentials out of client environment variables, logs and fixtures. [ConversationEngine](src-tauri/src/application/discussion.rs) implements the Rust `PendingClassifier` interface. The checked-in [model files](src-tauri/model) are compiled into the executable. No model setup is needed. Maintainers can reproduce the quantized model from checksum-verified sources with `uv run --no-project src-tauri/model/prepare.py`. See the [model notices](public/model-notices.txt).

## Frontend and commit conventions

Organize screens by user task under `src/features`. Define first-party React components as `const` arrow functions. Keep rendering and local display details in the component, feature state and async work in hooks, and reusable data transformations in TypeScript helpers. Rust owns business rules. Share components, services and transport types across features through `src/components`, `src/services` and `src/types`.

`npm ci` installs Husky hooks through the `prepare` script. Before each commit, Biome checks formatting, imports and lint rules for staged frontend files. Run `npm run check:fix` to apply safe fixes, then review and stage your changes. Use `npm run typecheck` to check types separately.

Commitlint checks Conventional Commits. Use `type(scope): description` with an optional scope, a concise lowercase description and no trailing period. Keep the header within 100 characters. Supported types are `build`, `chore`, `ci`, `docs`, `feat`, `fix`, `perf`, `refactor`, `revert`, `style` and `test`.

```text
feat(worklog): show daily totals
fix(tree): restore focus after navigation
chore: update development tools
```

## Verify

```powershell
npm run check
npm test
npm run build
cargo test --manifest-path src-tauri/Cargo.toml
npm run tauri build -- --debug --no-bundle
```

After changing sample data or the transport contract, regenerate the browser snapshot with `cargo run --manifest-path src-tauri/Cargo.toml --example export_sample`. The Rust tests check for drift.
