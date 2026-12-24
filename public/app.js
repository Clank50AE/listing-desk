const $ = (id) => document.getElementById(id),
  markets = {
    WooCommerce: '',
    Poshmark: 'poshmark.com/create-listing',
    eBay: 'www.ebay.com/sl/sell',
    Mercari: 'www.mercari.com/sell/',
    Depop: 'www.depop.com/products/create/',
    'Facebook Marketplace': 'www.facebook.com/marketplace/create/item',
    Etsy: 'www.etsy.com/your/shops/me/tools/listings',
    Vinted: 'www.vinted.com/items/new',
    Grailed: 'www.grailed.com/sell',
    OfferUp: 'offerup.com',
    Craigslist: 'post.craigslist.org',
    Other: '',
  }
const esc = (s) =>
    String(s ?? '')
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('"', '&quot;'),
  money = (n) => n.toLocaleString('en-US', { style: 'currency', currency: 'USD' }),
  btn = (s, f, c = '') =>
    '<button type=button class="' +
    c +
    '" data-i="' +
    (actions.push(f) - 1) +
    '">' +
    esc(s) +
    '</button>'
let db,
  items = [],
  actions = [],
  dirty = false,
  timer
function toast(t) {
  $('toast').textContent = t
  clearTimeout(timer)
  timer = setTimeout(() => ($('toast').textContent = ''), 4000)
}
function page(html) {
  closeBrowser()
  window.scrollTo(0, 0)
  $('app').innerHTML =
    html + '<footer>Stored on this computer · USD · Back up your inventory regularly.</footer>'
  dirty = false
  scrollTo(0, 0)
}
$('app').onclick = (e) => {
  if (e.target.dataset.i) attempt(actions[e.target.dataset.i])
}
function go(f) {
  if (!dirty || confirm('Leave this form? Only saved changes will remain.')) attempt(f)
}
onbeforeunload = (e) => {
  if (dirty && !confirm('Close with unsaved changes?')) {
    e.preventDefault()
    e.returnValue = true
  }
}
function download(data, name) {
  let a = document.createElement('a')
  a.href = URL.createObjectURL(
    new Blob([data], { type: name.endsWith('.csv') ? 'text/csv' : 'application/json' }),
  )
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 5000)
}
const statusOf = (x) =>
    sync.jobs[x.id]?.sold && !x.sale
      ? 'Sold'
      : x.sale
        ? 'Sold'
        : x.live.length
          ? 'Listed'
          : 'Draft',
  photo = (x) => (x.photos.length ? '<img alt="" src="' + x.photos[0] + '">' : '')
