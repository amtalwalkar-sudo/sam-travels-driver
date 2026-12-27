# Mandatory pre-change guardrail contract

Status: **MANDATORY — applies before every repository modification**
Applies to: `feature/driver-acceptance-final`, PR #42, and all work performed by the assistant on this repository.
Authority: This contract enforces (and does not expand) `docs/IMPLEMENTATION_EXECUTION_PLAN.md`.

This is a required operating procedure, not optional advice. Before every code, test, configuration, workflow, or documentation change, the assistant must complete the applicable checks below. A previous check does not authorize a later change: repeat the preflight against the current branch head before each new change set.

## 1. Pre-change gate — no edit before all checks pass

### 1.1 Verify repository state

- Read the current PR #42 metadata and verify it is open, draft, and unmerged.
- Verify the target branch is exactly `feature/driver-acceptance-final`.
- Read the current branch HEAD SHA. Do not rely on a remembered or previously reported SHA.
- Check workflow runs and required status checks for that exact SHA.
- Identify any running, failed, cancelled, skipped, or missing required checks. Never describe them as green.
- If the branch, PR state, or head differs unexpectedly, stop and report the discrepancy before editing.

### 1.2 Re-read the controlling decisions

- Read `docs/IMPLEMENTATION_EXECUTION_PLAN.md`.
- Read this contract.
- Read the relevant current roadmap/decision/workflow documents when the proposed change touches their subject.
- The frozen plan controls scope. A new idea, convenience, preferred pattern, or opportunity noticed while editing does not authorize extra work.

### 1.3 Inspect the actual implementation

- Read the current production implementation and directly related tests at the verified branch head.
- Trace the real call path, persistence boundary, transaction/receipt behavior, lifecycle, and platform boundary relevant to the issue.
- Inspect existing fixtures/helpers and reuse them where appropriate.
- Do not infer file contents, APIs, schema history, or test coverage from old notes, filenames, comments, or previous assistant summaries.
- If required evidence cannot be obtained, do not guess. Stop and ask or report the blocker.

### 1.4 Write a change justification before editing

For the proposed change, identify:

1. The exact defect, missing proof, or frozen acceptance criterion being addressed.
2. The observable evidence that demonstrates the gap.
3. The smallest cohesive set of files and behavior needed.
4. Why each proposed file must change.
5. The regression tests that will prove the intended result and protect existing behavior.
6. The exact checks that will be run before the change is considered complete.

Every changed file must have a direct reason tied to the current delivery's acceptance criteria. If a file has no direct reason, remove it from the change set.

## 2. Scope and design guardrails

- Preserve the accepted driver workflow, action availability, form fields/layout/focus, gestures, timers, and submission semantics.
- Keep `DriverOperationsEngine` as the single business authority. Never fork or duplicate its rules.
- Keep Android SQLite as the sole authoritative Android operational database.
- Preserve operation IDs, idempotency, receipt interpretation, transaction atomicity, and same-connection multi-table transactions.
- Never turn an uncertain or failed write into success; never clear a draft before confirmed durable commit.
- Never introduce a second database, speculative abstraction, framework, message broker, event-sourcing system, cloud dependency, or future product feature without explicit user approval.
- Do not refactor because a file is large, old, or already open. File size and aesthetic preference are not defects.
- Prefer the existing implementation, contracts, fixtures, and test harness when they satisfy the requirement.
- Make the largest cohesive change that can be reviewed and tested as one unit; do not bundle unrelated work merely to make a batch larger.

### Delivery 1 extraction exception

During Delivery 1, architectural extraction is allowed only when it directly enables a demonstrated persistence/recovery fix or makes that exact behavior testable.

Before any such extraction, explicitly answer all four questions:

1. What concrete persistence/recovery defect or untestable boundary exists?
2. Why does the current boundary prevent a reliable fix or proof?
3. What is the smallest extraction that removes that obstacle?
4. Which regression tests prove behavior is unchanged?

If any answer is missing, defer the extraction to Delivery 2 or do not perform it. No unrelated refactoring is allowed.

## 3. Change execution gate

- Make changes only on `feature/driver-acceptance-final`, after verifying the current head.
- Keep PR #42 open, draft, and unmerged. Never merge, close, or convert it to ready-for-review.
- Keep the change set cohesive and limited to the pre-approved scope.
- Add or update tests for every changed behavior and for relevant failure/retry/recovery paths.
- Do not weaken assertions, delete meaningful tests, hide failures with arbitrary sleeps, or add broad retries to make CI pass.
- A bounded retry is acceptable only for a demonstrated transient synchronization boundary, with the final durable outcome still asserted.
- Do not change accepted user-visible behavior as an incidental consequence of extraction.
- If implementation reveals a new requirement, unexpected coupling, destructive migration risk, data-loss risk, or scope expansion, stop before broadening the change and ask the user.

