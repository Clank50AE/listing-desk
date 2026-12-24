const { _electron } = require('playwright-core'),
  assert = require('node:assert/strict'),
  fs = require('node:fs'),
  path = require('node:path')
const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'fill-qa-'))
let app
async function run() {
  app = await _electron.launch({
    executablePath: process.env.BUILD || require('electron'),
    args: [...(process.env.BUILD ? [] : [process.cwd()]), '--user-data-dir=' + dir],
  })
  const p = await app.firstWindow()
  p.setDefaultTimeout(5000)
  await p.waitForSelector('#dashView')
  const fixture = `<form><label>Title<input id="name"></label>
 <input type="number" aria-label="Listing Price ($)" id="asking"><input name="original_price" type="number">
 <textarea placeholder="Describe your item"></textarea>
 <label>Condition<select><option value="">Choose</option><option>Good</option></select></label>
 <input id="brand" value="Retain this"><input type="text" name="sku">
 <input id="category" role="combobox"><input id="size"><input name="color">
 <input type="file" multiple hidden accept="image/*"><button>Publish</button></form>
 <script>window.hits=0;window.sent=0;document.onchange=e=>{if(e.target.type==='file')window.hits++};document.onsubmit=e=>{e.preventDefault();window.sent++}</script>`
  await app.evaluate(
    ({ session }, html) =>
      session
        .fromPartition('persist:shops')
        .protocol.handle(
          'https',
          () => new Response(html, { headers: { 'Content-Type': 'text/html' } }),
        ),
    fixture,
  )
  const sites = ['Poshmark', 'Mercari', 'Facebook Marketplace']
  const image = await p.screenshot()
  await p.evaluate(
    async ({ pic, sites }) => {
      await save(
        {
          id: 81,
          title: 'Blue coat',
          sku: 'TEST-81',
          condition: 'Good',
          category: 'Coats',
          brand: 'Acme',
          size: 'S',
          color: 'Blue',
          desc: 'Wool',
          price: 34,
          prices: { Mercari: 39 },
          originalPrice: 85,
          cost: 4,
          sites,
          live: [],
          photos: [pic, pic],
        },
        desk,
      )
    },
    { pic: 'data:image/png;base64,' + image.toString('base64'), sites },
  )
  await p.getByText('Open publishing queue (3)').click()
  const pageJS = (code) =>
    app.evaluate(
      ({ BrowserWindow }, code) =>
        BrowserWindow.getAllWindows()[0].contentView.children[0].webContents.executeJavaScript(
          code,
        ),
      code,
    )
  const fill = async () => {
    await p.click('#fillListing')
    await p.waitForFunction(() => !document.querySelector('#fillListing').disabled)
    return p.innerText('#fillReport')
  }
  for (const [i, m] of sites.entries()) {
    if (i) await p.locator('#sidebar').getByText(m, { exact: true }).click()
    await p.waitForSelector('#fillListing:visible')
    const report = await fill()
    console.log(m, report)
    assert.match(report, /2 photos passed/)
    assert.match(report, /Check .*category/)
    const vals = await pageJS(
      `Array.from(document.querySelector('form').elements,e=>e.type==='file'?Array.from(e.files,f=>[f.name,f.type]):e.value)`,
    )
    assert.deepEqual(vals.slice(0, 3), ['Blue coat', i === 1 ? '39' : '34', '85'])
    assert.match(vals[3], /^Wool/)
    assert.deepEqual(vals.slice(4, 11), [
      'Good',
      'Retain this',
      'TEST-81',
      '',
      'S',
      'Blue',
      [
        ['01.png', 'image/png'],
        ['02.png', 'image/png'],
      ],
    ])
    await pageJS("document.querySelector('[type=file]').value=''")
    await p.check('#fillBox input')
    await fill()
    assert.deepEqual(await pageJS('[hits,sent]'), [1, 0])
    await pageJS(
      "document.querySelector('#name').value='Different draft';document.querySelector('#asking').value=''",
    )
    assert.match(await fill(), /different title/)
    assert.equal(await pageJS("document.querySelector('#asking').value"), '')
    await pageJS("document.body.insertAdjacentHTML('beforeend','<input type=password>')")
    assert.match(await fill(), /verification/)
  }
  console.log('Offline browser autofill checks passed')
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
