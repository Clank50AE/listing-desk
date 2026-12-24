function normalizeSize(s) {
  return (
    { small: 'S', medium: 'M', large: 'L', 'extra large': 'XL', 'extra small': 'XS' }[s.toLowerCase()] ||
    s
  )
}
function editorTools(values, draft) {
  let bar = document.createElement('aside')
  $('form').before(bar)
  const templates = JSON.parse(localStorage.templates || '[]')
  bar.innerHTML =
    '<div class=row><span class=grow id=draftNote>Drafts save on this computer.</span>' +
    btn('Save template', () => {
      const x = values()
      localStorage.templates = JSON.stringify(
        [
          {
            ...x,
            title: '',
            id: undefined,
            sku: '',
            photos: [],
            live: [],
            urls: {},
            sales: [],
            sale: null,
            rev: undefined,
            created: undefined,
            mapping: undefined,
            name: x.title || x.category || 'Template',
          },
          ...templates,
        ].slice(0, 15),
      )
      toast('Available next time you create a listing')
    }) +
    btn('Suggest details', async () => {
      const info = await request('ai', { x: values() })
      if (!bar.isConnected) return
      for (let [k, v] of Object.entries(info))
        if ($(k) && confirm('Use this suggested ' + k + '? Verify facts before publishing.\n\n' + v)) {
          $(k).value = v
          draft()
        }
    }) +
    '</div>'
  if (!values().id) {
    request('readDraft').then((x) => {
      if (x && bar.isConnected)
        bar.insertAdjacentHTML(
          'beforeend',
          btn('Resume saved draft', () => go(() => edit(x))),
        )
    })
    for (let item of templates)
      bar.insertAdjacentHTML(
        'beforeend',
        btn('Use ' + item.name, () => go(() => edit(item))),
      )
  }
  const choices = $('save').parentElement
  choices.insertAdjacentHTML(
    'beforeend',
    '<details><summary>Prices by marketplace</summary>' +
      Object.keys(markets)
        .map((m, i) => field('override' + i, m, values().prices?.[m], 'number'))
        .join('') +
      '</details>',
  )
}
function cropPhoto(pics, i, done) {
  const d = document.createElement('dialog')
  document.body.append(d)
  d.innerHTML =
    '<h2>Crop to square</h2><canvas width=310 height=310></canvas><label>Zoom<input type=range min=1 max=3 step=.01 value=1></label><label>Horizontal<input type=range value=50></label><label>Vertical<input type=range value=50></label><button>Cancel</button><button class=primary>Apply crop</button>'
  const im = new Image(),
    c = d.querySelector('canvas'),
    [z, h, v] = d.querySelectorAll('input')
  function draw(target) {
    let size = Math.min(im.width, im.height) / +z.value
    target
      .getContext('2d')
      .drawImage(
        im,
        ((im.width - size) * h.value) / 100,
        ((im.height - size) * v.value) / 100,
        size,
        size,
        0,
        0,
        target.width,
        target.width,
      )
  }
  im.onload = () => {
    draw(c)
    d.showModal()
  }
  im.src = pics[i]
  d.oninput = () => draw(c)
  d.querySelector('button').onclick = () => d.close()
  d.querySelector('.primary').onclick = () => {
    let out = document.createElement('canvas')
    out.width = out.height = Math.min(im.width, im.height)
    draw(out)
    pics[i] = out.toDataURL('image/jpeg', 0.9)
    d.close()
    done()
  }
  d.onclose = () => d.remove()
}
function csv(rows, name) {
  const quote = (s) => {
    let v = String(s ?? '')
    return (
      '"' + (/^[\s]*[=+@-]/.test(v) && typeof s !== 'number' ? "'" : '') + v.replaceAll('"', '""') + '"'
    )
  }
  download(rows.map((r) => r.map(quote).join(',')).join('\r\n'), name + '.csv')
}
const inventoryFields = [
  'sku',
  'title',
  'price',
  'cost',
  'bin',
  'brand',
  'size',
  'condition',
  'category',
  'desc',
  'shipping',
]
function inventoryCSV() {
  csv(
    [
      [...inventoryFields, 'quantity', 'sites'],
      ...items.map((x) => [...inventoryFields.map((k) => x[k]), x.available, x.sites.join('|')]),
    ],
    'Inventory',
  )
}
function importCSV() {
  const picker = document.createElement('input')
  picker.type = 'file'
  picker.accept = '.csv'
  picker.onchange = () =>
    attempt(async () => {
      const rows = parseCSV(await picker.files[0].text())
      if (confirm('Import ' + rows.length + ' inventory drafts? Online connections are not imported.')) {
        await change('import', { rows })
        homePage()
      }
    })
  picker.click()
}
function parseCSV(s, ledger = false) {
  const all = []
  let row = [],
    cell = '',
    quoted = false
  s = s.replace(/^\uFEFF/, '') + '\n'
  for (let i = 0; i < s.length; i++) {
    const c = s[i]
    if (c === '"') {
      if (quoted && s[i + 1] === '"') {
        cell += c
        i++
      } else quoted = !quoted
    } else if (!quoted && (c === ',' || c === '\n')) {
      row.push(cell.trim())
      cell = ''
      if (c === '\n') {
        if (row.some(Boolean)) all.push(row)
        row = []
      }
    } else cell += c
  }
  if (quoted || all.length < 2) throw Error('Choose a CSV file with headings and data.')
  const keys = all.shift().map((k) => k.toLowerCase()),
    start = Date.now()
  return all.map((line, i) => {
    const r = Object.fromEntries(keys.map((k, n) => [k, line[n]]))
    if (ledger) return r
    if (!r.title || !r.price) throw Error('Missing title or price on line ' + (i + 2))
    return {
      ...Object.fromEntries(inventoryFields.map((k) => [k, r[k] || ''])),
      id: start + i,
      quantity: Number(r.quantity || 1),
      price: Number(r.price),
      cost: Number(r.cost || 0),
      sites: (r.sites || 'Other').split('|'),
      photos: [],
      live: [],
    }
  })
}
function stats() {
  actions = []
  const all = sales(),
    periods = [...new Set(all.flatMap((s) => [s.date.slice(0, 4), s.date.slice(0, 7)]))].sort().reverse()
  page(
    '<h1>Sales & profits</h1><nav><select id=period><option value="">All time</option>' +
      periods.map((k) => '<option>' + esc(k) + '</option>').join('') +
      '</select><button id=export>Export sales CSV</button><button id=historyImport>Import sales CSV</button></nav><div id=report></div>',
  )
  function report() {
    actions = []
    let a = all.filter((s) => s.date.startsWith($('period').value)),
      rev = total(a, (s) => s.amount),
      cost = total(a, (s) => s.cost * s.units),
      profit = total(a, net),
      stock = total(items, (x) => x.quantity)
    const days = (s) =>
      Math.max(0, Math.round((Date.parse(s.date) - Date.parse(s.x.created)) / 86400000))
    $('report').innerHTML =
      cards([
        ['Units sold', total(a, (s) => s.units)],
        ['Revenue', money(rev)],
        [
          'Confirmed profit',
          money(
            total(
              a.filter((s) => !s.estimated),
              net,
            ),
          ),
        ],
        [
          'Estimated profit only',
          money(
            total(
              a.filter((s) => s.estimated),
              net,
            ),
          ),
        ],
        ['ROI on item costs', cost ? ((profit / cost) * 100).toFixed(1) + '%' : '—'],
        ['Average days to sell', a.length ? (total(a, days) / a.length).toFixed(1) : '—'],
        [
          'All-time sell-through',
          stock ? ((total(all, (s) => s.units) * 100) / stock).toFixed(1) + '%' : '—',
        ],
        ['Inventory at cost', money(total(items, (x) => x.available * x.cost))],
      ]) +
      '<section><h2>By marketplace · includes estimates</h2>' +
      Object.keys(markets)
        .map((m) => {
          let b = a.filter((s) => s.market === m)
          return b.length
            ? '<p><b>' +
                m +
                '</b> · ' +
                money(total(b, (s) => s.amount)) +
                ' revenue · ' +
                money(total(b, net)) +
                ' profit</p>'
            : ''
        })
        .join('') +
      '<p>Available inventory at asking price · ' +
      money(total(items, (x) => x.available * x.price)) +
      '</p></section>' +
      a
        .sort((a, b) => b.date.localeCompare(a.date))
        .map(
          (s) =>
            '<article class=row><div class=grow>' +
            esc(s.date) +
            ' · ' +
            s.market +
            ' · ' +
            esc(s.x.title) +
            '</div>' +
            money(net(s)) +
            (s.estimated ? ' estimated' : ' profit') +
            btn('Review', () => sale(s.x, s.market, s)) +
            '</article>',
        )
        .join('')
    $('export').onclick = () =>
      csv(
        [
          [
            'date',
            'sku',
            'market',
            'units',
            'revenue',
            'cost',
            'fees',
            'shipping',
            'packaging',
            'profit',
            'estimated',
            'days',
            'sale_id',
          ],
          ...a.map((s) => [
            s.date,
            s.x.sku,
            s.market,
            s.units,
            s.amount,
            s.cost * s.units,
            s.fees ?? s.expenses,
            s.shipping,
            s.packaging,
            net(s),
            s.estimated ? 'yes' : 'no',
            days(s),
            s.key,
          ]),
        ],
        'Sales',
      )
  }
  $('historyImport').onclick = () => {
    const picker = document.createElement('input')
    picker.type = 'file'
    picker.accept = '.csv'
    picker.onchange = () =>
      attempt(async () => {
        let rows = parseCSV(await picker.files[0].text(), true)
        if (
          !confirm(
            'Record ' +
              rows.length +
              ' historical sales against matching draft SKUs? This reduces local stock. Linked or live items cannot be imported.',
          )
        )
          return
        await change('historyImport', { rows })
        stats()
      })
    picker.click()
  }
  $('period').onchange = report
  report()
}
window.addEventListener('load', () => attempt(initPlus), { once: true })
