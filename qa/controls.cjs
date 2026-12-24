const { _electron } = require('playwright-core')
const fs = require('fs'),
  os = require('os'),
  path = require('path'),
  assert = require('node:assert/strict')
const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'desk-controls-'))
let app
async function run() {
  const desktop = process.env.BUILD
  app = await _electron.launch({
    executablePath: desktop || require('electron'),
    args: [...(desktop ? [] : [process.cwd()]), '--user-data-dir=' + folder],
    timeout: 18000,
  })
  const p = await app.firstWindow(),
    errors = []
  p.on('pageerror', (e) => errors.push(e.message))
  p.on('dialog', async (d) => {
    if (d.type() === 'alert') errors.push(d.message())
    await d.accept()
  })
  p.setDefaultTimeout(7500)
  await p.locator('#dashView').waitFor()
  const click = (t) => p.getByText(t, { exact: true }).first().click()
  const wait = (t) => p.getByText(t).first().waitFor()
  const file = async (label, text) => {
    let promise = p.waitForEvent('filechooser')
    await click(label)
    let f = await promise
    await f.setFiles({ name: 'input.csv', mimeType: 'text/csv', buffer: Buffer.from(text) })
  }
  await click('Inventory')
  await file('Import CSV', 'sku,title,price,cost,sites\nD1,Summer shirt,32,12,Depop')
  await wait('Summer shirt')
  await click('Sales & profits')
  await file(
    'Import sales CSV',
    'sale_id,date,sku,market,units,revenue,fees,shipping,packaging,estimated\nQ1,2026-09-21,D1,Depop,1,30,3,2,1,no',
  )
  await wait('$12.00')
  await p.selectOption('#period', '2026')
  await wait('$12.00')
  await click('＋ Create listing')
  await p.fill('#title', 'Travel tote')
  await p.fill('#price', '100')
  await p.fill('#size', 'medium')
  await click('Mercari')
  await click('Save template')
  await wait('Draft saved')
  await click('Dashboard')
  await click('＋ Create listing')
  await click('Resume saved draft')
  assert.equal(await p.inputValue('#title'), 'Travel tote')
  await click('Save & continue')
  await wait('Open publishing queue')
  await click('Cross-list')
  await wait('Travel tote')
  await click('Marketplaces')
  await wait('Assisted publishing')
  await click('Automation center')
  await click('Check orders now')
  await click('Verify listings now')
  await click('Settings')
  await click('Back up now')
  await wait('Restore')
  await click('Activity history')
  await wait('Imported 1')
  await click('Dashboard')
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(790, 760))
  await p.waitForTimeout(350)
  assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  assert.deepEqual(errors, [])
  console.log(
    'CSV, year filter, draft recovery, template save, navigation, backup and compact layout passed',
  )
}
run()
  .catch((e) => {
    console.error(e)
    process.exitCode = 1
  })
  .finally(async () => {
    await app?.close()
    fs.rmSync(folder, { recursive: true, force: true })
  })
