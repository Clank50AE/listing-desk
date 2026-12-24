// Offline integration test. All marketplace HTTPS navigation is served in memory.
const { _electron } = require('playwright-core')
const fs = require('node:fs'),
  path = require('node:path'),
  assert = require('node:assert/strict')
const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'browser-qa-'))
const sites = ['Poshmark', 'Mercari', 'Facebook Marketplace']
const urls = [
  'https://poshmark.com/listing/Test-0123456789abcdef01234567',
  'https://www.mercari.com/us/item/m123456789/',
  'https://www.facebook.com/marketplace/item/56789/',
]
let app
async function run() {
  app = await _electron.launch({
    executablePath: process.env.BUILD || require('electron'),
    args: [...(process.env.BUILD ? [] : [process.cwd()]), '--user-data-dir=' + dir],
  })
  const p = await app.firstWindow()
  p.setDefaultTimeout(6000)
  p.on('pageerror', (e) => console.error(e))
  p.on('dialog', (d) => d.accept())
  await p.waitForSelector('#dashView')
  await app.evaluate(({ session }) => {
    const partition = session.fromPartition('persist:shops')
    partition.protocol.handle(
      'https',
      () => new Response('<input id="title">', { headers: { 'Content-Type': 'text/html' } }),
    )
  })
  await p.evaluate(async (sites) => {
    localStorage.salePages = 'yes'
    await save(
      { id: 81, title: 'Test coat', price: 31, cost: 8, sites, live: [], photos: [] },
      desk,
    )
  }, sites)
  const click = (t) => p.getByText(t, { exact: true }).first().click()
  await click('Open publishing queue (3)')
  for (const [i, url] of urls.entries()) {
    await p.waitForSelector('#transfer:visible')
    await app.evaluate(async ({ BrowserWindow }) => {
      const wc = BrowserWindow.getAllWindows()[0].contentView.children[0].webContents
      wc.focus()
      await wc.executeJavaScript("document.querySelector('input').focus()")
      wc.sendInputEvent({ type: 'keyDown', keyCode: '1', modifiers: ['control', 'shift'] })
      wc.sendInputEvent({ type: 'keyUp', keyCode: '1', modifiers: ['control', 'shift'] })
    })
    let value
    for (let n = 0; n < 20; n++) {
      value = await app.evaluate(({ BrowserWindow }) =>
        BrowserWindow.getAllWindows()[0].contentView.children[0].webContents.executeJavaScript(
          "document.querySelector('input').value",
        ),
      )
      if (value) break
      await p.waitForTimeout(50)
    }
    assert.equal(value, 'Test coat')
    await app.evaluate(
      ({ BrowserWindow }, url) =>
        BrowserWindow.getAllWindows()[0].contentView.children[0].webContents.loadURL(url),
      url,
    )
    await p.getByText(/Check listing ID/).waitFor()
    await click('Link published page')
    await p.waitForFunction((n) => items[0].live.length === n, i + 1)
  }
  await click('Browser')
  await p.locator('#sidebar').getByText('Mercari', { exact: true }).click()
  await p.waitForFunction(
    () => document.querySelector('#address').textContent === 'https://www.mercari.com/',
  )
  await app.evaluate(
    ({ BrowserWindow }, url) =>
      BrowserWindow.getAllWindows()[0].contentView.children[0].webContents.loadURL(url),
    urls[1] + '?tracking=source',
  )
  await p.locator('#matchedSale').click()
  assert.equal(await p.inputValue('#market'), 'Mercari')
  await click('Save sale')
  await p.waitForFunction((url) => document.querySelector('#address').textContent === url, urls[0])
  assert.deepEqual(await p.evaluate(() => queue.map(([m]) => m)), [sites[0], sites[2]])
  await click('Confirm removed')
  await p.waitForFunction((url) => document.querySelector('#address').textContent === url, urls[2])
  await p.locator('#done').click()
  await click('Dashboard')
  await click('Review removals')
  await click('Queue all removals')
  await p.waitForFunction((url) => document.querySelector('#address').textContent === url, urls[2])
  await click('Confirm removed')
  await p.waitForFunction(() => items[0].live.length === 0)
  assert.deepEqual(await p.evaluate(() => items[0].live), [])
  console.log('Offline three-market browser sequence passed')
}
run()
  .catch((e) => {
    console.error(e)
    process.exitCode = 1
  })
  .finally(async () => {
    await app?.close()
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3 })
  })
