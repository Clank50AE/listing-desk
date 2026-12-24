const test = require('node:test'),
  assert = require('node:assert/strict'),
  fs = require('node:fs'),
  os = require('node:os'),
  path = require('node:path')
const tmp = (t, close) => {
  let d = fs.mkdtempSync(path.join(os.tmpdir(), 'desk-'))
  t.after(() => {
    // Windows holds a lock on SQLite files until the database closes.
    close?.()
    fs.rmSync(d, { recursive: true, force: true })
  })
  return d
}
const item = (id = 1) => ({
  id,
  title: 'Blue coat',
  sku: 'C' + id,
  price: 30,
  cost: 10,
  quantity: 1,
  sites: ['WooCommerce', 'Etsy'],
  photos: ['data:image/jpeg;base64,YQ=='],
  live: [],
  desc: 'Blue',
})
const setup = async (t, opts = {}) => {
  const fixture = { time: 1800000000000, events: [], writes: 0, ends: 0 }
  let d = tmp(t, () => fixture.store?.close()),
    { storage } = await import('../storage.mjs'),
    { worker } = await import('../worker.mjs')
  function client(k) {
    let active = true
    return {
      publish: async (x) => {
        fixture.writes++
        return String(x.id) + k
      },
      inspect: async () => (active ? 'active' : 'inactive'),
      remove: async () => {
        active = false
        fixture.ends++
      },
      orders: async () => fixture.events.filter((e) => e.market === k),
    }
  }
  const clients = { WooCommerce: client('W'), Etsy: client('E'), ...opts }
  fixture.clients = clients
  const open = () => {
    let s = storage(d, 'live')
    fixture.store = s
    fixture.w = worker(s, clients, { clock: () => fixture.time })
  }
  open()
  fixture.restart = () => {
    fixture.store.close()
    open()
  }
  fixture.w.migrate([item()])
  fixture.post = async (due) => {
    fixture.w.publish(
      1,
      item().sites,
      { urls: ['https://example.org/coat.jpg'], taxonomy: 'x', era: 'x', maker: 'x' },
      due,
      1,
    )
    await fixture.w.tick()
  }
  fixture.sale = () =>
    fixture.events.push({ market: 'W', key: '123', units: 1, remote: '1W', confirmed: true, amount: 27 })
  return fixture
}
test('legacy sale migration is idempotent and original remains unchanged', async (t) => {
  let { normalize } = await import('../storage.mjs'),
    x = item()
  x.sale = { amount: 25, expenses: 5, market: 'Etsy', date: '2024-06-01' }
  assert.equal(normalize(normalize(x)).sales.length, 1)
  assert.equal(normalize(x).available, 0)
  assert.equal(x.sales, undefined)
  let f = await setup(t)
  f.w.migrate([item(2)])
  assert.equal(f.store.list().length, 1)
})
test('duplicate SKU or ID rolls back the entire inventory import', async (t) => {
  let f = await setup(t)
  assert.throws(() => f.w.update([item(2), { ...item(3), sku: 'C1' }], true))
  assert.equal(f.store.list().length, 1)
})
test('scheduled publishing survives restart and rejects double enqueue', async (t) => {
  let f = await setup(t)
  await f.post(f.time + 10000)
  assert.equal(f.writes, 0)
  await assert.rejects(f.post())
  f.restart()
  f.time += 10001
  await Promise.all([f.w.tick(), f.w.tick()])
  assert.equal(f.writes, 2)
  assert.equal(f.w.state.jobs[1].links.Etsy.state, 'Live')
})
test('paid ID removes exact counterpart, rereads status and ignores replay', async (t) => {
  let f = await setup(t)
  await f.post()
  f.w.preference({ remove: true })
  f.sale()
  f.w.scan()
  await f.w.tick()
  assert.equal(f.ends, 1)
  assert.equal(f.store.one(1).available, 0)
  assert.equal(f.w.state.jobs[1].links.Etsy.state, 'Removed')
  f.restart()
  f.w.scan()
  await f.w.tick()
  assert.equal(f.store.one(1).sales.length, 1)
  assert.equal(f.ends, 1)
})
test('manual removal gate and unconfirmed events', async (t) => {
  let f = await setup(t)
  await f.post()
  f.sale()
  f.events[0].confirmed = false
  f.w.scan()
  await f.w.tick()
  assert.equal(f.store.one(1).available, 1)
  assert.equal(f.ends, 0)
  f.events[0].confirmed = true
  f.events[0].key = 'paid'
  f.w.scan()
  await f.w.tick()
  assert.equal(f.ends, 0)
  assert.equal(f.w.state.jobs[1].links.Etsy.state, 'Awaiting removal')
})
test('duplicate associations cannot trigger stock loss', async (t) => {
  let f = await setup(t)
  await f.post()
  f.w.transact(() => (f.w.state.jobs[2] = structuredClone(f.w.state.jobs[1])))
  f.sale()
  f.w.scan()
  await f.w.tick()
  assert.equal(f.store.one(1).available, 1)
  assert.match(f.w.state.jobs[1].conflict, /Ambiguous/)
})
test('interrupted publishing never silently replays', async (t) => {
  let f = await setup(t)
  await f.post(f.time + 1)
  f.w.transact(() => {
    let q = f.w.state.queue[0]
    q.status = 'running'
    q.started = f.time
  })
  f.restart()
  f.time += 5
  await f.w.tick()
  assert.equal(f.writes, 1)
  assert.equal(f.w.state.queue[0].status, 'review')
  assert.throws(() => f.w.control(f.w.state.queue[0].key, 'retry'))
})
test('network backoff survives restart and recovers', async (t) => {
  let f = await setup(t)
  let calls = 0
  f.clients.Etsy.orders = async () => {
    if (++calls <= 2) throw Object.assign(Error('sensitive'), { temporary: true })
    return []
  }
  f.w.scan()
  await f.w.tick()
  const q = () => f.w.state.queue.find((t) => t.market === 'Etsy')
  assert.equal(q().due, f.time + 30000)
  assert.doesNotMatch(JSON.stringify(f.w.report()), /sensitive/)
  f.restart()
  f.time += 30000
  await f.w.tick()
  assert.equal(q().due, f.time + 60000)
  f.time += 60000
  await f.w.tick()
  assert.equal(q().status, 'done')
})
test('emergency stop persists, resume, pause and cancel', async (t) => {
  let f = await setup(t)
  await f.post(f.time + 5)
  let [a, b] = f.w.state.queue
  f.w.control(a.key, 'pause')
  f.w.control(b.key, 'cancel')
  f.w.preference({ paused: true })
  f.restart()
  f.time += 10
  await f.w.tick()
  assert.equal(f.writes, 0)
  f.w.preference({ paused: false })
  f.w.control(a.key, 'retry')
  await f.w.tick()
  assert.equal(f.writes, 1)
})
test('unsuccessful removal readback raises alert', async (t) => {
  let f = await setup(t)
  await f.post()
  f.clients.Etsy.remove = async () => {}
  f.w.preference({ remove: true })
  f.sale()
  f.w.scan()
  await f.w.tick()
  assert.equal(f.w.state.jobs[1].links.Etsy.state, 'Check removal')
})
test('restoring snapshot recovers original quantities and stops work', async (t) => {
  let f = await setup(t)
  let name = f.store.snapshot('manual')
  f.w.update([{ ...f.store.one(1), quantity: 4 }])
  assert.equal(f.store.one(1).available, 4)
  f.store.restore(name)
  f.restart()
  assert.equal(f.store.one(1).quantity, 1)
  assert.equal(f.w.state.prefs.paused, true)
})
test('WooCommerce requires payment and reports 401, 429 safely', async (t) => {
  const { channel } = await import('../channels.mjs')
  let status = 401
  let old = global.fetch
  t.after(() => (global.fetch = old))
  global.fetch = async () =>
    new Response(
      JSON.stringify([
        { id: 123, status: 'processing', line_items: [{ product_id: 55, id: 9, quantity: 2 }] },
      ]),
      { status, headers: { 'retry-after': '120' } },
    )
  let c = channel('WooCommerce', { url: 'https://example.com', key: 'abc', secret: 'xyz' })
  await assert.rejects(c.orders(1), /Reconnect/)
  status = 429
  await assert.rejects(c.orders(1), (e) => e.retryAfter === 120000 && e.temporary)
  status = 200
  assert.deepEqual(await c.orders(1), [])
})
test('WooCommerce import checks identity, handles duplicate SKUs and can reduce a price', async (t) => {
  const f = await setup(t),
    w = f.w
  let changed = 0
  f.clients.WooCommerce.products = async () => [
    { sku: 'C1', title: 'Duplicate', remote: '2', quantity: 1, price: 15 },
    { sku: 'U1', title: 'Imported', remote: '3', quantity: 3, price: 25 },
  ]
  f.clients.WooCommerce.reduce = async (l, v, expected) => {
    assert.equal(l.id, '3')
    assert.equal(expected, 25)
    changed = v
  }
  w.preference({ imports: true })
  await w.tick()
  const imported = f.store.list().find((x) => x.sku === 'U1')
  assert.equal(f.store.list().length, 2)
  assert.equal(imported.available, 3)
  let job = w.schedule('price', 'WooCommerce', imported.id)
  job.price = 20
  job.expected = 25
  await w.tick()
  assert.equal(changed, 20)
  assert.equal(f.store.one(imported.id).prices.WooCommerce, 20)
  w.schedule('import', 'WooCommerce')
  await w.tick()
  assert.equal(f.store.list().length, 2)
})
test('read-only retry after lost publish confirmation never repeats POST', async (t) => {
  const f = await setup(t)
  let i = 0
  f.clients.Etsy.inspect = async () => {
    if (!i++) throw Object.assign(Error(), { temporary: true })
    return 'active'
  }
  await f.post()
  assert.equal(f.w.state.jobs[1].links.Etsy.state, 'Check manually')
  f.time += 30001
  await f.w.tick()
  assert.equal(f.writes, 2)
  assert.equal(f.w.state.jobs[1].links.Etsy.state, 'Live')
})
test('partial payment quantity decrements once, reversal flags review, no relisting', async (t) => {
  let f = await setup(t)
  f.w.update([{ ...f.store.one(1), quantity: 3 }])
  f.w.publish(1, ['WooCommerce'], { urls: ['https://example.org/test.jpg'] }, f.time, 2)
  await f.w.tick()
  f.sale()
  f.events[0].units = 2
  f.w.scan()
  await f.w.tick()
  assert.equal(f.store.one(1).available, 1)
  f.events.push({ ...f.events[0], key: 'rev', reversed: true })
  f.w.scan()
  await f.w.tick()
  assert.equal(f.store.one(1).available, 1)
  assert.ok(f.w.state.jobs[1].conflict)
  assert.equal(f.ends, 0)
})
test('credentials migrate using system encryption and disable on insecure Linux fallback', async (t) => {
  let dir = tmp(t),
    { vault } = await import('../vault.mjs'),
    config = require('../settings.example.json')
  let fixture = structuredClone(config)
  fixture.etsy.secret = 'test credential'
  let p = path.join(dir, 'settings.json')
  fs.writeFileSync(p, JSON.stringify(fixture))
  let unavailable = vault(
    dir,
    { isEncryptionAvailable: () => true, getSelectedStorageBackend: () => 'basic_text' },
    config,
  )
  assert.ok(unavailable.warning)
  assert.equal(unavailable.creds.etsy.secret, '')
  const mock = {
    isEncryptionAvailable: () => true,
    encryptString: (s) => Buffer.from(s).reverse(),
    decryptString: (b) => b.reverse().toString(),
  }
  let v = vault(dir, mock, config)
  assert.equal(v.creds.etsy.secret, 'test credential')
  assert.doesNotMatch(fs.readFileSync(p, 'utf8'), /test credential/)
  assert.equal(vault(dir, mock, config).creds.etsy.secret, 'test credential')
})
test('stop aborts a running network request and blocks next task', async (t) => {
  let f = await setup(t)
  let count = 0
  f.clients.WooCommerce.orders = async (_, signal) =>
    new Promise((resolve, reject) => signal.addEventListener('abort', () => reject(Error('abort'))))
  f.clients.Etsy.orders = async () => {
    count++
    return []
  }
  f.w.scan()
  let work = f.w.tick()
  f.w.preference({ paused: true })
  await work
  assert.equal(count, 0)
  assert.equal(f.w.state.queue[0].status, 'review')
  assert.equal(f.w.state.success, undefined)
})
test('Etsy and eBay mapped paid events and confirmed status use exact IDs', async (t) => {
  let { channel } = await import('../channels.mjs')
  let old = global.fetch
  t.after(() => (global.fetch = old))
  global.fetch = async (url) => {
    if (url.includes('token')) return Response.json({ access_token: 'fake', expires_in: 600 })
    if (url.includes('fulfillment'))
      return Response.json({
        orders: [
          {
            orderId: 'A',
            orderPaymentStatus: 'PAID',
            lineItems: [
              {
                legacyItemId: '91',
                lineItemId: '5',
                quantity: 1,
                lineItemCost: { currency: 'USD', value: '45.00' },
              },
            ],
          },
        ],
      })
    if (url.includes('receipts'))
      return Response.json({
        results: [
          {
            receipt_id: 3,
            is_paid: true,
            create_timestamp: 1700000000,
            transactions: [
              {
                transaction_id: 5,
                listing_id: 123,
                quantity: 1,
                price: { amount: 6400, divisor: 100, currency_code: 'USD' },
              },
            ],
          },
        ],
      })
    if (url.includes('offer/'))
      return Response.json({ offerId: '12', status: 'PUBLISHED', listing: { listingId: '91' } })
    return Response.json({ listing_id: 123, shop_id: 2, state: 'inactive' })
  }
  let e = channel('eBay', {}),
    s = channel('Etsy', { shop: '2' })
  assert.equal((await e.orders(1))[0].amount, 45)
  assert.equal((await s.orders(1))[0].amount, 64)
  assert.equal(await e.inspect({ id: '91', offer: '12' }), 'active')
  assert.equal(await s.inspect({ id: 123 }), 'inactive')
  await assert.rejects(e.inspect({ id: '92', offer: '12' }), /identity/)
})
