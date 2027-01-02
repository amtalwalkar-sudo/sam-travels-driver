# Test PWA backup acceptance record

> Historical record from 2026-12-31. At that time the Test PWA was served from the legacy `environment/test` branch. This is evidence of the user-observed PWA recovery cycle only; it does not define the current release architecture. See the approved [one-`main` release architecture decision in PR #71](https://github.com/amtalwalkar-sudo/sam-travels-driver/pull/71).

**Status: PWA manual recovery cycle PASSED (user-observed).**  
**Environment:** Test only — Pages branch `environment/test`, Test Worker `sam-travels-backup-test`, Test Dropbox app `Sam Travels Driver Backup Test`.  
**Recorded:** 2026-12-31  
**Code baseline before this record:** `4ea060b14869164b7901f78419e4c0d97e6f22a9`

This record documents the end-user Test PWA backup/recovery cycle. It does not certify native Android cloud backup or Production provisioning.

## Manual acceptance passed

The user completed the following sequence in the Test PWA:

1. Connected Dropbox successfully; the UI confirmed the encrypted backup service was authorized.
2. Started an active shift (start odometer 12,345 km).
3. Restored snapshot `cf7d1eaf-669f-4cc0-a95d-6d07d666acfe`; the UI confirmed a verified restore and the active shift/odometer were present.
4. Ran **Back up now**; the UI reported `Backup verified. 3 snapshots retained.` The new snapshot was `32abe20e-e84a-45bc-98a7-2bc2616a98bb`.
5. Used the Test-only local data reset; the UI confirmed local Test records were cleared and verified, all 3 Dropbox snapshots were preserved, and Dropbox remained connected.
6. Restored again after the local reset; the UI confirmed verified restoration of `32abe20e-e84a-45bc-98a7-2bc2616a98bb`, including the same active shift and odometer.

**Acceptance result:** The Test PWA completed the user-visible connect → restore → verified backup → local reset (cloud snapshots preserved) → restore-after-reset cycle.

## Automated coverage present in the Test branch

The Test branch includes automated coverage for:

- PWA snapshot capture of operational records, operation receipts, recoverable drafts, and pending work.
- Consistent snapshot boundaries and restore journaling/recovery.
- Package inventory, schema/version and checksum validation; rejection of corrupt or incomplete packages.
- Restore read-back verification, rollback on failed replacement, and fail-closed handling when rollback also fails.
- Dropbox OAuth/session ownership and authorization controls.
- Encrypted upload, remote read-back verification, listing and download.
- Idempotent upload retries, rejection of corrupted/unauthenticated remote objects, and 30-snapshot retention behavior.

At the pre-record baseline `4ea060b14869164b7901f78419e4c0d97e6f22a9`, GitHub Actions reported both **CI** (run `52866843013`) and **Android Build** (run `52866843017`) completed successfully. This is repository/CI evidence, not a substitute for the manual acceptance above.

## Not established by this record

- Native Android Dropbox connection, scheduled backup, upload, and restore have **not** been physically accepted on the Android app.
- PWA automatic daily/opportunistic backup timing has not been independently proven by waiting through a full due interval; the manual **Back up now** path was accepted.
- Physical replacement-device recovery, Dropbox key-escrow continuity/restore drill, and key-rotation operations have not been completed as live operational drills.
- Production Worker/Dropbox provisioning and Production backup acceptance are outside this Test record.
- This record does not certify overall Production release readiness.

## Release decision still required

Decide whether native Android Dropbox backup is a mandatory release requirement. If the initial supported release is explicitly PWA-only, this Test PWA result can support that narrower scope, subject to the remaining security/provisioning gates. If the Android app is part of the release promise, native Android backup must be tested before claiming backup parity.

No Production code, deployment, Dropbox data, or installed Android app was changed as part of this acceptance record.
