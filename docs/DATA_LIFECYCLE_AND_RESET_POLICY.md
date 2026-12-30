# Data lifecycle, retention, and reset policy

Status: approved future architectural requirement; documentation only.
Scope: future SAM Travels Driver capabilities and every future data-owning module.
Implementation status: not implemented. This document does not add future modules or change the current reset behaviour.

## Purpose

The application must distinguish temporary operational activity from durable business information. A routine operational reset must never erase the business foundation required to operate the vehicle or calculate break-even and profitability.

Every future feature that introduces persisted data must define its data lifecycle, retention class, reset behaviour, history requirements, and relationships before implementation.

## Data lifecycle classes

Each persisted dataset or record type must declare one of these lifecycle classes in the central data registry (or its future equivalent):

| Class            | Meaning                                                                                                                                      | Default reset behaviour                                |
| ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------ |
| **Protected**    | Durable business identity, configuration, or ongoing obligations needed beyond an operational test/reset.                                    | Excluded from operational resets.                      |
| **Operational**  | Day-to-day activity and temporary workflow records that can be cleared when deliberately resetting operational activity.                     | Eligible for an explicitly selected operational reset. |
| **Historical**   | Audit trail, completed financial history, lifecycle changes, payments, corrections, and other records needed to explain past business state. | Retained; never silently discarded by a routine reset. |
| **Configurable** | Data for which the owner may choose a documented retention action.                                                                           | Requires an explicit, clearly scoped user choice.      |

A feature may own multiple datasets with different classes. Do not assign one retention class to an entire feature merely because its records appear together in the UI.

## Expected future classifications

These are planning classifications, not claims that the modules or datasets exist today.

| Future area                                                                          | Expected class                                                                         | Lifecycle requirement                                                                                |
| ------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| Driver profile and driver identity                                                   | Protected; changes may create Historical entries                                       | Preserve the profile and trace meaningful changes.                                                   |
| Vehicle profile and vehicle identity                                                 | Protected; lifecycle events are Historical                                             | Preserve acquisition, activation, sale, retirement, and odometer endpoints as applicable.            |
| Compliance and renewals                                                              | Protected for current obligations; Historical for prior periods and completed renewals | Preserve validity periods, renewal dates, amounts, status changes, and completed history.            |
| Loans and repayment schedules                                                        | Protected for active obligations; Historical for payments and schedule changes         | Preserve principal, EMI, interest allocation, outstanding balance, prepayments, and payment history. |
| Fixed and recurring expenses                                                         | Protected while obligations are active; Historical for ended periods and changes       | Preserve amount, frequency, start/end dates, association, and lifecycle history.                     |
| Day-to-day shifts, trips, fuel, fares, cancellations, and temporary workflow records | Operational, with required audit/history records classified separately                 | Eligible for deliberate operational cleanup, subject to dependency and audit rules.                  |
| Backup snapshots                                                                     | Configurable and managed independently                                                 | Retention/deletion is a separate backup action, not a side effect of operational reset.              |

The exact classification of each dataset must be reviewed when its feature is designed. The table is a default direction, not permission to erase records that are needed for legal, accounting, audit, or reconciliation purposes.

## Financial and break-even invariants

1. Active fixed obligations must remain available to the financial calculation engine independently of daily operational activity.
2. Loan EMIs, fixed expenses, and other active recurring commitments continue to accrue according to their own dates and schedules, including non-working days and personal-use days where applicable.
3. Clearing operational activity must not delete, pause, reset, or reduce an active obligation or its financial schedule.
4. Break-even calculations must be able to use durable business foundation data even when there are no operational records for a particular day or period.
5. Changes to vehicle, loan, compliance, or fixed-expense terms must preserve the prior values and effective dates needed to explain historical calculations. Do not overwrite history in a way that retroactively changes previously reported periods without an explicit correction/recalculation policy.
6. Operational records and fixed obligations must remain separate inputs. The financial engine may combine them for reporting, but an operational reset must not couple their retention.

## Reset and deletion requirements

- A routine reset defaults to operational data only.
- Protected data is excluded by default and must not be included in a broad "clear all" operation.
- Historical data is retained by default. Any exceptional purge requires a separate, explicit policy and confirmation, including an explanation of lost audit/reporting capability.
- Configurable data is handled through a separate, clearly named choice. The user must be able to understand exactly which datasets and dependent records are affected before confirming.
- Backup snapshot retention is independent from local operational reset. Deleting local operational records must not automatically delete cloud snapshots; deleting snapshots must not silently change local records.
- Before deleting operational records, the reset flow must identify dependencies, references, and any records that must be retained for integrity, reconciliation, or audit.
- Reset operations must be scoped, verifiable, and recoverable where supported. Partial completion must be reported honestly; never claim that both local and remote data are clean unless both have been checked.
- Preserve authentication, provider authorization, encryption configuration, and backup configuration unless the user explicitly chooses a separate action to disconnect or remove them.
- No feature may bypass the central lifecycle classification with an ad hoc delete-all path.

## Data registry contract for future modules

Before a module introduces persisted data, its implementation proposal must specify:

- Dataset/record identifiers and owning feature.
- Lifecycle class: Protected, Operational, Historical, or Configurable.
- Whether records are mutable, append-only, soft-deletable, or versioned.
- Retention and purge rules, including any legal/accounting constraints that have been established.
- Relationships and deletion dependencies.
- Whether records feed break-even, profitability, compliance, or other reports.
- How corrections and effective dates affect historical calculations.
- Backup/restore inclusion and schema-version behaviour.
- Which reset actions may include the dataset and what verification is required.

The registry must be the source used by reset planning and validation. Missing or unknown classifications fail closed: the dataset is not eligible for deletion until classified.

## Current implementation boundary

This is a future design requirement only. Driver profile, vehicle, compliance, loans, and fixed-expense modules described here are not being implemented by this document. The current app's existing datasets and reset operation are unchanged by this documentation update. Any later implementation change to reset behaviour requires its own reviewed code change and tests against this policy.
