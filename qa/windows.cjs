// Use the builder's NSIS uninstaller extractor on Linux build hosts without Wine.
// The uninstaller is embedded in the initial installer and need not run on this host.
const { build, Platform, Arch } = require('electron-builder')
if (process.platform === 'linux') {
  const { WineVmManager } = require('app-builder-lib/out/vm/WineVm')
  const { UninstallerReader } = require('app-builder-lib/out/targets/nsis/nsisUtil')
  const path = require('node:path')
  WineVmManager.prototype.exec = async (file) => {
    if (!file.endsWith('.exe') || !path.basename(file).startsWith('Listing-Desk-Setup-'))
      throw Error('Unexpected Windows helper')
    await UninstallerReader.exec(
      file,
      path.join(path.dirname(file), path.basename(file, 'exe') + '__uninstaller.exe'),
    )
  }
}
build({
  targets: Platform.WINDOWS.createTarget(['nsis'], Arch.x64),
  publish: 'never',
  config: { directories: { output: 'dist/windows' }, win: { signAndEditExecutable: false } },
}).catch((e) => {
  console.error(e)
  process.exitCode = 1
})
