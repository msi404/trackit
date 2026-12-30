# Trackit project rules

Trackit is a Windows desktop application. Use Tauri for the desktop shell, Rust for business logic and Jira access, and React with TypeScript for the UI.

## Product commitments

- Keep Jira access read-only. Request only the read permissions needed. Keep credentials in Rust and out of logs, UI responses, and fixtures.
- Onboarding connects a Jira site and lets the user select a project or active sprint. Scope the dashboard and metrics to the user's own tickets. Show blockers and related work as context. A link alone never qualifies a ticket for inclusion.
- Track elapsed time continuously, including nights and weekends. Preserve each visit to a status and aggregate the visits for totals.
- Explain each move into Pending using the available evidence. Assign one of ten categories per visit from Bug, Clarification, Business question, Dependency blocker, Test environment, Missing access, Missing test data, Deployment delay, Accidental move, and Uncategorized. Review the complete visible discussion from all authors, including later corrections and replies. Cite evidence by comment ID for the specific visit, preserve competing explanations and keep the source comments accessible. Separate the likely affected area from the reason. A category alone establishes neither personal responsibility nor a KPI deduction.
- Preserve unknowns. Confirm unresolved business rules, such as historical ownership or scoring, before using them to change someone's metrics.

## Architecture

Keep one modular application. Introduce modules as features need them. The following paths describe responsibilities, not a scaffolding checklist.

| Location | Responsibility |
| --- | --- |
| `src-tauri/src/domain/` | Value types, entities, invariants, and pure calculations. Keep framework and provider types outside. |
| `src-tauri/src/application/` | Use cases and small ports for external capabilities. Depend on the domain. |
| `src-tauri/src/infrastructure/` | Implement ports and translate external data, including Jira payloads. |
| `src-tauri/src/presentation/` | Validate command input and map use case results into typed responses and safe errors. |
| `src-tauri/src/lib.rs` | Wire concrete dependencies and register Tauri commands. |
| `src/features/` | Organize screens, hooks, and feature-specific components by user task. |
| `src/components/`, `src/services/`, `src/types/` | Share reusable UI, typed Tauri calls, and transport contracts where needed. |

## Engineering decisions

- **Use libraries first.** In Rust and TypeScript, check the standard library, framework APIs, and existing dependencies first. If none covers the need, look for a maintained, compatible crate or package and use it when available. Write custom code only for the parts no suitable library covers.
- **Use Atlaskit first throughout the app.** Check the [Atlassian Design System](https://atlassian.design/components) and use its official React components, icons and design tokens for every supported UI need. Install a compatible `@atlaskit/*` package if missing. For gaps, reuse existing libraries such as TanStack Table, Recharts or shadcn/ui before considering another library. Explain the gap and limit custom code to behavior or layout that suitable libraries cannot provide. Keep Jira-specific behavior in the feature.
- Apply SOLID through focused modules, narrow dependencies, and consistent behavior across implementations. Keep the domain independent of adapters. Introduce a trait when a consumer needs a meaningful boundary.
- Use idiomatic Rust encapsulation. Protect invariants with private fields and constructors, model alternatives with enums, and compose behavior through methods and traits. Prefer a plain function for a stateless calculation.
- Apply KISS and DRY together. Give each business rule a single owner in Rust. Extract shared behavior when it has the same reason to change. Avoid speculative abstractions and pass-through layers.
- Test behavior at the boundary that owns it. Use deterministic times and synthetic Jira examples. Run relevant checks available in the project and report any gaps.

## Frontend rules

- Organize code by user task under `src/features/<feature>/`. Keep screens, hooks, helpers and tests together. Move reusable code to shared directories when another feature needs it.
- Define every first-party React component as a named `const` arrow function, including local components. Use `export const TicketRow = (props: TicketRowProps) => …` for named exports. For a default export, declare the component first and then write `export default TicketRow`. Use arrow callbacks inside wrappers such as `memo`. Leave third-party code untouched.
- Keep views focused on rendering typed data and calling callbacks. Local display state such as an open menu can stay in the view. Put requests, effects, selection and interaction logic in feature hooks. Extract pure presentation transformations into TypeScript helpers. Keep Tauri calls in typed services and business rules in Rust.
- Use the project's Vite pipeline for TypeScript and JSX transforms (Oxc) and bundling (Rolldown). Run `npm run typecheck` for separate TypeScript checks. `npm run build` runs both type checking and the production build.
- Use [Biome](biome.json) for formatting, import organization and linting. Run `npm run check` after frontend changes. Review any edits from `npm run check:fix` before staging them.

## Commit rules

- Follow [Conventional Commits](commitlint.config.mjs). Write `type(scope): description` or `type: description`. Use a concise imperative description starting with a lowercase word, omit the trailing period and keep the header within 100 characters.
- Use `feat` for new functionality, `fix` for bug fixes, `refactor` for changes that preserve behavior and `chore` for maintenance. Other supported types are `build`, `ci`, `docs`, `perf`, `revert`, `style` and `test`. See the [commit examples](README.md#frontend-and-commit-conventions).
- Husky runs Biome on staged frontend files in `pre-commit` and commitlint on the message in `commit-msg`. Fix failures before committing. Run relevant tests separately.

## Project skills

Use the relevant guidance under `.agents/skills/` for the work requested.

- [Rust and Tauri](.agents/skills/trackit-rust-tauri/SKILL.md) covers use cases, adapters, commands, and dependency boundaries.
- [React and TypeScript](.agents/skills/trackit-react/SKILL.md) covers screens, state ownership, and the frontend contract.
- [Jira analytics](.agents/skills/trackit-jira-analytics/SKILL.md) covers ticket scope, elapsed time, and evidence for Pending transitions.
