# 50-user office-server test: runbook

Status: **not yet run.** Waiting for the office Windows server. Nothing here touches live data.

## Before the day
- [ ] Server ready: Windows, PostgreSQL 18, service auto-start, UPS, office network.
- [ ] A copy of the fictional sandbox firm loaded (about 600 companies). No real client data.
- [ ] Backup and restore rehearsed once; note the time each takes.
- [ ] Automatic rollover **off**.

## Steps and pass marks
| Step | What | Pass mark |
|---|---|---|
| 1 | 10 pilot staff use the system normally for a day | No Critical or High defect |
| 2 | 50 users reading pages with realistic pauses: `node scripts/load/read-load.mjs` | Common pages p95 2 s or less, routine saves p95 3 s or less, no server errors |
| 3 | Same, with saves and edits across roles (timesheet entries, notes, stage moves, two people editing one job) | No lost or duplicate records; stale saves are refused with a clear message |
| 4 | Soak: `SOAK_MIN=60` with the scheduler and daily tasks running, one burst of all 50 users, then recovery | p95 stays within the pass marks; memory and CPU steady; no errors |
| 5 | Restart the server and the database service | Users can sign in again; nothing acknowledged is lost |
| 6 | Restore a backup into a spare database | Row counts match; app opens |

## Record
Private results only: timings (median, p90, p95), errors, CPU, memory, disk, database connections, and the restore and restart times.
