let current = null,
  queue = [],
  index = 0
const visited = new Set()
const browser = $('browser'),
  tools = $('sidebar')
function closeBrowser() {
  browserRuns.pause()
  current = null
  browser.hidden = true
  tools.hidden = true
  tools.replaceChildren()
  document.body.classList.remove('browse')
  native.control('close')
}
native.hint(toast)
function showField({ id, rev, market, cursor = 0 }) {
  if (!$('quickField') || current?.id !== id || current.rev !== rev || queue[index]?.[0] !== market)
    return
  const keys = listingTools.sequence(current, market)
  $('quickField').textContent =
    cursor < keys.length
      ? 'Next · ' + keys[cursor] + ' (' + (cursor + 1) + ' of ' + keys.length + ')'
      : 'Check the fields on the site'
}
native.cursor(showField)
native.location((s) => {
  $('address').textContent = s || 'Opening…'
  const m = queue[index]?.[0]
  const page = listingTools.parse(m, s)
  if ($('matchedSale')) {
    const matches = items.filter(
      (x) => x.available && x.live.includes(m) && listingTools.same(m, s, x.urls?.[m]),
    )
    const button = $('matchedSale')
    button.hidden = matches.length !== 1
    if (!button.hidden) {
      const x = matches[0]
      button.textContent = 'Review sale · ' + x.title + ' · ' + x.sku
      button.onclick = async () => {
        if (
          listingTools.same(m, await native.control('url'), s) &&
          x.rev === byId(x.id)?.rev &&
          confirm('Have you verified the paid sale of ' + x.title + ' in your seller account?')
        )
          sale(x, m)
      }
    }
  }
  if ($('fillBox')) $('fillBox').hidden = !page?.create
  if ($('transfer')) $('transfer').hidden = !page?.create
  if ($('candidate')) {
    if ($('linkPage')) {
      $('linkPage').disabled = !page?.id
      $('linkPage').className = page?.id ? 'primary' : ''
      if (page?.id && $('candidate').dataset.id !== page.id) {
        $('candidate').dataset.id = page.id
        $('candidate').scrollIntoView({ block: 'center' })
      }
    }
    $('candidate').textContent = page?.id
      ? 'Check listing ID ' + page.id + ' before linking.'
      : 'Open the published listing to link it.'
  }
})
function removals(x) {
  const job = sync.jobs[x.id]
  return listingTools
    .pending(x, job)
    .map((m) => {
      const link = x.urls?.[m]
      if (
        !listingTools.parse(m, link)?.id ||
        items.some((y) => y.id !== x.id && listingTools.same(m, link, y.urls?.[m]))
      )
        return null
      return [m, listingTools.parse(m, link).url]
    })
    .filter(Boolean)
}
function openRemovals(x) {
  let list = removals(x)
  if (!list.length) return desk(x)
  current = x
  browse(list)
}
function autoOpenRemoval() {
  if (
    sync.demo ||
    sync.prefs.paused ||
    dirty ||
    !browser.hidden ||
    !document.hasFocus() ||
    localStorage.salePages !== 'yes' ||
    !($('dashView') || $('q')) ||
    document.querySelector('dialog[open]')
  )
    return
  for (let x of items) {
    if (!removals(x).length) continue
    const key = 'opened-sale-' + x.id
    if (localStorage.getItem(key) === x.sale.key) continue
    localStorage.setItem(key, x.sale.key)
    openRemovals(x)
    break
  }
}
function shopName(url) {
  try {
    let host = new URL(url).hostname
    return Object.keys(markets).find(
      (m) =>
        markets[m] &&
        host.split('.').slice(-2).join('.') ===
          markets[m].split('/')[0].split('.').slice(-2).join('.'),
    )
  } catch {}
}
function browse(list, i = 0, fresh = true) {
  if (!list.length) return toast('No saved listing pages available.')
  if (fresh && i === 0 && list !== queue) visited.clear()
  if (current && byId(current.id)?.rev !== current.rev)
    return byId(current.id) ? desk(byId(current.id)) : overview()
  queue = list
  index = i
  let [market, url] = list[i]
  if (!shopName(url)) return
  document.body.classList.add('browse')
  browser.hidden = tools.hidden = false
  $('address').textContent = 'Opening ' + market
  tools.innerHTML =
    '<small>' +
    (sync.demo ? 'REAL WEBSITES · PRACTICE INVENTORY' : 'LIVE MARKETPLACES') +
    '</small><h2>' +
    esc(current?.title || 'Marketplace browser') +
    '</h2><p>Sign in on the site. Check the address above before entering information.</p>'
  for (let [n, [name]] of list.entries()) {
    let b = document.createElement('button')
    b.textContent = name
    b.className = i === n ? 'primary' : ''
    b.onclick = () => browse(list, n, false)
    tools.append(b)
  }
  browserRuns.header()
  let x = current
  function button(text, fn) {
    let b = document.createElement('button')
    b.textContent = text
    b.onclick = () => attempt(fn)
    tools.append(b)
    return b
  }
  if (!x && assisted.includes(market) && !sync.demo) {
    const help = document.createElement('p')
    help.textContent =
      'Open a saved public listing to find the matching inventory record and review a paid sale.'
    const match = document.createElement('button')
    match.id = 'matchedSale'
    match.hidden = true
    match.className = 'primary'
    tools.append(help, match)
  }
  const transfer =
    x &&
    assisted.includes(market) &&
    !sync.demo &&
    !soldOn(x) &&
    !x.live.includes(market) &&
    listingTools.parse(market, url)?.create
  if (x) {
    let line = document.createElement('section')
    line.textContent = soldOn(x)
      ? 'Sold on ' + soldOn(x) + '. Remove the listing on the site first.'
      : 'Review and publish on the site. Open the public listing to link it here.'
    tools.append(line)
    if (!soldOn(x)) {
      if (transfer) {
        const fillBox = document.createElement('section')
        fillBox.id = 'fillBox'
        fillBox.hidden = true
        fillBox.innerHTML =
          '<strong>Fill this listing</strong><p>Use only where permitted. The site may save a draft and start uploading immediately. Check that the form and photos are empty.</p>'
        const pics = document.createElement('input')
        pics.type = 'checkbox'
        pics.checked = !!x.photos.length
        if (x.photos.length) {
          const label = document.createElement('label')
          label.append(pics, ' Include ' + x.photos.length + ' photos')
          fillBox.append(label)
        }
        const fill = document.createElement('button'),
          report = document.createElement('p')
        report.setAttribute('role', 'status')
        report.id = 'fillReport'
        fill.id = 'fillListing'
        fill.className = 'primary'
        const update = () => {
          fill.textContent = pics.checked ? 'Fill listing & photos' : 'Fill listing'
        }
        pics.onchange = update
        update()
        fill.onclick = async () => {
          if (fill.disabled) return
          fill.disabled = pics.disabled = true
          report.textContent = 'Filling empty fields…'
          try {
            const r = await native.autofill(x.id, x.rev, market, pics.checked)
            if (r.error) {
              report.textContent = r.error
              return
            }
            report.textContent = [
              r.filled.length ? 'Filled · ' + r.filled.join(', ') : 'No new fields filled.',
              r.check.length ? 'Check · ' + r.check.join(', ') : '',
              r.photos ? r.photos + ' photos passed to the page. Verify the upload previews.' : '',
              r.photoNote,
              'Review required options and shipping before you publish.',
            ]
              .filter(Boolean)
              .join('\n')
            if (r.photos) {
              pics.checked = false
              update()
            }
          } catch {
            report.textContent = 'Check the listing before trying again.'
          } finally {
            fill.disabled = pics.disabled = false
          }
        }
        fillBox.append(fill, report)
        tools.append(fillBox)
        const block = document.createElement('section')
        block.id = 'transfer'
        block.hidden = true
        block.innerHTML =
          '<strong id=quickField></strong><p>Click that field on the site, then press <b>Ctrl + Shift + Space</b>. Repeat for each field, or use Ctrl + Shift + a number below.</p>'
        const reset = document.createElement('button')
        reset.textContent = 'Restart fields'
        reset.onclick = () => native.control('restartFields')
        block.append(reset)
        if (x.photos.length) {
          const drag = document.createElement('button')
          drag.className = 'primary'
          drag.draggable = true
          drag.textContent = 'Drag photos to upload (' + x.photos.length + ')'
          drag.ondragstart = (e) => {
            e.preventDefault()
            native.dragPhotos()
          }
          drag.onclick = () => native.photos(x.id, x.photos)
          block.append(drag)
        }
        tools.append(block)
        showField({ id: x.id, rev: x.rev, market })
      }
      for (const [i, [key, value]] of Object.entries(listingTools.fields(x, market)).entries())
        if (value) {
          const copy = button('Copy ' + key, async () => {
            await navigator.clipboard.writeText(value)
            toast('Copied ' + key)
          })
          copy.title = value
          if (transfer) copy.textContent = i + 1 + ' · Copy ' + key
        }
      if (x.photos.length) button('Show photos', () => native.photos(x.id, x.photos))
      if (assisted.includes(market)) {
        const candidate = document.createElement('p')
        candidate.id = 'candidate'
        tools.append(candidate)
      }
      const linkButton = button('Link published page', async () => {
        const s = await native.control('url')
        if (
          items.some(
            (y) =>
              y.id !== x.id &&
              (y.urls?.[market] === s || listingTools.same(market, y.urls?.[market], s)),
          )
        )
          return toast('Already linked to a different item')
        if (shopName(s) !== market || !validItem(market, s))
          return toast('Open the public item page first.')
        if (!confirm('Link ' + s + ' to ' + x.title + '?')) return
        let url = new URL(s)
        url.search = ''
        url.hash = ''
        const updated = {
          ...x,
          live: [...new Set([...x.live, market])],
          urls: { ...x.urls, [market]: url.href },
        }
        await saveAndNext(updated, market)
      })
      if (assisted.includes(market)) {
        linkButton.id = 'linkPage'
        linkButton.disabled = true
      }
      if (x.live.includes(market)) button('Record sale here', () => sale(x, market))
    } else if (x.live.includes(market))
      button('Confirm removed', async () => {
        const active = await native.control('url')
        if (
          assisted.includes(market) &&
          listingTools.parse(market, active)?.id &&
          !listingTools.same(market, active, url)
        )
          return toast('Different listing open. Check the saved listing first.')
        if (assisted.includes(market) && !listingTools.same(market, url, x.urls?.[market]))
          return toast('Check the saved listing first.')
        if (
          confirm(
            'Have you verified removal of ' +
              x.title +
              ' on ' +
              market +
              '? This only updates your local record.',
          )
        )
          return saveAndNext({ ...x, live: x.live.filter((m) => m !== market) }, market)
      })
  }
  button('Reload target page', () => browse(list, i, true))
  tools.scrollTop = 0
  native.browse(
    url,
    fresh || !visited.has(market),
    transfer ? { id: x.id, rev: x.rev, market } : undefined,
  )
  visited.add(market)
}
function validItem(k, s) {
  if (assisted.includes(k)) return !!listingTools.parse(k, s)?.id
  let u = new URL(s)
  if (u.protocol !== 'https:' || u.username || u.password) return false
  let rule = {
    Poshmark: /^\/listing\/[^/]+/,
    'Facebook Marketplace': /^\/marketplace\/item\/\d+/,
    Mercari: /^\/(?:us\/)?item\/[^/]+/,
    eBay: /^\/itm\//,
    Etsy: /^\/listing\//,
    Depop: /^\/products\/(?!create)/,
    Vinted: /^\/items\/\d/,
    Grailed: /^\/listings\//,
    OfferUp: /^\/item\/detail\//,
    Craigslist: /\.html$/,
  }
  return !!rule[k]?.test(u.pathname)
}
async function saveAndNext(x, k) {
  let rest = queue.filter(([m]) => m !== k)
  await save(x, (saved) => {
    if (browserRuns.advance(saved, k)) return
    if (!rest.length) return desk(saved)
    current = saved
    browse(rest, 0, false)
  })
}
function listFor(x) {
  if (sync.jobs[x.id]?.conflict) return []
  if (soldOn(x))
    return [
      ...removals(x),
      ...x.live
        .filter(
          (k) =>
            !assisted.includes(k) &&
            markets[k] &&
            k !== soldOn(x) &&
            !sync.jobs[x.id]?.links[k] &&
            shopName(x.urls?.[k]) === k &&
            validItem(k, x.urls[k]),
        )
        .map((k) => [k, x.urls[k]]),
    ]
  return x.sites
    .filter(
      (k) =>
        markets[k] &&
        !sync.jobs[x.id]?.links[k] &&
        !x.live.includes(k) &&
        (!sync.enabled.includes(k) || sync.demo),
    )
    .map((m) => [m, 'https://' + markets[m]])
}
function desktopItem(x) {
  current = x
  let section = document.createElement('section'),
    list = listFor(x),
    linked = x.live.filter((k) => !sync.jobs[x.id]?.links[k] && shopName(x.urls?.[k]) === k)
  section.innerHTML =
    '<h2>' +
    (soldOn(x) ? 'Removal queue' : 'Publishing queue') +
    '</h2><p>' +
    (sync.demo
      ? 'Simulation does not publish anything. Pages opened in the built-in browser are real.'
      : 'Unconnected listings need review and submission on the site.') +
    '</p>'
  function button(t, f) {
    let b = document.createElement('button')
    b.textContent = t
    b.onclick = f
    section.append(b)
  }
  if (list.length)
    button(
      (soldOn(x) ? 'Remove on sites' : 'Open publishing queue') + ' (' + list.length + ')',
      () => browse(list),
    )
  if (linked.length && !soldOn(x))
    button('View linked pages', () => browse(linked.map((k) => [k, x.urls[k]])))
  if (section.querySelector('button')) $('app').querySelector('nav').after(section)
  if (
    soldOn(x) &&
    list.length &&
    !sync.demo &&
    !sync.prefs.paused &&
    !sync.jobs[x.id]?.conflict &&
    (localStorage.autoRemoval === 'yes' || localStorage.salePages === 'yes') &&
    x.sale &&
    localStorage.getItem('opened-sale-' + x.id) !== x.sale.key
  ) {
    localStorage.setItem('opened-sale-' + x.id, x.sale.key)
    browse(list)
  }
}
function startDesktop() {
  $('accounts').onclick = () =>
    go(() => {
      homePage()
      browse(
        Object.keys(markets)
          .filter((k) => markets[k])
          .map((k) => [k, 'https://' + markets[k].split('/')[0]]),
        0,
        false,
      )
    })
  $('done').onclick = () => {
    let x = current
    const running = browserRuns.isActive()
    closeBrowser()
    if (running) return overview()
    if (x && byId(x.id)) desk(byId(x.id))
    else overview()
  }
  $('back').onclick = () => native.control('back')
  $('reload').onclick = () => native.control('reload')
}
function launchLink(url) {
  let m = shopName(url)
  if (m) browse([[m, url]])
}
document.addEventListener(
  'click',
  (e) => {
    let a = e.target.closest('a')
    if (a?.href.startsWith('https://')) {
      e.preventDefault()
      launchLink(a.href)
    }
  },
  true,
)
window.open = launchLink
window.promptURL = (m, href) => {
  browse([[m, href || 'https://' + markets[m]]])
  return null
}