function field(id, label, v = '', type = 'text', required = false) {
  return (
    '<label>' +
    label +
    '<input id="' +
    id +
    '" type="' +
    type +
    '" value="' +
    esc(v) +
    '" ' +
    (required ? 'required ' : '') +
    (type === 'number' ? 'min=0 step=.01' : '') +
    '></label>'
  )
}
function edit(x = { sites: [], live: [], photos: [] }) {
  actions = []
  let pics = x.photos.slice()
  page(
    '<h1>' +
      (x.id ? 'Edit listing' : 'New listing') +
      '</h1><form id=form class=grid><section><h2>Item details</h2><div class=row id=pics></div><label>Photos<input type=file multiple accept="image/*" id=files></label>' +
      field('title', 'Title', x.title, 'text', true) +
      '<div class=row>' +
      field('brand', 'Brand', x.brand) +
      field('size', 'Size', x.size) +
      '</div>' +
      field('condition', 'Condition', x.condition) +
      '<label>Description<textarea id=desc rows=5>' +
      esc(x.desc) +
      '</textarea></label><div class=row>' +
      field('price', 'Asking price ($)', x.price, 'number', true) +
      field('originalPrice', 'Original retail price ($) · optional', x.originalPrice, 'number') +
      field('cost', 'Item cost ($)', x.cost ?? 0, 'number', true) +
      '</div>' +
      field('sku', 'SKU · blank generates one', x.sku) +
      field('bin', 'Storage bin', x.bin) +
      field('quantity', 'Units in stock including sold units', x.quantity ?? 1, 'number', true) +
      field('category', 'Category', x.category) +
      field('shipping', 'Shipping instructions', x.shipping) +
      field('color', 'Color', x.color) +
      field('style', 'Style', x.style) +
      field('keywords', 'Keywords', x.keywords) +
      '</section><section><h2>Where to sell</h2>' +
      btn('Select all', () => {
        document.querySelectorAll('[name=site]').forEach((c) => {
          if (!c.disabled) c.checked = true
        })
        draft()
      }) +
      Object.keys(markets)
        .map(
          (m) =>
            '<label class=market><input name=site type=checkbox value="' +
            m +
            '" ' +
            (x.sites.includes(m) ? 'checked ' : '') +
            (x.live.includes(m) || sync.jobs[x.id]?.links[m] || x.sale?.market === m
              ? 'disabled'
              : '') +
            '>' +
            m +
            '</label>',
        )
        .join('') +
      '<button class=primary id=save>Save & continue</button>' +
      (sync.demo ? '' : '<button id=saveQueue>Save & open browser queue</button>') +
      '</section></form>',
  )
  function render() {
    $('pics').innerHTML = pics
      .map(
        (p, i) =>
          '<figure><img src="' +
          p +
          '">' +
          btn('Move first', () => {
            pics.unshift(...pics.splice(i, 1))
            render()
            draft()
          }) +
          btn('Crop', () =>
            cropPhoto(pics, i, () => {
              render()
              draft()
            }),
          ) +
          btn('Remove', () => {
            pics.splice(i, 1)
            render()
            draft()
          }) +
          '</figure>',
      )
      .join('')
  }
  render()
  const form = $('form'),
    key = x.id || Date.now()
  $('quantity').step = '1'
  $('quantity').min = '1'
  function values() {
    let y = {
      ...x,
      sites: [...form.querySelectorAll('[name=site]:checked')].map((e) => e.value),
      photos: pics,
      price: +$('price').value,
      originalPrice: $('originalPrice').value ? +$('originalPrice').value : null,
      cost: +$('cost').value,
      quantity: +$('quantity').value,
    }
    for (let k of [
      'title',
      'brand',
      'size',
      'condition',
      'desc',
      'sku',
      'bin',
      'category',
      'shipping',
      'color',
      'style',
      'keywords',
    ])
      y[k] = $(k).value.trim()
    if ($('override0'))
      y.prices = Object.fromEntries(
        Object.keys(markets)
          .map((m, i) => [m, +$('override' + i).value])
          .filter(([, v]) => v),
      )
    y.size = normalizeSize(y.size)
    y.brand = y.brand.replace(/\s+/g, ' ')
    return y
  }
  let debounce
  function draft() {
    dirty = true
    clearTimeout(debounce)
    debounce = setTimeout(async () => {
      if (form.isConnected && dirty) {
        try {
          await request('draft', { x: values() })
        } catch {
          toast('Draft could not be saved.')
          return
        }
        if (form.isConnected) $('draftNote').textContent = 'Draft saved on this computer'
      }
    }, 350)
  }
  form.oninput = draft
  editorTools(values, draft)
  $('files').onchange = async (e) => {
    let form = $('form')
    if ($('saveQueue')) $('saveQueue').disabled = true
    $('save').disabled = true
    try {
      for (let file of e.target.files) {
        let im = await createImageBitmap(file)
        if (form !== $('form')) return
        let c = document.createElement('canvas'),
          r = Math.min(1, 1800 / Math.max(im.width, im.height))
        c.width = im.width * r
        c.height = im.height * r
        c.getContext('2d').drawImage(im, 0, 0, c.width, c.height)
        pics.push(c.toDataURL('image/jpeg', 0.9))
        im.close()
        render()
        draft()
      }
    } catch {
      toast('Could not read a photo. Try JPEG or PNG.')
    } finally {
      if (form === $('form')) {
        if ($('saveQueue')) $('saveQueue').disabled = false
        $('save').disabled = false
        e.target.value = ''
      }
    }
  }
  form.onsubmit = (e) => {
    e.preventDefault()
    attempt(async () => {
      const y = { ...values(), id: key }
      if (x.unknownCost) y.unknownCost = false
      if (!y.sites.length || !y.title) throw Error('Add a title and select a marketplace.')
      if (
        items.some(
          (i) => i.id !== key && i.available && i.title.toLowerCase() === y.title.toLowerCase(),
        ) &&
        !confirm('Another available item has this title. Save as a separate item?')
      )
        return
      clearTimeout(debounce)
      if ($('saveQueue')) $('saveQueue').disabled = true
      $('save').disabled = true
      try {
        await change('save', { rows: [y] })
        await request('draft', { x: null })
        const saved = byId(key)
        desk(saved)
        if (e.submitter?.id === 'saveQueue' && !soldOn(saved)) browserRuns.start([saved])
      } finally {
        if (form.isConnected && $('saveQueue')) $('saveQueue').disabled = false
        if (form.isConnected) $('save').disabled = false
      }
    })
  }
}
function details(x) {
  return listingTools.fields(x).description
}
function desk(x) {
  actions = []
  reconcile(x)
  let d = details(x)
  const copy = (label, value) =>
    btn('Copy ' + label, async () => {
      try {
        await navigator.clipboard.writeText(value)
        toast('Copied ' + label)
      } catch {
        toast('Select and copy the text manually.')
      }
    })
  page(
    '<h1 style="overflow-wrap:anywhere">' +
      esc(x.title) +
      '</h1><nav>' +
      btn('Edit', () => edit(x)) +
      (x.available ? btn('Record sale', () => sale(x), 'primary') : '') +
      btn('Delete', () => {
        if (sync.jobs[x.id]) return toast('Keep this record for order monitoring.')
        if (confirm('Delete this local record? Online listings will stay up.')) {
          return change('delete', { id: x.id }).then(homePage)
        }
      }) +
      '</nav>' +
      (x.sale
        ? '<aside>Sold on ' +
          esc(x.sale.market) +
          ' for ' +
          money(x.sale.amount) +
          ' · ' +
          (x.sale.estimated ? 'Estimated profit ' : 'Profit ') +
          money(net(x.sale)) +
          (x.live.length
            ? ' · Remove remaining listings on each site to prevent another sale.'
            : '') +
          '</aside>'
        : '') +
      '<div class=grid><section><h2>' +
      money(x.price) +
      ' asking price</h2><div class=row>' +
      x.photos
        .map(
          (p, i) =>
            '<figure><img src="' +
            p +
            '"><a download="photo-' +
            (i + 1) +
            '.jpg" href="' +
            p +
            '">Save photo</a></figure>',
        )
        .join('') +
      '</div><pre>' +
      esc(d) +
      '</pre><div class=row>' +
      copy('title', x.title) +
      copy('price', String(x.price)) +
      copy('description', d) +
      copy('all', [x.title, money(x.price), d].join('\n')) +
      '</div></section><section><h2>Marketplaces</h2><p>Open each site and paste the details. Add photos, review and publish there. Check off live listings here manually.</p>' +
      x.sites
        .filter(
          (m) =>
            !assisted.includes(m) &&
            !sync.jobs[x.id]?.links[m] &&
            (!sync.enabled.includes(m) || x.live.includes(m)),
        )
        .map(
          (m) =>
            '<div class="row market"><b class=grow>' +
            m +
            '</b>' +
            (!x.sale && !sync.jobs[x.id]?.sold && markets[m]
              ? btn(
                  'Open ↗',
                  async () => {
                    window.open('https://' + markets[m], '_blank', 'noopener')
                  },
                  'primary',
                )
              : '') +
            (x.live.includes(m)
              ? btn('✓ Live', () => {
                  if (confirm('Mark as removed locally? This does not remove the online listing.'))
                    return save({ ...x, live: x.live.filter((v) => v !== m) }, desk)
                })
              : x.sale || sync.jobs[x.id]?.sold
                ? 'Inactive'
                : btn('Mark live', () =>
                    save(
                      { ...x, live: [...x.live, m], ever: [...new Set([...(x.ever || []), m])] },
                      desk,
                    ),
                  )) +
            '</div>',
        )
        .join('') +
      '</section></div>',
  )
  if (!$('app').querySelector('.grid section:nth-child(2) .market')) {
    $('app').querySelector('.grid section:nth-child(2)').remove()
    $('app').querySelector('.grid').style.display = 'block'
  }
  panel(x)
  assist(x)
  desktopItem(x)
  itemExtras(x)
}
