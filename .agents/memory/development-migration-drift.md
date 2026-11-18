---
name: Development migration drift
description: The development database schema is ahead of its migration journal.
---
The development database already contains schema changes newer than the recorded migration state, and the local migration command fails when it encounters those existing objects. Do not manually edit migration history or replay migrations to repair this under an unrelated feature task.

**Why:** A schema/journal mismatch can make an apparently routine migration destructive or ambiguous.

**How to apply:** Before any local migration, compare the actual schema with the journal. If they differ, stop and plan a reviewed reconciliation rather than mutating the database or journal by guesswork.
