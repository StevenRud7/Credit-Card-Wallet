# ADR 0006: Parallel agents in worktrees, integrated by a lead

- **Status:** Accepted (approved 2026-12-13)
- **Date:** 2026-12-20

## Context

Phase 2 has several independent pieces: engine modules, card-data research, community/admin, recommendations, planner and trackers. Building them one at a time is slow. The project rule is to commit directly on `main` with no pull requests.

## Decision

- **A lead (the main session) plans each wave, sets file boundaries, and reviews and integrates.** Up to three agents build in parallel per wave.
- **Each agent works in its own git worktree on a temporary local branch.** Branches are never pushed and no PRs are opened. The lead rebases each onto `main` and fast-forwards, so the history stays linear Conventional Commits on `main`.
- **`docs/AGENTS.md` holds the shared rules:** setup, file boundaries, gates, commits and the report format. Task prompts stay short.
- **Collisions are designed out:**
  - Each agent gets its own test database (via `TEST_DATABASE_URL`, which turbo passes through).
  - Migration numbers are reserved per agent.
  - Shared files (routers index, models index, header, generated client, docs) get only small additive edits. The lead resolves them and regenerates the client at merge.
- **The lead verifies each merge:**
  - targeted review of shipped-code diffs and security-sensitive code
  - spot-checks of hand-computed numbers
  - the full suite once per merge, with the database
  - smoke tests against the running API with real catalog data
  - CI green before the next merge

## Consequences

- Waves finish much faster, and each agent's work is reviewed before it lands.
- Integration costs a little: re-chaining migrations, regenerating the client, resolving additive conflicts.
- Agents only see their own slice. Cross-cutting issues (e.g. a schema enum not updated when a new value was added) can slip through unit tests and show up only with real data. That's why the lead runs a live sweep over the real catalog after merging (the lifetime-cap fix, 2026-12-14).
