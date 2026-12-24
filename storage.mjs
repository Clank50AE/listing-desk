import { DatabaseSync } from 'node:sqlite'
import fs from 'node:fs'
import path from 'node:path'
export const platforms = [
  'eBay',
  'Etsy',
  'WooCommerce',
  'Poshmark',
  'Mercari',
  'Facebook Marketplace',
  'Depop',
  'Vinted',
  'Grailed',
  'OfferUp',
  'Craigslist',
  'Other',
]
export function check(ok, msg) {
  if (!ok) throw Error(msg)
}
export const validMoney = (v) => Number.isFinite(v) && v >= 0 && v <= 100000000
export const stamp = () => new Date().toLocaleDateString('sv-SE')
export function normalize(raw) {
  const x = structuredClone(raw)
  check(
    Number.isSafeInteger(x.id) &&
      x.id > 0 &&
      x.id < 8640000000000000 &&
      typeof x.title === 'string' &&
      x.title.trim() &&
      x.title.length <= 500,
    'Enter a title and a valid item ID.',
  )
  for (let k of ['photos', 'sites', 'live']) check(Array.isArray(x[k]), 'Invalid item list.')
  check(
    [...x.sites, ...x.live].every((s) => platforms.includes(s)) &&
      x.photos.length <= 40 &&
      x.photos.every(
        (p) =>
          typeof p === 'string' &&
          p.length < 16000000 &&
          /^data:image\/(jpeg|webp|png);base64,[a-z0-9+/=]+$/i.test(p),
      ),
    'Check marketplaces or images (up to 40).',
  )
  check(x.originalPrice == null || validMoney(x.originalPrice), 'Check original retail price.')
  check(validMoney(x.price) && validMoney(x.cost), 'Check prices and costs.')
  for (let k of [
    'sku',
    'brand',
    'condition',
    'size',
    'desc',
    'bin',
    'category',
    'shipping',
    'style',
    'color',
    'keywords',
  ]) {
    x[k] = String(x[k] ?? '').trim()
    check(x[k].length <= 16000, 'Text is too long.')
  }
  check(
    x.urls == null ||
      (typeof x.urls === 'object' &&
        Object.entries(x.urls).every(
          ([k, u]) => platforms.includes(k) && typeof u === 'string' && /^https:\/\//.test(u),
        )),
    'Invalid item URLs.',
  )
  x.sku ||= 'LD-' + x.id
  x.quantity ??= 1
  check(
    Number.isSafeInteger(x.quantity) && x.quantity >= 1 && x.quantity <= 99999,
    'Quantity must be a whole number from 1 to 99,999.',
  )
  x.sales ??= x.sale ? [{ ...x.sale, key: 'legacy-' + x.id, units: 1, cost: x.cost }] : []
  check(
    Array.isArray(x.sales) &&
      x.sales.every(
        (s) =>
          s &&
          typeof s.key === 'string' &&
          platforms.includes(s.market) &&
          [s.fees, s.shipping, s.packaging].every((n) => n === undefined || validMoney(n)) &&
          Number.isFinite(Date.parse(s.date)) &&
          /^\d{4}-\d\d-\d\d$/.test(s.date) &&
          validMoney(s.amount) &&
          validMoney(s.expenses) &&
          validMoney(s.cost) &&
          Number.isSafeInteger(s.units) &&
          s.units > 0 &&
          (!s.reversed || ['Cancellation', 'Return'].includes(s.reversed)),
      ),
    'Check sale records.',
  )
  x.available = x.quantity - x.sales.reduce((n, s) => n + (s.reversed ? 0 : s.units), 0)
  check(x.available >= 0, 'Quantity is below the number sold.')
  x.sale = x.available === 0 ? x.sales.filter((s) => !s.reversed).at(-1) : null
  x.created ??= new Date(Math.min(x.id, Date.now())).toISOString().slice(0, 10)
  check(typeof x.created === 'string' && /^\d{4}-\d\d-\d\d$/.test(x.created), 'Check listing date.')
  for (const [m, v] of Object.entries(x.prices || {}))
    check(platforms.includes(m) && validMoney(v) && v > 0, 'Check market prices.')
  return x
}
export function storage(dir, mode) {
  const file = path.join(dir, mode + '.sqlite'),
    backupDir = path.join(dir, 'backups', mode)
  fs.mkdirSync(backupDir, { recursive: true, mode: 0o700 })
  const sql = new DatabaseSync(file)
  fs.chmodSync(file, 0o600)
  sql.exec(
    'PRAGMA synchronous=FULL;CREATE TABLE IF NOT EXISTS inventory(id INTEGER PRIMARY KEY,data TEXT NOT NULL);CREATE TABLE IF NOT EXISTS meta(k TEXT PRIMARY KEY,v TEXT NOT NULL)',
  )
  const get = (k) => JSON.parse(sql.prepare('SELECT v FROM meta WHERE k=?').get(k)?.v ?? 'null')
  const put = (k, v) => sql.prepare('INSERT OR REPLACE INTO meta VALUES(?,?)').run(k, JSON.stringify(v))
  function atomic(fn) {
    sql.exec('BEGIN IMMEDIATE')
    try {
      let r = fn()
      sql.exec('COMMIT')
      return r
    } catch (e) {
      sql.exec('ROLLBACK')
      throw e
    }
  }
  const one = (id) =>
    JSON.parse(sql.prepare('SELECT data FROM inventory WHERE id=?').get(id)?.data ?? 'null')
  const list = () =>
    sql
      .prepare('SELECT data FROM inventory ORDER BY id DESC')
      .all()
      .map((r) => JSON.parse(r.data))
  const index = () =>
    sql
      .prepare(
        "SELECT id,json_extract(data,'$.sku') sku,json_extract(data,'$.title') title,json_extract(data,'$.urls') urls FROM inventory",
      )
      .all()
      .map((v) => ({ ...v, urls: JSON.parse(v.urls || 'null') }))
  const write = (x) => {
    x = normalize(x)
    x.rev = (one(x.id)?.rev || 0) + 1
    sql.prepare('INSERT OR REPLACE INTO inventory VALUES(?,?)').run(x.id, JSON.stringify(x))
    return x
  }
  const backups = () =>
    fs
      .readdirSync(backupDir)
      .filter((n) => /^\d+-[a-z]+\.sqlite$/.test(n))
      .sort()
      .reverse()
  function snapshot(reason = 'daily') {
    const dest = path.join(backupDir, Date.now() + '-' + reason + '.sqlite')
    sql.prepare('VACUUM INTO ?').run(dest)
    fs.chmodSync(dest, 0o600)
    for (const n of backups().slice(14)) fs.unlinkSync(path.join(backupDir, n))
    return path.basename(dest)
  }
  function restore(name) {
    check(backups().includes(name), 'Choose an existing backup.')
    const source = new DatabaseSync(path.join(backupDir, name), { readOnly: true })
    try {
      check(
        source.prepare('PRAGMA integrity_check').get().integrity_check === 'ok',
        'Backup is damaged.',
      )
      const items = source
        .prepare('SELECT data FROM inventory')
        .all()
        .map((r) => normalize(JSON.parse(r.data)))
      const rows = source.prepare('SELECT k,v FROM meta').all()
      const state = JSON.parse(rows.find((r) => r.k === 'worker').v)
      check(state.mode === mode && state.jobs && state.queue, 'Wrong backup type.')
      snapshot('restore')
      atomic(() => {
        sql.exec('DELETE FROM inventory;DELETE FROM meta')
        for (const row of rows) put(row.k, JSON.parse(row.v))
        for (const x of items) write(x)
        state.prefs.paused = true
        state.prefs.remove = false
        for (const t of state.queue) if (!['done', 'cancelled'].includes(t.status)) t.status = 'review'
        put('worker', state)
      })
    } finally {
      source.close()
    }
  }
  return {
    get,
    put,
    index,
    atomic,
    write,
    one,
    list,
    restore,
    snapshot,
    backups,
    close: () => sql.close(),
    delete: (id) => sql.prepare('DELETE FROM inventory WHERE id=?').run(id),
  }
}
