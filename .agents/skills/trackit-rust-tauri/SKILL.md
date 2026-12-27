---
name: trackit-rust-tauri
description: Implement or review Trackit Rust use cases, read-only Jira adapters, and Tauri commands. Use for backend changes and cross-layer data contracts.
---

# Trackit Rust and Tauri

Read the architecture in the project's [AGENTS.md](../../../AGENTS.md). Start with the behavior a caller needs and change only the layers involved.

## Place the behavior

- Keep calculations callable with ordinary Rust values. Pass in the observation time for running durations so every ticket in a report shares one cutoff.
- Put orchestration in the use case. Define ports around the reads it needs, such as loading a ticket history. Avoid a generic Jira client interface that exposes arbitrary endpoints or writes.
- Handle authentication, pagination, retries, and payload conversion in the adapter. Distinguish a complete empty result from a partial response or access failure. Preserve source IDs for cross-references.
- Construct adapters at startup. Keep shared clients and configuration separate from request-specific inputs such as a selected sprint.

## Cross the desktop boundary

Use a thin command to validate identifiers, invoke a use case, and return a stable serializable result. Specify timestamp offsets, duration units, optional fields, and error variants in the contract. Keep raw provider errors and credentials out of the webview.

When a contract changes, check its TypeScript consumer together with the Rust response. Keep provider payloads behind the adapter so a Jira field rename stays local.

## Verify

Test pure logic without Tauri. Use an in-memory implementation of the relevant port to exercise orchestration. For adapter changes, check synthetic multi-page responses and a failed subsequent page. Verify the command maps errors into actionable UI states without leaking sensitive content.
