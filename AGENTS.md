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
- Keep React presentation components stateless where practical. Let feature hooks or containers own interaction state and asynchronous effects. Pass typed data and callbacks to views.
- Test behavior at the boundary that owns it. Use deterministic times and synthetic Jira examples. Run relevant checks available in the project and report any gaps.

## Project skills

Use the relevant guidance under `.agents/skills/` for the work requested.

- [Rust and Tauri](.agents/skills/trackit-rust-tauri/SKILL.md) covers use cases, adapters, commands, and dependency boundaries.
- [React and TypeScript](.agents/skills/trackit-react/SKILL.md) covers screens, state ownership, and the frontend contract.
- [Jira analytics](.agents/skills/trackit-jira-analytics/SKILL.md) covers ticket scope, elapsed time, and evidence for Pending transitions.
