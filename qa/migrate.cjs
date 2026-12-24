const { _electron } = require('playwright-core'),
  fs = require('fs'),
  path = require('path'),
  os = require('os'),
  assert = require('node:assert/strict')
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'migration-'))
let app
async function open(root) {
  app = await _electron.launch({
    executablePath: require('electron'),
    args: [root, '--user-data-dir=' + dir],
    timeout: 15000,
  })
  let p = await app.firstWindow()
  p.setDefaultTimeout(6500)
  p.on('pageerror', console.error)
  p.on('dialog', (d) => {
    console.log(d.message())
    d.accept()
  })
  return p
}
async function run() {
  fs.writeFileSync(
    path.join(dir, 'settings.json'),
    JSON.stringify({ ...require('../settings.example.json'), mode: 'demo' }),
  )
  let p = await open(process.argv[2])
  const click = (t) => p.getByText(t, { exact: true }).first().click()
  await click('Create first listing')
  await p.fill('#title', 'Vintage red bag')
  await p.fill('#price', '38')
  await click('Poshmark')
  await click('Save & continue')
  await click('Simulate publish everywhere')
  await p.getByText('Simulate sale on Poshmark').waitFor()
  await app.close()
  p = await open(process.cwd())
  await p.locator('#dashView').waitFor()
  await click('Inventory')
  await p.getByText('Vintage red bag', { exact: true }).waitFor()
  await p.locator('#list button').first().click()
  await p
    .getByText(/Poshmark · Live/)
    .first()
    .waitFor()
  await click('Automation center')
  if (await p.evaluate(() => native.control('tray'))) {
    await p.check('#background')
    await click('Save settings')
    await p.waitForTimeout(400)
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close())
    assert.equal(
      await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isVisible()),
      false,
    )
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].show())
    console.log('Tray close and reopen passed')
  }
  console.log('2.2.0 migration passed')
}
run()
  .catch((e) => {
    console.error(e)
    process.exitCode = 1
  })
  .finally(async () => {
    if (app) await app.close()
    fs.rmSync(dir, { recursive: true, force: true })
  })
