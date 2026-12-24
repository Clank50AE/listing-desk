const test = require('node:test'),
  assert = require('node:assert/strict')
const { autofill, payload } = require('../autofill.cjs')
const x = {
  id: 1,
  title: 'Shirt',
  price: 20,
  prices: { Mercari: 24 },
  cost: 8,
  bin: 'Private box',
  available: 1,
  photos: ['data:image/jpeg;base64,YQ=='],
}
const ctx = { id: 1, market: 'Mercari', rev: 1 }
const wc = { getURL: () => 'https://www.mercari.com/sell/', isLoadingMainFrame: () => false }
test('retail price is independent from private cost and inventory fields', () => {
  const data = payload(x, 'Mercari')
  assert.equal(data.price, '24')
  assert.equal(data.originalPrice, '')
  assert.equal(payload({ ...x, originalPrice: 58 }, 'Mercari').originalPrice, '58')
  for (const key of ['bin', 'cost', 'photos', 'sales', 'urls', 'id'])
    assert(!Object.hasOwn(data, key))
})
test('no injection on unrelated pages, stale or linked stock, loading or busy forms', async () => {
  let calls = 0
  const page = {
    ...wc,
    executeJavaScriptInIsolatedWorld: async () => {
      calls++
    },
  }
  for (const [tab, c, item] of [
    [{ ...page, getURL: () => 'https://www.mercari.com.evil.test/sell/' }, ctx, x],
    [page, ctx, null],
    [page, ctx, { ...x, urls: { Mercari: 'existing' } }],
    [{ ...page, isLoadingMainFrame: () => true }, ctx, x],
    [page, { ...ctx, busy: true }, x],
  ]) {
    assert((await autofill(tab, c, () => item, true)).error)
  }
  assert.equal(calls, 0)
})
test('unchecked photos stay local, interruptions suppress automatic photo repeats', async () => {
  const sent = []
  const tab = {
    ...wc,
    executeJavaScriptInIsolatedWorld: async (world, [{ code }]) => {
      assert.equal(world, 1007)
      sent.push(code.includes('data:image/jpeg'))
      if (sent.length === 2) throw Error()
      return { photos: 0 }
    },
  }
  await autofill(tab, ctx, () => x, false)
  await autofill(tab, ctx, () => x, true)
  await autofill(tab, ctx, () => x, true)
  assert.deepEqual(sent, [false, true, false])
})
