# Regression register: Phase 0 (branch `claude/wizardly-turing-lk5kp1`)

Environment: sandbox PostgreSQL 16, synthetic data only. No live data, no production change.
Result key: PASS (automated test run), CODE (changed and type-checked, not clicked in a browser), NOT RUN.

| ID | Item | Change | Test | Result |
|---|---|---|---|---|
| QA01 | MBRS before acknowledgement | `src/lib/jobs/secretarial.ts`, job page, Secretarial list | `closing.db.test.ts` (archive test) | PASS (service); CODE (screens) |
| QA02 | New job for removed or gone company | `newJobBlocked` in `src/lib/clients/working.ts`; `createAuditJob`, `createTaxJob` | `phase0.db.test.ts` | PASS |
| QA03 | New time on a removed company's job | `src/lib/timesheet/service.ts` (add only, edits allowed) | `phase0.db.test.ts` | PASS |
| QA05 | Undo refusal hidden | `undo-button.tsx`, `group-actions.ts` | `phase0.db.test.ts` | PASS (service); CODE (button) |
| QA06 | Duplicate timesheet submit | token column and check, form hidden field | `phase0.db.test.ts` (sequential and concurrent) | PASS (service); CODE (form) |
| QA09 | Tax-only bill removes pending audit bill | `sendCompanyBill` keeps unsent part | `phase0.db.test.ts`, `billing.db.test.ts` | PASS |
| QA10 | Undo job with budget or work | `workOnJob` in `group-open.ts` | `phase0.db.test.ts` | PASS |
| QA11 | Two billing statuses | `settleBillingGroup`, `settleAuditJobBilled`, `settleTaxJobBilled` | `phase0.db.test.ts` | PASS |
| QA13 | "Not assigned" label | `group-form.tsx` | none (label) | CODE |
| QA18 | Secretarial `/timesheet` | `src/app/timesheet/page.tsx` | none | CODE |
| QA25 | Withdraw wording | `src/lib/closures/service.ts` | none | CODE |
| C2 | Master Admin rescue needs reason | `completeAdminStep`, `completeTaxAdminStep`, `AdminStepButton` | `closing.db.test.ts`, `phase0.db.test.ts` | PASS (service); CODE (form) |
| Restore | Restore test over 5 s | 60 s limit, timing measured | `restore.db.test.ts` | PASS |

Full run on this branch: tsc clean, ESLint clean, 353 unit tests, 180 database tests (44 files), production build OK, fresh migrations apply and match the schema (no drift).

| JM | Joint Managers: model, service, central permissions | `managers.ts`, `manager-of.ts`, `ClientJointManager` | `managers.db.test.ts` (7 tests) | PASS (service); NOT BUILT (screens, remaining call sites) |

Not yet done (later phases): joint Managers, Pre-Audit form, fees and sales baseline, advance plan, announcements scheduling, OT check, Away request, control-register refresh against the 206 baseline rows, real-server pilot and 50-user tests.
