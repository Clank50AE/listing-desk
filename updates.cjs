// Updates are available only in the installed Windows and Linux AppImage builds.
function startUpdates(updater, show) {
  updater.allowPrerelease = false
  updater.allowDowngrade = false
  updater.autoDownload = true
  updater.autoInstallOnAppQuit = true
  updater.on('checking-for-update', () => show('Checking for updates…'))
  updater.on('update-not-available', () => show('Up to date'))
  updater.on('update-available', (info) => show('Downloading ' + info.version))
  updater.on('update-downloaded', (info) =>
    show('Version ' + info.version + ' ready · installs on exit'),
  )
  const failed = () => show('Update unavailable · retry at next launch')
  updater.on('error', failed)
  return Promise.resolve()
    .then(() => updater.checkForUpdates())
    .catch(failed)
}
module.exports = { startUpdates }
