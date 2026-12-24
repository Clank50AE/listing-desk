let current = null,
  queue = [],
  index = 0
const browser = $('browser'),
  tools = $('sidebar')
function closeBrowser() {
  current = null
  browser.hidden = true
  tools.hidden = true
  document.body.classList.remove('browse')
  native.control('close')
}
native.location((s) => ($('address').textContent = s || 'Opening…'))
function shopName(url) {
  try {
    let host = new URL(url).hostname
    return Object.keys(markets).find(
      (m) =>
        markets[m] &&
        host.split('.').slice(-2).join('.') === markets[m].split('/')[0].split('.').slice(-2).join('.'),
    )
  } catch {}
}
function browse(list, i = 0, fresh = true) {
  if (!list.length) return toast('No saved listing pages available.')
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
  let x = current
  function button(text, fn) {
    let b = document.createElement('button')
    b.textContent = text
    b.onclick = () => attempt(fn)
    tools.append(b)
  }
  if (x) {
    let line = document.createElement('section')
    line.textContent = soldOn(x)
      ? 'Sold on ' + soldOn(x) + '. Remove the listing on the site first.'
      : 'Copy the fields, add photos, and publish on the site. Then open the public listing and link it here.'
    tools.append(line)
    if (!soldOn(x)) {
      for (let [key, value] of Object.entries({
        title: x.title,
        price: String(x.prices?.[market] || x.price),
        description: details(x),
        brand: x.brand,
        size: x.size,
      }))
        if (value)
          button('Copy ' + key, async () => {
            await navigator.clipboard.writeText(value)
            toast('Copied ' + key)
          })
      if (x.photos.length) button('Show photos', () => native.photos(x.id, x.photos))
      button('Link published page', async () => {
        const s = await native.control('url')
        if (items.some((y) => y.id !== x.id && y.urls?.[market] === s))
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
      if (x.live.includes(market)) button('Record sale here', () => sale(x, market))
    } else if (x.live.includes(market))
      button('Confirm removed', () => {
        if (confirm('Already removed the item on ' + market + '?'))
          return saveAndNext({ ...x, live: x.live.filter((m) => m !== market) }, market)
      })
  }
  button('Reload target page', () => browse(list, i, true))
  native.browse(url, fresh)
}
function validItem(k, s) {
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
  await save(x, () => {
    desk(x)
    if (rest.length) browse(rest)
  })
}
function listFor(x) {
  return x.sites
    .filter(
      (k) =>
        markets[k] &&
        !sync.jobs[x.id]?.links[k] &&
        (soldOn(x)
          ? x.live.includes(k)
          : !x.live.includes(k) && (!sync.enabled.includes(k) || sync.demo)),
    )
    .map((m) => [m, soldOn(x) && shopName(x.urls?.[m]) === m ? x.urls[m] : 'https://' + markets[m]])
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
    button((soldOn(x) ? 'Remove on sites' : 'Open publishing queue') + ' (' + list.length + ')', () =>
      browse(list),
    )
  if (linked.length && !soldOn(x))
    button('View linked pages', () => browse(linked.map((k) => [k, x.urls[k]])))
  if (section.querySelector('button')) $('app').querySelector('nav').after(section)
  if (
    soldOn(x) &&
    list.length &&
    localStorage.autoRemoval === 'yes' &&
    !localStorage.getItem('removal-' + x.id)
  ) {
    localStorage.setItem('removal-' + x.id, 'yes')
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
    closeBrowser()
    if (x) desk(x)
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
