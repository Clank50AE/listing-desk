# Listing Desk

Desktop inventory, cross-listing and sales tracking for individual resellers. Keep photos, costs and listing links on your computer. Review profit by marketplace and manage the remaining listings when one sells.

[Download the latest release](https://github.com/Clank50AE/listing-desk/releases/latest) · [Setup and limitations](README.txt)

## Install and update

- **Windows x64** — Download and run the Setup executable.
- **Linux x86_64** — Save the AppImage in a writable folder, make it executable and run it.
- **Upgrading from the 2.1 portable build** — Back up inventory and the settings folder, close the old copy, then install the new build once. Use the same operating system account. Check the inventory and connections before posting. Avoid running two versions at the same time.

Installed builds check this repository for newer stable releases at each launch. The window title shows the result. The app downloads an available update in the background, verifies the release metadata checksum and installs on normal exit. Open the app again to use the new version. Offline checks do not prevent startup. Source runs and unpacked Linux builds do not auto-update.

Builds are unsigned. Checksums detect damaged downloads but cannot protect against a compromised release publisher. Only use releases from this repository.

## Before posting

New installations start in **live mode** with connectors off. Switch to practice mode in Connections for simulations. Embedded marketplace pages are real in both modes. API and browser connectors are experimental. Review each marketplace's rules and verify all results. Browser tests used local examples, not actual seller transactions. The app must stay running for monitoring. Off-screen orders and cash sales can be missed. Review other listings after every sale.

Never commit settings, inventory, backups, cookies or credentials. Keep the local data folder private.

## Development

Use Node.js 24. Run `npm ci`, `npm test`, then `npm start`. Build an installer for the current platform with `npm run dist -- --x64`.

## Publishing an update

On main, bump the stable version with `npm version patch --no-git-tag-version`, commit the code and both package files, and push. The Desktop release workflow builds Windows and Linux, runs tests and publishes both packages with their update metadata as a single GitHub Release. Existing versions are never overwritten. Avoid modifying a published release. Fix problems by shipping a higher version.

The bundled ExcelJS and fflate libraries retain their license notices in this repository.
