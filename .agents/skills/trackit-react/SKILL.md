---
name: trackit-react
description: Build or review Trackit React and TypeScript screens for onboarding, personal dashboards, ticket timelines, or comment evidence. Use for UI state, component design, and typed Tauri calls.
---

# Trackit React and TypeScript

Follow the project's [AGENTS.md](../../../AGENTS.md). Identify the user's task and the Rust response needed to display it.

## Structure a feature

Follow the [frontend rules](../../../AGENTS.md#frontend-rules) for every first-party component. Use named `const` arrow functions for screens, shared views and local components.

Keep each user task under `src/features/`. For example, in `dashboard/worklog/`, `Worklog.tsx` renders the report, `useWorklog.ts` manages filters and selection, and `format.ts` formats durations. Apply the same split when adding a feature. A simple view that only renders props needs no hook.

## Use Atlaskit first

- Check the [Atlassian Design System](https://atlassian.design/components) before implementing any UI. Compose official `@atlaskit/*` controls and icons with design tokens. Install a compatible package when a component is missing locally.
- For uncovered needs, use the existing libraries first. TanStack Table can own data and sorting, Recharts can render interactive charts, and shadcn/ui can fill remaining gaps. Explain the gap when adding an exception. Avoid handwritten substitutes for available components or direct Radix imports in feature code.
- Test light and dark themes, keyboard operation, focus restoration and the minimum desktop window size. Leave Jira data and business logic outside the design layer.

## Own state once

- Put Tauri calls behind typed service functions. Keep loading, failure, partial data, empty results, and success distinguishable when the contract supports them.
- Let the nearest feature container or hook own selection and request state. If the user switches projects or sprints, prevent an older response from replacing the newer selection.
- Derive presentation values from props. Format durations and dates for display using the units in the contract. Keep status aggregation, ticket eligibility, and comment interpretation in Rust.
- Keep feature-specific components beside their screen until another feature shares the same behavior.

## Make evidence easy to inspect

Keep the active project or sprint visible. Show personal totals separately from linked work. Let the user follow a status total to its individual visits, then inspect the comments associated with a Pending transition. Label missing evidence explicitly and render comment content safely as text or sanitized structured content.

## Verify

Run `npm run check`, `npm run typecheck` and the relevant Vitest tests. Check the [commit rules](../../../AGENTS.md#commit-rules) when preparing a commit.

Exercise the changed interaction with typed fixtures. For a dashboard, switch scope while a request is in flight and check the empty and partial states. For a timeline, inspect repeated visits and navigate to evidence by keyboard. Keep status and category labels understandable without color.
