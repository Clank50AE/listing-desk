let sync = { jobs: {}, enabled: [] },
  viewName = '',
  busyUI = false
const byId = (id) => items.find((x) => x.id === Number(id))
const localDate = () => new Date().toLocaleDateString('sv-SE')
async function request(action, args = {}) {
  let r = await native.request({ action, ...args })
  if (r?.failure) throw Error(r.failure)
  return r
}
async function attempt(fn) {
  try {
    await fn()
  } catch (e) {
    alert(e.message || 'Could not finish. Please try again.')
  }
}
async function change(action, args = {}) {
  sync = await request(action, args)
  items = await request('list')
  items.forEach(reconcile)
  badge()
}
async function save(x, next = homePage) {
  await change('save', { rows: [x] })
  next(byId(x.id))
}
function reconcile(x) {
  const j = sync.jobs[x.id]
  if (!j) return
  x.live = [
    ...new Set([
      ...x.live.filter((k) => !j.links[k] && k !== j.sold),
      ...Object.keys(j.links).filter((k) =>
        ['Live', 'Stock review', 'Awaiting removal', 'Removing', 'Check removal'].includes(
          j.links[k].state,
        ),
      ),
    ]),
  ]
}
function badge() {
  $('env').textContent =
    (sync.demo ? 'Practice' : 'Live') +
    ' · ' +
    (sync.prefs.paused
      ? 'Stopped'
      : sync.running
        ? 'Working'
        : sync.prefs.monitor
          ? 'Monitoring'
          : 'Manual')
  $('halt').textContent = sync.prefs.paused ? 'Resume automation' : 'Stop automation'
}
function previous() {
  return new Promise((resolve, reject) => {
    let r = indexedDB.open('ListingDesk', 1)
    r.onupgradeneeded = () => r.result.createObjectStore('items', { keyPath: 'id' })
    r.onerror = () =>
      reject(Error('Cannot read your original inventory. Close older copies and restart.'))
    r.onsuccess = () => {
      let q = r.result.transaction('items').objectStore('items').getAll()
      q.onsuccess = () => {
        resolve(q.result)
        r.result.close()
      }
      q.onerror = () => reject(Error('Import failed. Original records are intact.'))
    }
  })
}
async function initPlus() {
  let s = await request('status')
  await change('init', { rows: s.migrated ? [] : await previous() })
  window.ready = true
  startDesktop()
  for (let [id, fn] of Object.entries({
    dash: overview,
    home: homePage,
    cross: crossList,
    add: () => edit(),
    analytics: stats,
    activity: historyPage,
    connections: connections,
    automation: center,
    settings: settingsPage,
    batch: bulk,
  })) {
    $(id).onclick = () => go(() => attempt(fn))
  }
  $('halt').onclick = () =>
    attempt(async () => {
      if (
        sync.prefs.paused &&
        !confirm('Resume scheduled tasks? This can restart previously approved actions.')
      )
        return
      sync = await request(sync.prefs.paused ? 'prefs' : 'stop', { p: { paused: false } })
      badge()
      toast(sync.prefs.paused ? 'Stopped. Verify requests already sent.' : 'Automation resumed.')
      if (!dirty && browser.hidden) center()
    })
  overview()
  setInterval(async () => {
    if (busyUI) return
    try {
      let s = await request('status'),
        diff = s.revision !== sync.revision
      let changed = diff || s.history[0]?.at !== sync.history[0]?.at || s.running !== sync.running
      sync = s
      badge()
      if (diff) {
        items = await request('list')
        items.forEach(reconcile)
        if (!browser.hidden && current && byId(current.id)?.rev !== current.rev) {
          const refreshed = byId(current.id)
          closeBrowser()
          if (refreshed) desk(refreshed)
          else overview()
          toast('Stock or listing changed. Check this item before continuing.')
        }
      }
      if (browserRuns.isActive() && sync.prefs.paused) {
        overview()
        toast('Browser queue paused.')
      }
      autoOpenRemoval()
      if (changed && !dirty && browser.hidden && !document.querySelector('dialog[open]')) {
        if ($('dashView')) overview()
        else if ($('taskList')) tasks()
        else if ($('q')) $('q').oninput()
        else if (current && !$('form') && !$('publish') && !$('reduce')) desk(byId(current.id))
      }
    } catch {
      toast('Could not read the worker. Check Activity.')
    }
  }, 3500)
}
function panel(x) {
  const j = sync.jobs[x.id],
    targets = x.sites.filter((k) => sync.enabled.includes(k) && !x.live.includes(k) && !j?.links[k])
  const box = document.createElement('section')
  $('app').querySelector('nav').after(box)
  if (j) {
    box.innerHTML =
      '<h2>Listing status</h2>' +
      Object.entries(j.links)
        .map(
          ([m, l]) =>
            '<div class=market><b>' +
            m +
            '</b> · ' +
            esc(l.state) +
            ' ' +
            esc(l.id || '') +
            ' ' +
            esc(l.error) +
            '</div>',
        )
        .join('') +
      (j.conflict
        ? '<aside>' +
          esc(j.conflict) +
          '</aside>' +
          btn('I reviewed this issue', async () => {
            if (confirm('Reviewed the order, listing and stock?')) {
              await change('resolve', { id: x.id })
              desk(byId(x.id))
            }
          })
        : '')
    for (const [m, l] of Object.entries(j.links)) {
      if (!l.id && l.state === 'Check manually' && !j.sold)
        box.insertAdjacentHTML(
          'beforeend',
          btn('Review failed ' + m + ' submission', async () => {
            if (
              !confirm(
                'Check your seller account first. Continue ONLY if you verified there is no listing, offer or draft for this item on ' +
                  m +
                  '. Allow a fresh submission?',
              )
            )
              return
            await change('resetLink', { id: x.id, market: m })
            desk(byId(x.id))
          }),
        )
      if (l.url && shopName(l.url) === m)
        box.insertAdjacentHTML(
          'beforeend',
          btn('Open ' + m, () => browse([[m, l.url]])),
        )
      if (!sync.enabled.includes(m) && !['Sold', 'Removed', 'Manually closed'].includes(l.state))
        box.insertAdjacentHTML(
          'beforeend',
          btn('Confirm ' + m + ' closed', async () => {
            if (confirm('Verified the page is no longer for sale?')) {
              await change('manualEnd', { id: x.id, market: m })
              desk(byId(x.id))
            }
          }),
        )
      if (
        sync.enabled.includes(m) &&
        l.id &&
        ['Check manually', 'Check removal', 'Awaiting removal'].includes(l.state)
      )
        box.insertAdjacentHTML(
          'beforeend',
          btn('Recheck ' + m, async () => {
            if (!j.sold || confirm('Attempt removal if this listing is active?')) {
              await change('recheck', { id: x.id, market: m })
              center()
            }
          }),
        )
    }
    if (!sync.demo && j.links.WooCommerce?.state === 'Live')
      box.insertAdjacentHTML(
        'beforeend',
        '<details><summary>Schedule a WooCommerce price reduction</summary>' +
          field('reduce', 'New price ($)', '', 'number') +
          field('reduceAt', 'When · local time', '', 'datetime-local') +
          btn('Schedule price change', async () => {
            const price = +$('reduce').value,
              due = new Date($('reduceAt').value).getTime()
            if (
              confirm(
                'Change the live WooCommerce price to ' +
                  money(price) +
                  ' at ' +
                  new Date(due).toLocaleString() +
                  '?',
              )
            ) {
              await change('price', { id: x.id, rev: x.rev, due, p: { price } })
              center()
            }
          }) +
          '</details>',
      )
    if (sync.demo && !j.sold)
      for (let k of Object.keys(j.links))
        if (j.links[k].state === 'Live')
          box.insertAdjacentHTML(
            'beforeend',
            btn('Simulate sale on ' + k, () => sale(x, k)),
          )
  }
  if (!targets.length || !x.available || j?.sold) {
    if (!j) box.remove()
    return
  }
  box.insertAdjacentHTML(
    'beforeend',
    '<h2>' +
      (sync.demo ? 'Practice publishing' : 'Publish to stores') +
      '</h2><p>' +
      targets.map((k) => k + ' ' + money(x.prices?.[k] || x.price)).join(' · ') +
      '</p>' +
      (!sync.demo ? publishFields(targets, x) : '') +
      field('due', 'Schedule locally · blank runs now', '', 'datetime-local') +
      '<button class=primary id=publish>' +
      (sync.demo ? 'Simulate publish everywhere' : 'Schedule or publish') +
      '</button>',
  )
  if (!sync.demo) {
    for (let [field, key] of Object.entries({
      ebCategory: 'category',
      ebCondition: 'condition',
      taxonomy: 'taxonomy',
      maker: 'maker',
      era: 'era',
      urls: 'urls',
      aspects: 'aspects',
    })) {
      let v = x.mapping?.[key]
      if ($(field) && v)
        $(field).value = key === 'aspects' ? JSON.stringify(v) : Array.isArray(v) ? v.join('\n') : v
    }
    box.insertAdjacentHTML(
      'beforeend',
      btn('Save publishing fields', () => save({ ...x, mapping: publishingData() }, desk)),
    )
  }
  $('publish').onclick = () =>
    attempt(async () => {
      const due = $('due').value ? new Date($('due').value).getTime() : Date.now(),
        p = publishingData()
      if (
        !confirm(
          (sync.demo ? 'Simulate' : 'Publish') +
            ' ' +
            x.available +
            ' unit(s) of ' +
            x.title +
            ' on ' +
            targets.join(', ') +
            ' at ' +
            new Date(due).toLocaleString() +
            '? ' +
            (sync.demo ? '' : 'Real fees may apply.'),
        )
      )
        return
      const form = $('publish')
      form.disabled = true
      form.textContent = 'Submitting…'
      try {
        await change('publish', { id: x.id, targets, p, due, rev: x.rev })
        if (form.isConnected) desk(byId(x.id))
      } finally {
        form.disabled = false
        form.textContent = 'Schedule or publish'
      }
    })
}
function publishFields(targets, x) {
  const defaults = JSON.parse(localStorage.listingDefaults || '{}')
  return (
    (targets.some((k) => ['WooCommerce', 'eBay'].includes(k))
      ? '<label>Public HTTPS photo links · one per line<textarea id=urls></textarea></label>'
      : '') +
    (targets.includes('eBay')
      ? field('ebCategory', 'eBay leaf category ID', defaults[x.category]?.category) +
        field(
          'ebCondition',
          'Condition code',
          { new: 'NEW', 'new with tags': 'NEW' }[x.condition.toLowerCase()] || '',
        ) +
        field(
          'aspects',
          'Item specifics · review before posting',
          JSON.stringify({
            ...(x.brand ? { Brand: [x.brand] } : {}),
            ...(x.size ? { Size: [x.size] } : {}),
          }),
        )
      : '') +
    (targets.includes('Etsy')
      ? field('taxonomy', 'Etsy taxonomy ID', defaults[x.category]?.taxonomy) +
        field('maker', 'Etsy maker code') +
        field('era', 'Etsy production period')
      : '') +
    (x.category
      ? btn('Remember category mapping', () => {
          defaults[x.category] = {
            category: $('ebCategory')?.value,
            taxonomy: $('taxonomy')?.value,
          }
          localStorage.listingDefaults = JSON.stringify(defaults)
          toast('Saved for ' + x.category)
        })
      : '')
  )
}
function publishingData() {
  const v = (id) => $(id)?.value.trim()
  return {
    urls: (v('urls') || '').split(/\s+/).filter(Boolean),
    category: v('ebCategory'),
    condition: v('ebCondition'),
    aspects: JSON.parse(v('aspects') || '{}'),
    taxonomy: v('taxonomy'),
    maker: v('maker'),
    era: v('era'),
  }
}
function itemExtras(x) {
  let s = document.createElement('section')
  s.innerHTML =
    '<h2>' +
    x.available +
    ' available · ' +
    esc(x.sku) +
    '</h2><p>' +
    esc(x.bin || 'No bin assigned') +
    ' · ' +
    esc(x.category) +
    '</p>' +
    x.sales
      .map(
        (v) =>
          '<p>' +
          esc(v.date) +
          ' · ' +
          esc(v.market) +
          ' · ' +
          v.units +
          ' × ' +
          money(v.amount / v.units) +
          ' ' +
          (v.reversed ? esc(v.reversed) : v.estimated ? 'Estimate' : 'Confirmed') +
          '</p>' +
          (v.reversed
            ? ''
            : btn('Review sale', () => sale(x, v.market, v)) +
              ['Return', 'Cancellation']
                .map((reason) =>
                  btn(reason, async () => {
                    if (
                      confirm(
                        reason +
                          ' restores ' +
                          v.units +
                          ' unit(s) locally. Check all listings before reselling.',
                      )
                    ) {
                      await change('reverse', { id: x.id, key: v.key, p: { reason }, rev: x.rev })
                      desk(byId(x.id))
                    }
                  }),
                )
                .join('')),
      )
      .join('')
  $('app').querySelector('footer').before(s)
}
function sale(x, source, s) {
  actions = []
  s = s || {}
  page(
    '<h1>' +
      (s.key ? 'Review sale' : 'Record sale') +
      '</h1><form id=form><section><h2>' +
      esc(x.title) +
      '</h2><label>Sold on <select id=market required ' +
      (s.key ? 'disabled' : '') +
      '><option value="">Choose marketplace</option>' +
      x.sites
        .map((m) => '<option ' + (source === m ? 'selected' : '') + '>' + m + '</option>')
        .join('') +
      '</select></label>' +
      field('date', 'Sale date', s.date || localDate(), 'date', true) +
      '<div class=row>' +
      field('units', 'Units sold', s.units || 1, 'number', true) +
      field(
        'amount',
        'Total sale price ($)',
        s.amount ?? x.prices?.[source] ?? x.price,
        'number',
        true,
      ) +
      '</div><div class=row>' +
      field('fees', 'Fees ($)', s.fees ?? s.expenses ?? 0, 'number', true) +
      field('shipping', 'Shipping ($)', s.shipping ?? 0, 'number', true) +
      field('packaging', 'Packaging ($)', s.packaging ?? 0, 'number', true) +
      '</div><label><input type=checkbox id=estimated ' +
      (s.estimated ? 'checked' : '') +
      '>Amounts are estimates</label><p>Item cost per unit ' +
      money(s.cost ?? x.cost) +
      '</p><button class=primary>Save sale</button> ' +
      btn('Cancel', () => desk(x)) +
      '</section></form>',
  )
  $('units').step = 1
  $('units').min = 1
  $('units').max = s.units || x.available
  $('units').disabled = !!s.key
  $('form').oninput = () => (dirty = true)
  $('form').onsubmit = (e) => {
    e.preventDefault()
    attempt(async () => {
      let p = { date: $('date').value, estimated: $('estimated').checked }
      for (let n of ['fees', 'shipping', 'packaging', 'units', 'amount']) p[n] = +$(n).value
      if (
        !s.key &&
        sync.prefs.remove &&
        x.available === p.units &&
        !confirm('Confirm payment and allow removal of the other connected listings?')
      )
        return
      await change(s.key ? 'finalize' : 'sale', {
        id: x.id,
        market: $('market').value,
        rev: x.rev,
        key: s.key,
        p,
      })
      desk(byId(x.id))
    })
  }
}
