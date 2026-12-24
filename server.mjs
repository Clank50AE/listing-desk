import fs from 'node:fs'
import { randomUUID } from 'node:crypto'
import { app, safeStorage, dialog, Notification } from 'electron'
import { channel } from './channels.mjs'
import { storage, check, platforms, stamp, validMoney } from './storage.mjs'
import { worker } from './worker.mjs'
import { vault } from './vault.mjs'
const template = JSON.parse(fs.readFileSync(new URL('./settings.example.json', import.meta.url)))
const accounts = vault(process.cwd(), safeStorage, template),
  mode = accounts.mode
export const practice = mode === 'demo'
const table = { eBay: 'ebay', Etsy: 'etsy', WooCommerce: 'woo' }
const store = storage(process.cwd(), mode)
function configured(k, c) {
  return (
    Object.keys(template[k]).every((n) => typeof c?.[n] === 'string' && c[n].trim()) &&
    (k !== 'woo' || /^https:\/\/[a-z0-9.-]+(?:\/[\w./-]*)?$/i.test(c.url))
  )
}
function create() {
  const clients = {}
  if (practice) {
    for (let m of platforms.slice(0, -1)) clients[m] = {}
  } else
    for (let [m, k] of Object.entries(table)) {
      const c = accounts.creds[k]
      if (configured(k, c))
        clients[m] = channel(m, c, (token) => accounts.set(k, { ...c, refreshToken: token }))
    }
  return worker(store, clients, {
    mode,
    notify: (text) => {
      try {
        if (Notification.isSupported())
          new Notification({ title: 'Listing Desk · Review needed', body: text }).show()
      } catch {}
    },
  })
}
let w = create()
export const background = () => w.state.prefs.background
export const shutdown = () => w.stop()
export const stop = () => w.preference({ paused: true })
const tick = () =>
  w.tick().catch(() => {
    w.stop()
    dialog.showErrorBox(
      'Monitoring stopped',
      'Storage error. Check disk space and restart before processing orders.',
    )
  })
