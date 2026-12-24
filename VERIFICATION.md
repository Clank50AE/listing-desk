# Listing Desk 2.3.0 — engineering handoff

## Scope and evidence
The starting point was public commit 48cf3fc. All app tests ran in throwaway profiles. No real seller data was migrated and no seller requests, purchases, posts, discounts, offers or removals were made. Testing was performed on the local release candidate before publication.

## Root causes
Inspection showed that exit discarded the promise queue, a fixed timer had no durable schedule, and a partially completed item blocked all subsequent sites. An ID alone was treated as a successful publication. HTTP responses to removal commands were trusted without checking the store afterward. A set of IDs lost order identities, quantities and amounts. Previously, a WooCommerce processing status alone could be interpreted as payment. Inventory, saved links and sales could disagree after a crash. Unsupported page scripts depended on generic field labels and incomplete order tables. These are code-level causes. No authenticated store was available to reproduce account-specific issues.

## Behavior of the candidate
- One SQLite store per mode, serialized main-process worker, journaled sale and stock changes, opt-in jobs, local schedules, background tray mode, structured history, verified-task heartbeat and stop controls. A request already sent can still be processed after stop.
- Each supported publication or removal is read back. Partial writes go to review. Never retry a publish command blindly. Verify saved IDs, available quantity, title and price with your seller account. Readback confirms identity and listing state, not every attribute, price or photo.
- Order line keys suppress replays. Duplicate links, reversals, missing identities and oversales are held for review. A return restores local units, never issues a refund. Review stock on every site if a multi-unit item partially sells.
- Manual websites remain assisted. A website sign-in does not grant API permissions. Generic browser post and remove scripts were retired from the live worker. The built-in browser, photo staging, draft exports and navigation remain.
- Credentials are encrypted through the operating system when supported. On an insecure or inaccessible keyring, connectors fail closed. Input files and local inventory backups remain private user data. Back them up separately.

## Verification results
- 20/20 Node tests passed. Coverage includes stable updater settings and offline failure, migration, transactional imports, scheduled jobs, crash recovery, duplicate prevention, pause/resume/cancel, abort, backoff, payment evidence, HTTP 401 and 429, stock, reversal flags, removal readback, backup restoration, credential handling with a mock keyring, mocked product import and price reduction, and simulated eBay and Etsy results.
- Linux Electron source and packaged application tests passed. The desktop scenario exercised listing creation, photo cropping, simulated publication and sale, verified simulated removal, profit, return, backup restore, restart, stock and bulk edit. The additional controls scenario used live mode without credentials to import inventory and sales CSV locally, select a year, save a template, recover a draft, check navigation and compact width, and create a backup.
- The migration scenario opened actual 2.2.0 code with a temporary practice profile, created an item and simulated link, opened 2.3.0 on that same profile, verified the association, and tested tray hide and reopen. Legacy files were retained.
- Linux AppImage and unsigned Windows NSIS package built. Runtime checks used the Linux unpacked binary produced alongside the AppImage. Windows was cross-built using electron-builder's NSIS extractor. Archive integrity passed. No Windows runtime session, code signing, OS installer upgrade or distribution update was exercised.
- See PROGRESS.md for outstanding checks. No claim of complete UI coverage, real marketplace compatibility, AI accuracy, or production readiness. No unattended live use until supported account integrations pass seller-side verification.
