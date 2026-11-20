---
name: Isolated PostgreSQL verification
description: Safe database-suite setup when Planning Center tests assume no existing connection.
---

Run opt-in database tests against a disposable local PostgreSQL cluster, not the connected development database. The development database can contain a real Planning Center connection, which invalidates isolated PCO fixtures and risks touching real project data.

**Why:** Phase 5 database suites are rollback-only and need migrations applied to a clean schema. The broader Planning Center suite also has fixture expectations that lag the current page queue (People plus Grade), so its failures must not be confused with source-selection regressions.

**How to apply:** Initialize a temporary cluster with the current OS user as its database superuser, set an explicit temporary Unix socket directory with `pg_ctl -o "-k <temp-dir>"`, apply migrations twice, then run the focused suites with `RUN_DATABASE_TESTS=1`. Report broader PCO queue-fixture failures separately; do not “fix” them as part of unrelated acceptance work.
