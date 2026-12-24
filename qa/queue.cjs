const { _electron } = require('playwright-core')
const fs = require('node:fs'),
  path = require('node:path'),
  assert = require('node:assert/strict')
const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'queue-qa-'))
let app, p
const errors = []
async function launch() {
  app = await _electron.launch({
    executablePath: process.env.BUILD || require('electron'),
    args: [...(process.env.BUILD ? [] : [process.cwd()]), '--user-data-dir=' + dir],
  })
  p = await app.firstWindow()
  p.setDefaultTimeout(5500)
  p.on('pageerror', (e) => errors.push(e.message))
  p.on('dialog', (d) => d.accept())
  await p.waitForSelector('#dashView')
  await app.evaluate(({ session }) => {
    session
      .fromPartition('persist:shops')
      .protocol.handle(
        'https',
        () =>
          new Response('<input><textarea></textarea><input>', {
            headers: { 'Content-Type': 'text/html' },
          }),
      )
  })
}
const click = (s) => p.getByText(s, { exact: true }).first().click()
async function run() {
  await launch()
  await p.evaluate(async () => {
    const rows = [1, 2, 3].map((id) => ({
      id,
      title: 'Coat ' + id,
      price: 30,
      cost: 5,
      prices: { Mercari: 36 },
      desc: 'Wool',
      sites: ['Mercari'],
      photos: [],
      live: [],
    }))
    await change('save', { rows })
    homePage()
  })
  await p.check('#pick')
  await click('Queue in browser')
  await p.waitForSelector('#transfer:visible')
  const ids = await p.evaluate(() =>
    JSON.parse(localStorage.getItem('listing-desk-browser-run-v1')).rows.map((x) => x.id),
  )
  assert.equal(ids.length, 3)
  for (let i = 0; i < 3; i++) {
    await app.evaluate(async ({ BrowserWindow }, i) => {
      const w = BrowserWindow.getAllWindows()[0].contentView.children[0].webContents
      w.focus()
      await w.executeJavaScript('document.body.children[' + i + '].focus()')
      for (const type of ['keyDown', 'keyUp'])
        w.sendInputEvent({ type, keyCode: 'Space', modifiers: ['control', 'shift'] })
    }, i)
    await p.waitForFunction(
      (i) =>
        document
          .querySelector('#quickField')
          .textContent.includes(['description', 'price', 'Check the fields'][i]),
      i,
    )
  }
  const values = await app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0].contentView.children[0].webContents.executeJavaScript(
      'Array.from(document.body.children,x=>x.value)',
    ),
  )
  assert.deepEqual(values, ['Coat ' + ids[0], 'Wool', '36'])
  await click('Restart fields')
  await p.waitForFunction(() => document.querySelector('#quickField').textContent.includes('title'))
  await app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0].contentView.children[0].webContents.loadURL(
      'https://www.mercari.com/us/item/m987654321/',
    ),
  )
  await click('Link published page')
  await p.waitForFunction((id) => current?.id === id, ids[1])
  await p.click('#done')
  await p.evaluate(async (id) => {
    await change('save', { rows: [{ ...byId(id), price: 60 }] })
  }, ids[1])
  await app.close()
  await launch()
  await click('Resume queue')
  await p.waitForSelector('#transfer:visible')
  assert.equal(await p.evaluate(() => current.id), ids[2])
  await click('Skip item')
  assert.equal(await p.evaluate(() => localStorage.getItem('listing-desk-browser-run-v1')), null)
  await click('＋ Create listing')
  await p.fill('#title', 'Another coat')
  await p.fill('#price', '15')
  await p.locator('#form label.market').filter({ hasText: 'Mercari' }).click()
  await click('Save & open browser queue')
  await p.waitForSelector('#transfer:visible')
  assert.equal(await p.evaluate(() => current.title), 'Another coat')
  assert.deepEqual(errors, [])
  console.log(
    'Quick fields, site price, advance, restart, changed stock, skip and save-to-browser passed',
  )
}
run()
  .catch(async (e) => {
    console.error(e, errors)
    if (p && !p.isClosed()) console.log((await p.locator('body').innerText()).slice(-520))
    process.exitCode = 1
  })
  .finally(async () => {
    await app?.close()
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3 })
  })
