# Work log · baseline 48cf3fc
## Audit
- Electron main process owns Chromium sessions, settings, an in-memory promise chain and a two-minute timer. Exit stops it. Work in flight is lost. A failed initial submission blocks the whole item. Retries ignore rate limits. A long network call also blocks status and stop.
- IndexedDB holds photo-heavy inventory while a separate JSON file holds order state. No atomic stock transition, no payment identity ledger, no migration or combined restore. Every poll scans removed listings. A title or DOM status is insufficient proof. Missing legacy item IDs, multi-unit orders, revised orders and duplicate associations need explicit handling.
- API clients assumed a successful write meant success, treated WooCommerce processing without payment evidence as paid, discarded quantities, and stored tokens unencrypted. Browser automation was tested only against synthetic English forms. Scripted page actions lack verified marketplace authorization. Site-specific failures cannot be diagnosed conclusively without seller evidence.
- The editor and reports hardcode one unit, one sale and one asking price. Bulk tools use local XLSX and ZIP libraries. Electron has no native prompt support. The most recent GitHub release tests only the updater. Existing demo, live, browser and update paths must stay separate.
## Priority checklist
- [x] Inventory, UI, network, scheduler, update and packaging audit.
- [x] Durable storage, migration, backups and credential protection.
- [x] Serialized worker, explicit opt-ins, retries, stop and recovery.
- [x] Paid order ledger, verification, quantities, exceptions and recovery.
- [x] Dashboard, connections, assisted publishing, drafts and reports.
- [x] Isolated tests, packaged smoke checks, recovery and handoff.

## Remaining release gates
- [ ] Obtain sandbox or otherwise authorized account evidence for every live connector. Check policy IDs, token expiry, real order paging, rate limits, listing readback and end states.
- [ ] Native Windows runtime, upgrade and rollback checks. Sign distributables before wider rollout.
- [ ] Test large photo libraries, all settings, keyboard navigation and additional desktop sizes on user hardware. No dedicated mobile application.
- [ ] Additional approved marketplace partnerships for unattended posting, sharing, offers and relisting. No permission assumed.
- [ ] Extend partial stock propagation, partial refunds, comparable pricing and marketplace-specific AI. Test local vision model independently.
- [x] Owner approved publication of 2.3.0. See GitHub Releases for build status.
