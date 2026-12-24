import listingTools from './public/listings.js'
import { normalize, platforms, check, validMoney, stamp } from './storage.mjs'
import { randomUUID } from 'node:crypto'
const linkId = (s, t) => s.jobs[t.id]?.links[t.market]?.id
const pending = (t) => ['queued', 'retry', 'running', 'paused'].includes(t.status)
const defaults = {
  paused: false,
  monitor: false,
  remove: false,
  background: false,
  interval: 5,
  limit: 20,
  audit: false,
  imports: false,
}
const errText = (e) => (e.safe ? e.message : 'Connection failed. Check internet access and retry.')
export function safe(message) {
  return Object.assign(Error(message), { safe: true })
}
export function worker(
  store,
  clients,
  { mode = 'live', clock = Date.now, notify = () => {} } = {},
) {
  const demo = mode === 'demo',
    enabled = Object.keys(clients)
  let state = store.get('worker') || {
    mode,
    prefs: { ...defaults },
    jobs: {},
    checks: {},
    queue: [],
    history: [],
    revision: 0,
    next: 0,
  }
  let busy = false,
    controller = null,
    stopping = false
  state.prefs = { ...defaults, ...state.prefs }
  delete state.running
  const flush = () => store.put('worker', state)
  const log = (text, level = 'info') => {
    state.history.unshift({ at: clock(), text, level })
    state.history.length = Math.min(500, state.history.length)
    if (level === 'warning') notify(text)
  }
  function transact(fn) {
    const prev = structuredClone(state)
    try {
      return store.atomic(() => {
        let result = fn()
        flush()
        return result
      })
    } catch (e) {
      state = prev
      throw e
    }
  }
  function save(x) {
    let y = store.write(x)
    state.revision++
    return y
  }
  function schedule(type, market, id = 0, due = clock()) {
    let old = state.queue.find(
      (t) => t.type === type && t.market === market && t.id === id && pending(t),
    )
    if (old) return old
    let t = { key: randomUUID(), type, market, id, due, status: 'queued', attempt: 0 }
    state.queue.push(t)
    return t
  }
  function recover() {
    for (let t of state.queue)
      if (t.status === 'running') {
        t.status = t.type === 'publish' ? 'review' : 'queued'
        if (t.type === 'publish') {
          state.jobs[t.id].links[t.market].state = 'Check manually'
          t.started ||= clock()
        }
        log(
          'Interrupted ' +
            t.type +
            ' on ' +
            t.market +
            '. ' +
            (t.status === 'review'
              ? 'Check for an existing listing before any new submission.'
              : 'Scheduled another check.'),
          'warning',
        )
      }
    flush()
  }
  recover()
  function migrate(items, legacy = {}) {
    if (store.get('migrated')) return
    transact(() => {
      for (let x of items) save(x)
      for (const [id, j] of Object.entries(legacy.jobs || {})) {
        if (!/^\d+$/.test(id)) continue
        state.jobs[id] = {
          migrated: true,
          title: j.title,
          created: j.created || clock(),
          links: {},
          sold: j.sold,
          date: j.date,
        }
        for (let [m, l] of Object.entries(j.links || {})) {
          if (!platforms.includes(m)) continue
          let link = (state.jobs[id].links[m] = { id: l.id, offer: l.offer, state: l.state })
          if (['Submitting', 'Removing', 'Check removal'].includes(l.state))
            link.state = 'Check manually'
          if (l.url && /^https:\/\//.test(l.url)) link.url = l.url.split(/[?#]/)[0]
          if (!enabled.includes(m) || link.state === 'Check manually')
            link.error = 'Verify this migrated listing manually.'
        }
        if (j.sold && !store.one(Number(id))?.sale)
          state.jobs[id].conflict = 'Confirm imported sale and enter the amount.'
      }
      store.put('migrated', true)
      log('Imported ' + items.length + ' inventory records. Original storage is unchanged.')
    })
    store.snapshot('migration')
  }
  function validateUnique(x, batch) {
    const sku = x.sku.toLowerCase()
    check(
      !batch.some((y) => y.id !== x.id && y.sku.toLowerCase() === sku),
      'SKU already in use. Choose a unique SKU.',
    )
  }
  function update(rows, importing = false) {
    check(Array.isArray(rows) && rows.length > 0 && rows.length <= 2000, 'Choose 1–2,000 records.')
    return transact(() => {
      let all = store.index(),
        seen = new Set()
      for (let raw of rows) {
        let x = normalize(raw),
          old = store.one(x.id)
        check(!seen.has(x.id), 'Duplicate item ID.')
        seen.add(x.id)
        check(
          old || !state.jobs[x.id],
          'This ID already has a marketplace association. Restore the original backup instead.',
        )
        check(!old || !importing, 'That item ID already exists. Import skipped.')
        check(!old || old.rev === x.rev, 'This item changed. Reopen it from inventory.')
        check(
          !old || JSON.stringify(old.sales) === JSON.stringify(x.sales),
          'Use the sale screen to change sales.',
        )
        check(
          !state.queue.some((t) => t.id === x.id && pending(t) && t.type === 'publish'),
          'A posting is queued. Cancel it before editing.',
        )
        check(
          !state.jobs[x.id] || (old && old.quantity === x.quantity),
          'Review connected listings before changing stock.',
        )
        validateUnique(x, all)
        for (let [m, url] of Object.entries(x.urls || {}))
          check(
            !all.some(
              (y) =>
                y.id !== x.id && (y.urls?.[m] === url || listingTools.same(m, y.urls?.[m], url)),
            ),
            'Listing URL already linked to another item.',
          )
        if (old?.unknownCost && old.cost !== x.cost) x.unknownCost = false
        all.push(save(x))
      }
      log((importing ? 'Imported ' : 'Saved ') + rows.length + ' item(s).')
    })
  }
  function publish(id, targets, p = {}, due = clock(), rev) {
    const x = store.one(id)
    check(
      x && x.rev === rev && x.available > 0 && !state.prefs.paused,
      'Check inventory, refresh this item or resume automation.',
    )
    check(
      Number.isSafeInteger(due) &&
        due >= 0 &&
        Array.isArray(targets) &&
        targets.length > 0 &&
        new Set(targets).size === targets.length,
      'Choose a time and distinct stores.',
    )
    check(!state.jobs[id]?.conflict && !state.jobs[id]?.sold, 'Sold item. Review inventory first.')
    for (let k of targets) {
      check(
        enabled.includes(k) &&
          x.sites.includes(k) &&
          !x.live.includes(k) &&
          !state.jobs[id]?.links[k],
        'Existing or unavailable listing on ' + k,
      )
      check((x.prices?.[k] || x.price) > 0, 'Enter a price for ' + k)
      if (!demo) {
        check(
          x.available === 1 || k === 'WooCommerce',
          'Multi-unit API publishing is available on WooCommerce only.',
        )
        if (k === 'Etsy')
          check(
            p.taxonomy && p.maker && p.era && x.photos.length,
            'Add Etsy taxonomy, maker, era and a photo.',
          )
        else
          check(
            Array.isArray(p.urls) &&
              p.urls.length &&
              p.urls.every((u) => {
                try {
                  let v = new URL(u)
                  return v.protocol === 'https:' && !v.username && !v.password
                } catch {
                  return false
                }
              }),
            'Provide public HTTPS photo links.',
          )
        if (k === 'eBay')
          check(
            p.category &&
              p.condition &&
              x.title.length <= 80 &&
              p.aspects &&
              Object.values(p.aspects).every(Array.isArray),
            'Check eBay category, condition, specifics and title length.',
          )
      }
    }
    transact(() => {
      const j = (state.jobs[id] ??= { title: x.title, created: clock(), links: {} })
      for (let market of targets) {
        j.links[market] = { state: 'Queued' }
        let t = schedule('publish', market, id, due)
        store.put(t.key, p)
      }
      log('Queued ' + x.title + ' for ' + targets.join(', ') + '.')
    })
  }
  function match(m, remote) {
    return Object.keys(state.jobs).filter(
      (id) =>
        remote &&
        state.jobs[id].links[m]?.id != null &&
        String(state.jobs[id].links[m].id) === String(remote),
    )
  }
  function record(id, s, automatic = false) {
    const x = store.one(id),
      j = state.jobs[id]
    check(x && x.sites.includes(s.market), 'Missing item or marketplace.')
    if (x.sales.some((v) => v.key === s.key)) return
    if (x.available < s.units || j?.sold) {
      if (!automatic) throw safe('Insufficient available stock.')
      j.conflict = 'Possible oversale. Check orders and stock.'
      log(x.title + ' · ' + j.conflict, 'warning')
      return
    }
    x.sales.push({ ...s, estimated: !!(s.estimated || x.unknownCost), cost: x.cost })
    x.available -= s.units
    if (!x.available) x.live = x.live.filter((k) => k !== s.market)
    save(x)
    log(x.title + ' · ' + s.units + ' sold on ' + s.market + '.')
    if (automatic) notify('Sale detected on ' + s.market + '. Verify other listings and costs.')
    for (let t of state.queue.filter(
      (t) => t.id === id && ['publish', 'price', 'audit', 'verify'].includes(t.type) && pending(t),
    )) {
      t.status = 'cancelled'
      if (t.type === 'publish') j.links[t.market].state = 'Cancelled'
    }
    if (j) {
      if (!x.available) {
        j.sold = s.market
        j.date = s.date
      }
      for (let [m, l] of Object.entries(j.links)) {
        if (m === s.market) {
          if (!x.available) l.state = 'Sold'
          continue
        }
        if (!['Live', 'Stock review', 'Awaiting removal'].includes(l.state)) continue
        if (!x.available) {
          l.state = 'Awaiting removal'
          if (state.prefs.remove && enabled.includes(m) && match(m, l.id).length === 1) {
            schedule('remove', m, id)
            l.state = 'Removing'
          } else log(x.title + ' · Still listed on ' + m + '. Remove or review now.', 'warning')
        } else {
          l.state = 'Stock review'
          log('Adjust remaining quantity on ' + m + ' for ' + x.title, 'warning')
        }
      }
    }
    for (let k of x.live)
      if (k !== s.market && !j?.links[k])
        log('Check remaining listing for ' + x.title + ' on ' + k, 'warning')
  }
  function ingest(m, events, started) {
    check(Array.isArray(events), 'Invalid orders response.')
    for (const e of events) {
      if (!e.remote || !e.key || (!e.confirmed && !e.reversed)) continue
      const ids = match(m, e.remote)
      if (!ids.length) continue
      const key = m + '-' + e.key
      if (store.get('event:' + key)) continue
      let id = Number(ids[0]),
        x = store.one(id),
        j = state.jobs[id]
      if (
        ids.length !== 1 ||
        !x ||
        j.conflict ||
        (e.date && e.date < new Date(j.created).toISOString().slice(0, 10) && !j.migrated) ||
        !Number.isSafeInteger(e.units) ||
        e.units < 1 ||
        e.reversed ||
        !e.confirmed ||
        !['Live', 'Stock review'].includes(j.links[m].state) ||
        x.sales.some((s) => !s.automatic && !s.reversed && s.market === m)
      ) {
        if (!x?.sales.some((s) => s.key === key && !e.reversed)) {
          j.conflict = 'Check ' + m + ' order. Ambiguous match, status change or duplicate sale.'
          log(j.title + ' · ' + j.conflict, 'warning')
        }
      } else {
        record(
          id,
          {
            market: m,
            units: e.units,
            date: e.date || stamp(),
            key,
            amount: validMoney(e.amount) ? e.amount : (x.prices?.[m] || x.price) * e.units,
            expenses: 0,
            estimated: true,
            automatic: true,
          },
          true,
        )
      }
      store.put('event:' + key, true)
    }
    for (let task of state.queue)
      if (task.market === m && task.type === 'orders' && task.status === 'review')
        task.status = 'done'
    state.checks[m] = { time: started }
  }
  function preference(p) {
    for (let k of Object.keys(p)) {
      check(Object.hasOwn(defaults, k), 'Unknown setting')
      if (['limit', 'interval'].includes(k))
        check(
          Number.isInteger(p[k]) && p[k] >= 1 && p[k] <= (k === 'limit' ? 200 : 1440),
          'Check interval or job limit.',
        )
      else check(typeof p[k] === 'boolean', 'Invalid setting.')
    }
    Object.assign(state.prefs, p)
    if (
      p.paused ||
      (p.audit === false && state.running === 'audit') ||
      (p.imports === false && state.running === 'import') ||
      (p.monitor === false && state.running === 'orders') ||
      (p.remove === false && state.running === 'remove')
    )
      controller?.abort()
    if (p.monitor || p.audit || p.interval || p.imports) state.next = clock()
    log(
      p.paused
        ? 'Emergency stop requested. Check any submission already sent.'
        : 'Automation settings saved.',
    )
    flush()
  }
  function control(key, action) {
    let t = state.queue.find((t) => t.key === key)
    check(
      t && !['running', 'done', 'cancelled'].includes(t.status),
      'This task cannot be changed now.',
    )
    if (action === 'cancel') {
      t.status = 'cancelled'
      if (t.type === 'publish' && !t.started) {
        delete state.jobs[t.id].links[t.market]
        store.put(t.key, null)
      }
      if (t.type === 'remove' && state.jobs[t.id].links[t.market].state === 'Removing')
        state.jobs[t.id].links[t.market].state = 'Check removal'
    } else if (action === 'pause') {
      check(pending(t), 'Review failed task first.')
      t.status = 'paused'
    } else {
      check(
        action === 'retry' && !(t.type === 'publish' && t.started),
        'Check for an existing listing. Automatic resubmission is blocked.',
      )
      check(
        !state.queue.some(
          (q) =>
            q !== t && pending(q) && q.market === t.market && q.id === t.id && q.type === t.type,
        ),
        'Another task is already queued.',
      )
      t.status = 'queued'
      t.due = clock()
      t.attempt = 0
      delete t.error
    }
    log(action + ' · ' + t.type + ' · ' + t.market)
    flush()
  }
  function scan(recurring = false) {
    for (let k of enabled) {
      if (
        recurring &&
        state.queue.some((t) => t.market === k && t.type === 'orders' && t.status === 'review')
      )
        continue
      const task = schedule('orders', k)
      task.recurring = recurring ? 'monitor' : null
    }
    flush()
  }
  async function work(t, signal) {
    const m = t.market,
      c = clients[m],
      j = state.jobs[t.id],
      l = j?.links[m],
      x = t.id ? store.one(t.id) : null
    if (!c) throw safe('Connect ' + m + ' before retrying.')
    const started = clock(),
      active = () => {
        if (signal.aborted) throw safe('Stopped. Check the marketplace before continuing.')
      }
    if (t.type === 'orders') {
      let since =
        (state.checks[m]?.time ||
          Math.min(
            started,
            ...Object.values(state.jobs)
              .filter((j) => j.links[m])
              .map((j) => j.created),
          )) - 300000
      let events = demo ? [] : await c.orders(since, signal)
      active()
      transact(() => ingest(m, events, started))
      return
    }
    if (t.type === 'import') {
      const products = await c.products(signal)
      active()
      transact(() => {
        let existing = store.index(),
          added = 0,
          skipped = 0,
          id = clock()
        for (let row of products) {
          if (!/^\d+$/.test(row.remote) || match(m, row.remote).length) continue
          if (
            existing.some(
              (i) =>
                i.sku.toLowerCase() === row.sku.toLowerCase() ||
                i.title.toLowerCase() === row.title.toLowerCase(),
            )
          ) {
            skipped++
            continue
          }
          while (store.one(id)) id++
          let product = save({
            id,
            sku: row.sku,
            title: row.title,
            category: row.category,
            desc: row.description,
            quantity: row.quantity,
            price: row.price,
            cost: 0,
            unknownCost: true,
            sites: [m],
            live: [m],
            photos: [],
          })
          existing.push(product)
          state.jobs[id] = {
            created: clock(),
            title: row.title,
            links: { [m]: { id: row.remote, state: 'Live', verified: clock() } },
          }
          added++
        }
        log(
          'WooCommerce import · ' +
            added +
            ' added · ' +
            skipped +
            ' possible duplicates skipped. Enter purchase costs for imported items.',
          skipped ? 'warning' : 'info',
        )
      })
      return
    }
    if (!x || !l) throw safe('Restore the linked inventory record.')
    if (t.type === 'price') {
      if (j.conflict || !x.available || l.state !== 'Live' || match(m, l.id).length !== 1)
        throw safe('Check stock and listing before reducing price.')
      await c.reduce(l, t.price, t.expected, signal)
      active()
      const y = store.one(t.id)
      y.prices = { ...y.prices, [m]: t.price }
      save(y)
      delete l.error
      return
    }
    if (t.type === 'publish') {
      if (!x.available || j.sold || j.conflict)
        throw safe('Stock changed. Review before publishing.')
      l.state = 'Submitting'
      flush()
      const result = demo
        ? 'demo-' + t.id
        : await c.publish(
            { ...x, price: x.prices?.[m] || x.price },
            store.get(t.key),
            l,
            flush,
            signal,
          )
      if (!result || match(m, result).some((id) => Number(id) !== x.id))
        throw safe('Unable to verify a unique listing ID.')
      l.id = result
      l.state = 'Verifying'
      flush()
      active()
    }
    if (t.type === 'audit' && l.state !== 'Live')
      throw safe('Listing changed. Review current status.')
    if (t.type === 'verify' && (j.sold || j.conflict || !x.available))
      throw safe('Verify association manually.')
    if (match(m, l.id).length !== 1) throw safe('Ambiguous listing. Check the marketplace ID.')
    if (
      t.type === 'remove' &&
      (j.conflict || x.available !== 0 || !j.sold || m === j.sold || !state.prefs.remove)
    )
      throw safe('Stock or removal preference changed. Check listing.')
    let status = demo ? (t.type === 'remove' ? 'inactive' : 'active') : await c.inspect(l, signal)
    active()
    if (t.type === 'remove' && status === 'active') {
      await c.remove(l, signal)
      active()
      status = await c.inspect(l, signal)
      active()
    }
    if (status !== (t.type === 'remove' ? 'inactive' : 'active'))
      throw safe('Unexpected marketplace status. Please check the listing.')
    if (t.type === 'verify')
      for (let old of state.queue)
        if (
          old.type === 'publish' &&
          old.id === t.id &&
          old.market === m &&
          old.status === 'review'
        )
          old.status = 'done'
    l.state = status === 'active' ? 'Live' : 'Removed'
    l.verified = clock()
    delete l.error
  }
  async function tick() {
    if (busy || stopping || state.prefs.paused || !store.get('migrated')) return
    busy = true
    try {
      if (state.next <= clock()) {
        if (state.prefs.monitor) scan(true)
        if (
          state.prefs.imports &&
          clients.WooCommerce?.products &&
          !state.queue.some((t) => t.type === 'import' && t.status === 'review')
        )
          schedule('import', 'WooCommerce').recurring = 'imports'
        if (state.prefs.audit)
          for (let [id, j] of Object.entries(state.jobs))
            for (let [k, l] of Object.entries(j.links))
              if (
                l.state === 'Live' &&
                enabled.includes(k) &&
                !state.queue.some(
                  (t) =>
                    t.type === 'audit' &&
                    t.id === Number(id) &&
                    t.market === k &&
                    t.status === 'review',
                )
              )
                schedule('audit', k, Number(id)).recurring = 'audit'
        state.next = clock() + state.prefs.interval * 60000
        flush()
      }
      let count = 0
      while (!state.prefs.paused && !stopping && count++ < state.prefs.limit) {
        let t = state.queue
          .filter(
            (t) =>
              ['queued', 'retry'].includes(t.status) &&
              !(state.cooldowns?.[t.market] > clock()) &&
              t.due <= clock() &&
              (t.type !== 'remove' || state.prefs.remove) &&
              (!t.recurring || state.prefs[t.recurring]),
          )
          .sort(
            (a, b) => Number(b.type === 'remove') - Number(a.type === 'remove') || a.due - b.due,
          )[0]
        if (!t) break
        controller = new AbortController()
        state.running = t.type
        t.status = 'running'
        t.attempt++
        t.started = clock()
        flush()
        try {
          await work(t, controller.signal)
          t.status = 'done'
          delete t.error
          state.success = clock()
          t.finished = clock()
          if (t.type === 'publish') store.put(t.key, null)
          state.last ??= {}
          state.last[t.type] = clock()
          log(
            (demo ? 'Practice · ' : '') +
              t.market +
              ' · ' +
              t.type +
              ' verified' +
              (t.id ? ' · ' + state.jobs[t.id].title : ''),
          )
        } catch (e) {
          let msg = errText(e)
          if (e.status === 429) {
            state.cooldowns ??= {}
            state.cooldowns[t.market] = clock() + Math.max(60000, e.retryAfter || 0)
          }
          t.error = msg
          if (t.type === 'publish' && linkId(state, t) && e.temporary) {
            schedule('verify', t.market, t.id, clock() + 30000)
          }
          let retry =
            t.type !== 'publish' && e.temporary && !controller.signal.aborted && t.attempt < 6
          t.status = retry ? 'retry' : 'review'
          t.due =
            clock() + Math.max(e.retryAfter || 0, Math.min(3600000, 30000 * 2 ** (t.attempt - 1)))
          if (t.type === 'orders')
            state.checks[t.market] = { ...state.checks[t.market], error: msg }
          let link = state.jobs[t.id]?.links[t.market]
          if (link) {
            link.error = msg
            if (t.type === 'publish') link.state = 'Check manually'
            if (t.type === 'remove' && !retry) link.state = 'Check removal'
          }
          log(
            t.market + ' · ' + t.type + ' · ' + msg + (retry ? ' Retrying later.' : ''),
            'warning',
          )
        } finally {
          delete state.running
          controller = null
          flush()
        }
      }
      state.queue = state.queue.filter(
        (t) =>
          !['done', 'cancelled'].includes(t.status) || clock() - (t.finished || t.due) < 86400000,
      )
      flush()
    } finally {
      busy = false
    }
  }
  function report() {
    return structuredClone({ ...state, demo, enabled, browserSites: {}, backups: store.backups() })
  }
  return {
    tick,
    report,
    migrate,
    publish,
    update,
    preference,
    control,
    scan,
    stop() {
      stopping = true
      controller?.abort()
    },
    get busy() {
      return busy
    },
    get state() {
      return state
    },
    transact,
    save,
    record,
    schedule,
    log,
  }
}
