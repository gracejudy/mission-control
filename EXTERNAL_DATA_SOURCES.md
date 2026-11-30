# External Data Sources

Files this app reads/writes that are owned by a different repo.

| Path | Owner repo | Introduced | Consumer code | Notes |
|---|---|---|---|---|
| `state/incidents.json` (in cdp-session-manager, path resolved via `CDP_SESSION_MANAGER_DIR` env or `~/dev/cdp-session-manager` default) | cdp-session-manager | 2026-11-30 | `src/lib/cdp-incidents-data.ts` (Projects tab data view) | **Read-only from this side** — written by cdp-session-manager `bin/cdp-watchdog.js`. Shows up to 3 unresolved incidents, newest `occurredAt` first; a missing or unreadable file is shown as an error, not as zero incidents. |