function backup() {
  if (store.get('migrated') && store.get('lastBackup') !== stamp()) {
    store.snapshot()
    store.put('lastBackup', stamp())
  }
}
setInterval(() => {
  try {
    backup()
  } catch {
    w.log('Backup failed. Check disk space.', 'warning')
  }
  tick()
}, 10000)
app.on('before-quit', shutdown)
function status() {
  return { ...w.report(), warning: accounts.warning, migrated: !!store.get('migrated') }
}
async function ai(x) {
  const facts = Object.fromEntries(
    ['title', 'size', 'brand', 'condition', 'desc', 'category', 'color', 'style'].map((k) => [
      k,
      String(x[k] || '').slice(0, 3000),
    ]),
  )
  const images = (x.photos || [])
    .slice(0, 2)
    .filter((s) => s.startsWith('data:image/jpeg;base64,'))
    .map((s) => s.split(',')[1])
  let r = await fetch('http://127.0.0.1:11434/api/generate', {
    method: 'POST',
    redirect: 'error',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: accounts.model,
      stream: false,
      format: 'json',
      images,
      prompt:
        'Draft an editable resale listing. Return JSON strings title, desc, category, brand, color, style, keywords. Only supplied facts. Use images for visible color and style only. Do not infer condition, brand, material, authenticity or measurements. Omit unknown values. ' +
        JSON.stringify(facts),
    }),
    signal: AbortSignal.timeout(90000),
  })
  check(r.ok, 'Start your local Ollama model. For photos use a vision model.')
  const result = JSON.parse((await r.json()).response)
  return Object.fromEntries(
    ['title', 'desc', 'category', 'brand', 'color', 'style', 'keywords']
      .filter(
        (k) =>
          typeof result[k] === 'string' &&
          result[k].trim() &&
          (k !== 'brand' || facts.brand === result[k]),
      )
      .map((k) => [k, result[k].slice(0, 3000)]),
  )
}
export async function request({ action, id, x, rows, p = {}, market, targets, due, key, rev }) {
  if (action === 'status') return status()
  if (action === 'ai') {
    try {
      return await ai(x)
    } catch {
      throw Error(
        'Check that Ollama is running with the configured model. For photos use a local vision model.',
      )
    }
  }
  if (action === 'list') return store.list()
  if (action === 'init') {
    if (!store.get('migrated')) {
      const f = mode + '.json'
      w.migrate(rows, fs.existsSync(f) ? JSON.parse(fs.readFileSync(f)) : {})
      backup()
    }
    return status()
  }
  if (action === 'draft') {
    store.put('draft', x)
    return true
  }
  if (action === 'readDraft') return store.get('draft')
  if (action === 'stop') {
    stop()
    return status()
  }
  if (action === 'prefs') {
    w.preference(p)
    return status()
  }
  if (action === 'backup') {
    store.snapshot('manual')
    return status()
  }
  if (action === 'restore') {
    check(!w.busy && w.state.prefs.paused, 'Stop automation and wait for the current task first.')
    store.restore(key)
    w = create()
    return status()
  }
  if (action === 'connect') {
    check(
      !practice && !accounts.warning && Object.hasOwn(table, market),
      'Use live mode with secure storage available.',
    )
    let { filePaths } = await dialog.showOpenDialog({
      title: 'Select private seller credentials',
      properties: ['openFile'],
      filters: [{ name: 'JSON', extensions: ['json'] }],
    })
    if (!filePaths.length) return status()
    let k = table[market],
      c
    try {
      let raw = JSON.parse(fs.readFileSync(filePaths[0]))
      c = raw[k] || raw
    } catch {
      throw Error('Choose a valid seller settings JSON file.')
    }
    check(configured(k, c), 'Missing required seller settings.')
    check(!w.busy, 'Wait for current task to finish.')
    check(
      !Object.values(w.state.jobs).some((j) => j.links[market]) ||
        Object.entries(accounts.creds[k]).every(
          ([n, v]) => !['url', 'shop', 'clientId', 'location'].includes(n) || !v || c[n] === v,
        ),
      'Account identity changed. Review existing connections first.',
    )
    accounts.set(k, Object.fromEntries(Object.keys(template[k]).map((n) => [n, c[n]])))
    w = create()
    return status()
  }
  if (action === 'audit') {
    check(!w.state.prefs.paused, 'Resume first.')
    w.transact(() => {
      for (let [id, j] of Object.entries(w.state.jobs))
        for (let [m, l] of Object.entries(j.links))
          if (l.state === 'Live' && w.report().enabled.includes(m))
            w.schedule('audit', m, Number(id))
    })
    await tick()
    return status()
  }
  if (action === 'wooImport') {
    check(
      !practice && !w.state.prefs.paused && w.report().enabled.includes('WooCommerce'),
      'Connect WooCommerce and resume first.',
    )
    w.transact(() => w.schedule('import', 'WooCommerce'))
    void tick()
    return status()
  }
  if (action === 'price') {
    let item = store.one(id)
    check(
      item &&
        item.rev === rev &&
        !practice &&
        w.report().enabled.includes('WooCommerce') &&
        w.state.jobs[id]?.links.WooCommerce?.state === 'Live' &&
        !w.state.prefs.paused,
      'Refresh this connected item and check automation.',
    )
    const expected = item.prices?.WooCommerce || item.price
    check(
      validMoney(p.price) &&
        p.price > 0 &&
        p.price < expected &&
        Number.isSafeInteger(due) &&
        due > 0,
      'Enter a lower positive price and valid time.',
    )
    check(
      !w.state.queue.some(
        (t) => t.type === 'price' && t.id === id && !['done', 'cancelled'].includes(t.status),
      ),
      'Cancel the prior price job first.',
    )
    w.transact(() => {
      Object.assign(w.schedule('price', 'WooCommerce', id, due), { price: p.price, expected })
      w.log('Scheduled WooCommerce price change for ' + item.title)
    })
    void tick()
    return status()
  }
  if (action === 'recheck') {
    const j = w.state.jobs[id],
      l = j?.links[market]
    check(
      !w.busy && l?.id && w.report().enabled.includes(market) && !w.state.prefs.paused,
      'Resume and connect before verifying.',
    )
    const op = j.sold ? 'remove' : 'verify'
    if (op === 'remove')
      check(
        w.state.prefs.remove && market !== j.sold,
        'Enable removal and check the sold marketplace.',
      )
    w.transact(() => {
      w.schedule(op, market, id)
      w.log('Requested ' + op + ' · ' + market)
    })
    void tick()
    return status()
  }
  if (action === 'resetLink') {
    const j = w.state.jobs[id],
      l = j?.links[market]
    check(
      !w.busy && l?.state === 'Check manually' && !l.id && !j.sold,
      'Check this listing manually.',
    )
    w.transact(() => {
      delete j.links[market]
      for (let t of w.state.queue)
        if (t.market === market && t.id === id && t.status === 'review') t.status = 'cancelled'
      w.log('Seller confirmed no listing on ' + market + ' for ' + j.title)
    })
    return status()
  }
  if (action === 'manualEnd') {
    const l = w.state.jobs[id]?.links[market]
    check(
      !w.busy && l && !w.report().enabled.includes(market),
      'Check automatic listings in the task queue.',
    )
    w.transact(() => {
      l.state = 'Manually closed'
      delete l.error
      w.log('Seller reported ' + market + ' removed for ' + id)
    })
    return status()
  }
  if (action === 'poll') {
    check(!w.state.prefs.paused, 'Resume automation first.')
    w.scan()
    await tick()
    return status()
  }
  if (action === 'control') {
    w.control(key, p.op)
    return status()
  }
  if (action === 'publish') {
    w.publish(id, targets, p, due, rev)
    void tick()
    return status()
  }
  if (action === 'save' || action === 'import') {
    check(
      !w.busy ||
        !rows.some((y) => w.state.queue.some((t) => t.id === y.id && t.status === 'running')),
      'Wait for the active task.',
    )
    w.update(rows, action === 'import')
    return status()
  }
  if (action === 'historyImport') {
    check(
      !w.busy && Array.isArray(rows) && rows.length && rows.length <= 2000,
      'Wait for active tasks and choose up to 2,000 rows.',
    )
    const items = store.index()
    store.snapshot('sales')
    w.transact(() => {
      for (let r of rows) {
        const matches = items.filter((x) => x.sku === r.sku)
        check(
          matches.length === 1 && r.sale_id && r.revenue && r.units && r.date,
          'Each row needs a unique inventory SKU, sale_id, date, units and revenue.',
        )
        const x = store.one(matches[0].id)
        check(
          !x.live.length && !w.state.jobs[x.id] && !x.sales.some((s) => s.key === r.sale_id),
          'Use offline inventory only. Check for duplicate sales.',
        )
        const fees = Number(r.fees || 0),
          shipping = Number(r.shipping || 0),
          packaging = Number(r.packaging || 0)
        check([fees, shipping, packaging].every(validMoney), 'Check expenses.')
        w.record(x.id, {
          key: r.sale_id,
          date: r.date,
          units: Number(r.units),
          amount: Number(r.revenue),
          market: r.market,
          fees,
          shipping,
          packaging,
          expenses: fees + shipping + packaging,
          estimated: r.estimated !== 'no',
        })
      }
    })
    return status()
  }
  if (action === 'delete') {
    let item = store.one(id)
    check(
      item && !item.live.length && !item.sales.length && !w.state.jobs[id],
      'Keep listed and sold records. Remove live listings first.',
    )
    store.snapshot('delete')
    w.transact(() => {
      store.delete(id)
      w.state.revision++
      w.log('Deleted ' + item.title)
    })
    return status()
  }
  if (action === 'resolve') {
    check(!w.busy && w.state.jobs[id]?.conflict, 'Check outstanding tasks first.')
    w.transact(() => {
      delete w.state.jobs[id].conflict
      w.log('Seller reviewed conflict for ' + id)
    })
    return status()
  }
  if (['sale', 'reverse', 'finalize'].includes(action)) {
    check(!w.busy, 'Wait for the current check, then save again.')
    const item = store.one(id)
    check(item && item.rev === rev, 'Inventory changed. Reopen the item before saving.')
    w.transact(() => {
      if (action === 'reverse') {
        let s = item.sales.find((v) => v.key === key && !v.reversed)
        check(s && ['Return', 'Cancellation'].includes(p.reason), 'Check original sale.')
        s.reversed = p.reason
        const j = w.state.jobs[id]
        if (j) {
          j.conflict = 'Stock restored locally. Verify listings before reselling.'
          delete j.sold
          delete j.date
          for (let t of w.state.queue)
            if (t.id === id && t.type === 'remove' && !['done', 'cancelled'].includes(t.status))
              t.status = 'cancelled'
          for (let l of Object.values(j.links))
            if (['Removing', 'Awaiting removal'].includes(l.state)) l.state = 'Stock review'
        }
        w.save(item)
        w.log(p.reason + ' · ' + item.title)
        return
      }
      check(
        [p.amount, p.fees, p.shipping, p.packaging].every(validMoney) &&
          Number.isFinite(Date.parse(p.date)),
        'Check amounts and date.',
      )
      let data = {
        date: p.date,
        fees: p.fees,
        shipping: p.shipping,
        packaging: p.packaging,
        expenses: Math.round(100 * (p.fees + p.shipping + p.packaging)) / 100,
        amount: p.amount,
        estimated: !!p.estimated,
      }
      if (action === 'sale') {
        check(Number.isSafeInteger(p.units) && p.units > 0, 'Check quantity.')
        w.record(id, { ...data, key: randomUUID(), market, units: p.units })
      } else {
        let s = item.sales.find((v) => v.key === key && !v.reversed)
        check(s, 'Sale not found.')
        Object.assign(s, data)
        w.save(item)
        w.log('Updated sale · ' + item.title)
      }
    })
    void tick()
    return status()
  }
  throw Error('Unsupported action.')
}

// Recheck the current revision on each explicit transfer, including after a background sale.
export function browserItem(id, rev, market) {
  if (practice || w.state.prefs.paused || !Number.isSafeInteger(id)) return
  const x = store.one(id)
  if (
    !x ||
    x.rev !== rev ||
    !x.available ||
    !x.sites.includes(market) ||
    x.live.includes(market) ||
    w.state.jobs[id]?.links[market] ||
    w.state.jobs[id]?.conflict
  )
    return
  return x
}
