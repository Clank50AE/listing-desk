const test = require('node:test')
const assert = require('node:assert/strict')
const { parse, same, fields, pending } = require('../public/listings.js')
const { shortcut, writePhotos } = require('../transfer.cjs')
const fs = require('node:fs')
const posh = 'https://poshmark.com/listing/Coat-abcdef012345678901234567'
const merc = 'https://www.mercari.com/us/item/m123456789/'
const fb = 'https://www.facebook.com/marketplace/item/34567/'
const names = ['Poshmark', 'Mercari', 'Facebook Marketplace']
const x = {
  title: 'Coat',
  desc: 'Wool',
  price: 42,
  prices: { Mercari: 45 },
  size: 'S',
  live: names,
  available: 0,
  sale: { market: 'Poshmark' },
}
test('listing identity matches the permanent ID across aliases and tracking links', () => {
  assert(same(names[0], posh, posh.replace('Coat', 'Vintage') + '?ref=123'))
  assert(same(names[1], merc, merc.replace('www.', '').replace('/us', '')))
  assert(same(names[2], fb, fb.replace('www.', 'm.') + '#details'))
  for (const [i, url] of [posh, merc, fb].entries()) {
    for (const invalid of [
      url.replace('https', 'http'),
      url.replace('.com', '.com.fake.org'),
      url + 'edit',
      url.replace('https://', 'https://foo@'),
    ])
      assert(!parse(names[i], invalid))
    assert(!parse(names[(i + 1) % 3], url))
  }
})
test('no suggested removal on partial sales, conflicts, origin or worker-owned listing', () => {
  assert.deepEqual(pending(x), names.slice(1))
  assert.deepEqual(pending({ ...x, available: 1 }), [])
  assert.deepEqual(pending(x, { conflict: 'review' }), [])
  assert.deepEqual(pending(x, { links: { Mercari: {} } }), [names[2]])
})
test('transfer requires the exact create page, an explicit shortcut and current inventory', () => {
  const key = { type: 'keyDown', control: true, shift: true, code: 'Digit2' }
  const ctx = { id: 2, rev: 3, market: 'Mercari' }
  const url = 'https://www.mercari.com/sell/'
  const run = (u, k = key, lookup = () => x) => shortcut(k, ctx, u, lookup)
  assert.equal(run(url).text, '45')
  assert.equal(run(url, key, () => null).text, undefined)
  for (const u of [merc, fb, url + 'login', url.replace('.com', '.com.evil.net')]) assert(!run(u))
  for (const k of [{ isAutoRepeat: true }, { alt: true }, { shift: false }, { code: 'Digit9' }])
    assert(!run(url, { ...key, ...k }))
  assert.equal(fields(x, names[0]).description, 'Wool\nSize: S')
})
test('preserve upload order and supported image formats', (t) => {
  const dir = fs.mkdtempSync(require('node:path').join(require('node:os').tmpdir(), 'photos-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const files = writePhotos(
    dir,
    ['png', 'jpeg', 'webp'].map((m) => 'data:image/' + m + ';base64,YQ=='),
  )
  assert.deepEqual(
    files.map((f) => require('node:path').basename(f)),
    ['01.png', '02.jpg', '03.webp'],
  )
  assert.throws(() => writePhotos(dir, ['data:text/html;base64,YQ==']))
})
test('guided shortcut follows site order, skips blanks and stops at the end', () => {
  const key = { type: 'keyDown', control: true, shift: true, code: 'Space' }
  for (const [market, url, expected] of [
    ['Mercari', 'https://www.mercari.com/sell/', ['Coat', 'Wool\nSize: S', '45']],
    [
      'Facebook Marketplace',
      'https://www.facebook.com/marketplace/create/item',
      ['Coat', '42', 'Wool\nSize: S'],
    ],
    ['Poshmark', 'https://poshmark.com/create-listing', ['Coat', 'Wool\nSize: S', '42']],
  ]) {
    const ctx = { market }
    for (const value of expected) {
      const result = shortcut(key, ctx, url, () => x)
      assert.equal(result.text, value)
      ctx.cursor = result.cursor
    }
    assert.equal(shortcut(key, ctx, url, () => x).text, undefined)
    assert.equal(
      shortcut(key, { market, cursor: 1 }, url, () => ({ ...x, desc: '', size: '' })).text,
      expected.includes('45') ? '45' : '42',
    )
    assert.equal(shortcut(key, { market }, url, () => null).text, undefined)
  }
})
