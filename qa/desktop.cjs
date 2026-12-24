const { _electron } = require('playwright-core'),
  fs = require('fs'),
  path = require('path'),
  os = require('os'),
  assert = require('node:assert/strict')
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'desk-ui-'))
const opts = {
  executablePath: process.env.BUILD || require('electron'),
  args: [...(process.env.BUILD ? [] : [process.cwd()]), '--user-data-dir=' + dir],
  timeout: 18000,
}
let a,
  p,
  errors = []
async function open() {
  a = await _electron.launch(opts)
  p = await a.firstWindow()
  p.on('pageerror', (e) => {
    errors.push(e.message)
    console.log(e.message)
  })
  p.on('dialog', async (d) => {
    if (d.type() === 'alert') errors.push(d.message())
    console.log('Dialog', d.message())
    await d.accept()
  })
  p.setDefaultTimeout(4500)
  await p.locator('#dashView').waitFor()
}
const click = (t) => p.getByText(t, { exact: true }).first().click()
const fill = (id, v) => p.fill('#' + id, String(v))
const wait = (t) => p.getByText(t, { exact: false }).first().waitFor()
async function run() {
  fs.writeFileSync(
    path.join(dir, 'settings.json'),
    JSON.stringify({ ...require('../settings.example.json'), mode: 'demo' }),
  )
  await open()
  await click('Automation center')
  await p.check('#remove')
  await p.check('#monitor')
  await click('Save settings')
  await p.waitForTimeout(350)
  await click('＋ Create listing')
  await fill('title', 'Green coat')
  await fill('price', 65)
  await fill('cost', 20)
  await fill('bin', 'A2')
  await p.setInputFiles('#files', {
    name: 'photo.png',
    mimeType: 'image/png',
    buffer: await p.screenshot(),
  })
  await click('Crop')
  await click('Apply crop')
  await click('Poshmark')
  await click('Mercari')
  await wait('Draft saved')
  await click('Save & continue')
  await click('Simulate publish everywhere')
  await wait('Simulate sale on Mercari')
  await click('Simulate sale on Mercari')
  await fill('fees', 5)
  await click('Save sale')
  await wait('Removed')
  await click('Sales & profits')
  await wait('$40.00')
  await click('Activity history')
  await wait('sold on Mercari')
  await click('Settings')
  await click('Back up now')
  await p.waitForTimeout(250)
  await click('Inventory')
  await p.locator('#list button').first().click()
  await click('Return')
  await wait('1 available')
  await click('Stop automation')
  await wait('Resume automation')
  await click('Settings')
  await click('Restore')
  await p.locator('#dashView').waitFor()
  await click('Inventory')
  await wait('0 left')
  await a.close()
  await open()
  await wait('Automation stopped')
  await click('Sales & profits')
  await wait('$40.00')
  await click('＋ Create listing')
  await fill('title', 'Blouse')
  await fill('quantity', 3)
  await fill('price', 12)
  await click('Depop')
  await click('Save & continue')
  await click('Record sale')
  await p.selectOption('#market', 'Depop')
  await fill('units', 2)
  await fill('amount', 24)
  await click('Save sale')
  await wait('1 available')
  await click('Dashboard')
  await wait('Blouse')
  await click('Marketplaces')
  await click('Bulk tools')
  await click('Inventory')
  await p.fill('#q', 'Blouse')
  await p.check('#pick')
  await click('Edit selected')
  await fill('bin', 'B5')
  await click('Save changes')
  await wait('B5')
  const csv = await p.evaluate(() => parseCSV('title,price,sku\n"Item, two",10,Q1'))
  assert.equal(csv[0].title, 'Item, two')
  assert.deepEqual(errors, [])
  console.log('Desktop scenarios passed')
}
run()
  .catch(async (e) => {
    console.error(e)
    if (p && !p.isClosed()) console.log((await p.locator('body').innerText()).slice(-950))
    process.exitCode = 1
  })
  .finally(async () => {
    await a?.close()
    fs.rmSync(dir, { recursive: true, force: true })
  })