## 4. Post-change verification gate

Before reporting a change complete:

1. Inspect the full diff, including every changed path.
2. Confirm every changed file was justified by the pre-change gate.
3. Run focused tests for the changed boundary.
4. Run the applicable full TypeScript checks/tests/build.
5. Run applicable Android unit tests, instrumentation tests, and APK build.
6. Verify relevant existing workflow/form regression tests remain intact and pass.
7. Commit/push only to the authorized branch and verify the resulting exact HEAD SHA.
8. Inspect GitHub Actions runs for that exact SHA.
9. A required workflow is green only when its status is `completed` and conclusion is `success`.
10. Fix failures before starting unrelated work or the next delivery.

If a check is unavailable or still running, report it as pending. If it fails, diagnose whether the cause is product code, test setup, environment, or flaky synchronization; do not relabel it as success.

## 5. Truthful reporting requirements

Every implementation report must state:

- Starting branch and exact starting SHA.
- Exact problem and acceptance criterion addressed.
- Changed files and the reason each changed.
- Tests/checks actually run and their results.
- Exact resulting commit SHA.
- Exact required CI workflow status for that SHA, including run IDs where available.
- What production behavior was changed, if any.
- What accepted behavior and architecture were deliberately preserved.
- What remains unverified, especially process-death, reboot, physical-device, signing, and in-place-update checks.

Never claim:

- A file was changed unless the write/commit was confirmed.
- Tests passed unless they were actually run and passed.
- CI is green based on an older SHA, an in-progress run, or a partial set of checks.
- Emulator/in-process coverage proves real process death or physical-device behavior.
- Physical acceptance occurred unless the actual phone was tested.

## 6. Mandatory stop-and-ask conditions

Stop and ask the user before proceeding when:

- A change alters an accepted driver workflow or visible form behavior.
- The frozen plan does not authorize the requested work.
- A new database, cloud service, destructive migration, data deletion, or loss of recovery compatibility is proposed.
- An abstraction cannot be tied to a demonstrated defect or acceptance test.
- A test can pass only by weakening a meaningful assertion or suppressing a real failure.
- The implementation cannot preserve transaction atomicity, idempotency, or confirmed-commit semantics.
- The target branch/PR state is unexpected or the working baseline is unclear.
- A new feature or deferred scope is required.

When blocked, explain the evidence, the risk, and the smallest decision needed. Do not silently choose a broader design.

## 7. Before-every-change checklist

The assistant must be able to answer **yes** to each applicable item before editing:

- [ ] Current PR is open, draft, and unmerged.
- [ ] Target branch is the authorized branch.
- [ ] Current branch HEAD SHA is freshly verified.
- [ ] CI/status for that exact SHA has been inspected and accurately classified.
- [ ] Frozen execution plan and this contract have been read.
- [ ] Relevant production code and existing tests have been inspected at current HEAD.
- [ ] Exact defect/acceptance criterion and supporting evidence are stated.
- [ ] Every proposed file has a direct scope justification.
- [ ] Any Delivery 1 extraction passes all four extraction questions.
- [ ] Regression tests and verification commands are identified.
- [ ] No unrelated refactor, feature expansion, or workflow change is included.

If any applicable item is **no** or **unknown**, do not edit.

## 8. Final binding rule

This contract is mandatory for the assistant before every repository change, including follow-up edits made while fixing a failed test or CI run. A failed verification does not waive the pre-change gate; re-check the current head, scope, relevant files, and justification before the corrective edit.

The frozen implementation plan defines **what** work is authorized. This guardrail contract defines **how** the assistant is allowed to make that change. Neither may be bypassed without the user's explicit approval.

PR #42 remains open, draft, and unmerged until the user explicitly directs otherwise after the required acceptance evidence.

## Mandatory stage-close documentation gate

This gate is mandatory whenever a defined stage/delivery is completed:

- Before starting the next stage, update `docs/IMPLEMENTATION_EXECUTION_PLAN.md` with the completed stage's status, verified evidence, deferred items, and approved deviations.
- Update `docs/ROADMAP.md` to reflect the actual current checkpoint and the next authorized stage.
- Update relevant supporting documentation (architecture, persistence, tests, lifecycle, release, or other affected docs) when the completed work changes their facts or operating instructions. Do not make unrelated documentation edits or create redundant documents.
- Record the exact completion SHA, tests actually run, CI run IDs/conclusions, and outstanding lifecycle/physical-device proof. Keep automated, process-death/reboot, and physical-device evidence distinct.
- Review the documentation diff, commit the updates, and verify the resulting commit's required CI before beginning the next stage.
- A partial stage stays marked partial; do not advance its checkpoint or describe it as complete.
- This is a stage-boundary requirement, not a requirement to create documentation commits after every small task inside a stage.

If the code passes but the required stage documentation has not been updated and verified, the stage is not closed and the next stage must not start.
