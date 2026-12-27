# Trackit

Trackit is a Windows desktop app for reviewing elapsed time on your own Jira Cloud tickets. All Jira calls are reads. You can open saved snapshots offline and refresh a selected scope after connecting.

Preview the sample workspace in the [light theme](docs/previews/overview.png), [dark theme](docs/previews/dark.png) or [ticket dialog](docs/previews/history.png).

## Open the Windows app

Double-click **Trackit.exe** in this folder. If Windows hides file extensions, choose **Trackit** with type **Application**. Keep `WebView2Loader.dll` beside the executable. This copy runs without a terminal or a development server.

## Explore About

Choose **About** in the workspace sidebar or in the header before signing in. The [About page](docs/previews/about.png) works offline. Its five tabs explain the workflow, time and scope, Pending reasons, the local language model and privacy.

Under **How it works**, compare **No visit to Pending** with **An indirect failure**. Both use the same comment. Only the second ticket needs a reason for a Pending visit. The eight examples are fictional and prewritten. A Rust test checks their results and citations against the classifier. Under **Time & scope**, try the weekend conversion without changing dashboard settings.

## Connect your personal Jira Cloud account

1. Choose **Connect Jira**. Confirm the site name, such as `your-team.atlassian.net`. A clean installation opens the connection screen directly.
2. Open [Atlassian API tokens](https://id.atlassian.com/manage-profile/security/api-tokens). Choose **Create API token with scopes**, select Jira, and grant only `read:jira-work` and `read:jira-user`. Follow [Atlassian's token instructions](https://support.atlassian.com/atlassian-account/docs/manage-api-tokens-for-your-atlassian-account/). Your organization may restrict token use.
3. In Trackit, select **Continue with Windows**. In the native Windows prompt, enter your Atlassian account email in **User name** and paste the token into **Password**. Never enter an account password or share a token in chat.
4. Choose a project and an active sprint with assigned tickets, or select the entire project. On first connection from an imported snapshot, Trackit refreshes that scope. Use **+** for additional scopes and the refresh button to fetch changes. The timestamp shows the last successful read for each scope.

Rust resolves the site's cloud ID and calls the scoped Jira API over HTTPS. No token enters React. The optional **Remember** choice saves the connection in Windows Credential Manager. Otherwise the token lives in the current process only. Snapshot data is stored in a current-user DPAPI-encrypted SQLite record under `%LOCALAPPDATA%\app.trackit.desktop\jira.sqlite3`. The installer and executable contain no workspace data. **Jira settings → Disconnect and remove local data** clears saved snapshots and credentials. Use Atlassian's token page to revoke the token itself.

## How to read the dashboard

- Switch the project or sprint in the top bar. Use the sidebar to move between **Overview**, **Pending review** and **Linked work**. The sidebar button beside Trackit toggles the compact view. **Appearance** offers **Match Windows**, **Light** and **Dark**. Trackit saves these preferences on this device.
- The sidebar counts tickets by their **current** status. Select a status or use the dropdown above the table to apply the same filter. **All tickets** clears that status selection. Search and sorting cover all matches, with up to 50 tickets per page.
- **Comments** counts all comments visible in each ticket's saved snapshot. Click the count to open the conversation, or click the column heading to sort. A dash means comments were unavailable. A zero means the read succeeded and returned no visible comments.
- Hover over a chart segment or focus its legend button to inspect the value and percentage. Select a status to see tickets that spent time there, including completed tickets. Select a Pending reason to see tickets with at least one matching transition. You can combine both with search and current status. The charts keep the full scope totals. Select an item again or remove its filter above the table to clear it.
- Open a ticket to see its centered dialog. Select a status in the time breakdown to isolate every visit to that status. Clear the selection to restore the full history.
- Use the clock menu near the page title to choose **Auto**, **Hours**, **Days**, **Weeks** or **Months**. Auto picks the largest applicable unit for each duration and keeps hours and minutes for durations under a day. A day is 24 hours, a week is 7 days and a month is 30 days. Hover over a converted value for hours and minutes. The choice is saved on this device and affects display only.
- Each selected project or sprint includes tickets assigned to the authenticated user at sync time. A linked ticket only contributes time if it independently qualifies. Linked work shows link direction and the related ticket's status where available.
- Durations cover the ticket's complete visible history from creation, including time before the selected sprint, nights, weekends and repeated visits. Completed intervals add no time. The observation cutoff is the snapshot timestamp. Incomplete histories and inaccessible comments are identified separately.
- **History** displays every comment visible to the connected Jira account in the snapshot, grouped under the status at posting time. **Comments** shows the entire conversation even when a status filter is active. These views include all authors, late replies and comments after completion. Refresh to load new activity. Access failures are flagged separately.
- **Pending review** examines the entire visible discussion once per ticket, including your own replies. Each visit shows its suggested reason, likely area when supported, the number of comments reviewed and how many it cites. In **History**, select a source to focus its original comment. **Show more** expands long source lists. When you filter to Pending, the cited comments stay readable even if someone posted them under a different status.
- Select a ticket key, a linked issue, or a comment ID to open it in the browser. The browser uses its own Atlassian session.

## How Pending analysis works

Trackit reads the saved comments locally whenever a workspace opens or refreshes. Reopen Trackit to apply the current engine to an existing snapshot. Use **Refresh from Jira** for new replies, edits and newly marked quote or code blocks. Only comments available to your Jira account can be reviewed.

1. Rust restores chronological order, removes duplicate Jira comment IDs and examines every comment between ticket creation and the snapshot cutoff. The same logic runs on the demo data. There is no author restriction or 30-minute cutoff.
2. The engine associates evidence with one Pending visit at a time. It considers the preceding status, the whole Pending interval, explicit explanations of an earlier move and follow-ups about a referenced blocker. A correction can arrive after a quick exit. A resolved earlier issue and unrelated later activity remain separate.
3. English and Arabic rules identify explicit requests, reported failures, corrections, denials and dependencies. For indirect English phrasing, an embedded [Potion Base 8M](https://huggingface.co/minishlab/potion-base-8M) model compares sentences with synthetic examples and routine updates. The app marks a match as **Similar wording**. It skips weak or closely matched alternatives. No external inference service receives Jira text.
4. The four suggestions are **Bug**, **Clarification**, **Business question** and **Uncategorized**. A successful retest can follow a real defect. An explicit retraction can change the diagnosis. An accidental move, insufficient evidence or incompatible explanations can leave the reason Uncategorized. Each Pending visit counts once, regardless of how many people replied.
5. **Likely area** describes where the discussion points. For example, QA can report a failure and a later developer reply can identify a backend dependency. A linked issue alone cannot establish that. The engine never attributes personal fault or deducts KPI points.

The classifier can miss sarcasm, indirect references or local terminology. Check the author, timestamp and text of the cited comments before using a suggestion. Code blocks and quotations remain readable in the history. Trackit does not open attachments or download linked pages for analysis.

## Run from source

Use Node.js 24, npm, stable Rust with Cargo, a matching Windows linker, and WebView2. The standard MSVC Rust host uses Visual Studio C++ Build Tools and the Windows SDK. For a GNU Rust host, put MinGW-w64's bin directory on PATH. Open a fresh terminal after installing tools.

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

## Verify

```powershell
npm test
npm run build
cargo test --manifest-path src-tauri/Cargo.toml
npm run tauri build -- --debug --no-bundle
```

After changing sample data or the transport contract, regenerate the browser snapshot with `cargo run --manifest-path src-tauri/Cargo.toml --example export_sample`. The Rust tests check for drift.
