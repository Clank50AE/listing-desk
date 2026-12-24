const { parse, fields } = require('./public/listings.js')

// Only these public listing fields go to the currently displayed form.
function payload(x, market) {
  return {
    ...fields(x, market),
    color: x.color,
    style: x.style,
    keywords: x.keywords,
    shipping: x.shipping,
    originalPrice: x.originalPrice == null ? '' : String(x.originalPrice),
    quantity: x.available === 1 ? '1' : '',
  }
}

// Runs in an isolated Chromium world. Never follows links, clicks buttons, submits,
// or returns site content. Form changes can trigger the site's own draft saving.
async function fillForm(expected, values, photos) {
  const blocked = {
    error: 'Open the blank listing form after signing in and completing any verification.',
  }
  const visible = (e) =>
    e.getClientRects().length &&
    getComputedStyle(e).visibility === 'visible' &&
    !e.closest('[hidden],[inert],[aria-hidden="true"]')
  const safe = () =>
    location.href === expected &&
    window === top &&
    !Array.from(
      document.querySelectorAll(
        'input[type=password],input[autocomplete=one-time-code],iframe[src*="captcha" i],iframe[title*="challenge" i]',
      ),
    ).some(visible)
  if (!safe()) return blocked
  const aliases = {
    title: [
      'title',
      'listing title',
      'item title',
      'product title',
      'item name',
      'what are you selling',
      'describe your item in 50 characters or less',
    ],
    description: [
      'description',
      'listing description',
      'item description',
      'product description',
      'describe your item',
      'tell us about your item',
    ],
    price: [
      'price',
      'listing price',
      'selling price',
      'asking price',
      'item price',
      'sale price',
      'set your price',
    ],
    originalPrice: ['original price', 'original retail price', 'retail price', 'msrp'],
    brand: ['brand', 'brand name'],
    category: ['category', 'item category'],
    size: ['size', 'item size'],
    condition: ['condition', 'item condition'],
    color: ['color', 'colour', 'primary color'],
    SKU: ['sku', 'seller sku', 'custom sku', 'stock keeping unit'],
    keywords: ['tags', 'keywords', 'product tags', 'hashtags'],
    style: ['style', 'style tags'],
    quantity: ['quantity', 'item quantity'],
    shipping: ['shipping instructions', 'shipping notes'],
  }
  const norm = (s) =>
    String(s || '')
      .replace(/([a-z])([A-Z])/g, '$1 $2')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, ' ')
      .replace(/\b(optional|required|usd)\b/g, '')
      .replace(/\s+/g, ' ')
      .trim()
  const clean = (s) =>
    String(s || '')
      .trim()
      .replace(/\s+/g, ' ')
      .toLowerCase()
  function matches(e) {
    const labels = [
      e.getAttribute('aria-label'),
      ...(e.getAttribute('aria-labelledby') || '')
        .split(' ')
        .map((id) => document.getElementById(id)?.textContent),
    ]
    for (const label of e.labels || []) {
      const clone = label.cloneNode(true)
      clone.querySelectorAll('input,select,textarea,button,svg').forEach((n) => n.remove())
      labels.push(clone.textContent)
    }
    const parent = e.closest('label')
    if (parent)
      labels.push(...Array.from(parent.querySelectorAll('span')).map((n) => n.textContent))
    labels.push(e.name, e.id, e.placeholder, e.getAttribute('data-placeholder'))
    const names = labels.filter(Boolean).map(norm)
    if (
      names.some((s) =>
        /\b(password|payment|credit|debit|email|phone|search|login|address|cost|wholesale|bank|account|billing|message|verification)\b/.test(
          s,
        ),
      )
    )
      return []
    return Object.keys(aliases).filter((k) => aliases[k].some((a) => names.includes(a)))
  }
  function controls() {
    return Array.from(
      document.querySelectorAll('input,textarea,select,[contenteditable=true],[role=combobox]'),
    ).filter(
      (e) =>
        visible(e) &&
        !e.closest('nav,header,[role=search]') &&
        (!(e instanceof HTMLInputElement) || ['text', 'number', 'tel'].includes(e.type)) &&
        !e.matches('[autocomplete^=cc-],[autocomplete=username]'),
    )
  }
  const candidates = controls()
  const titles = candidates.filter((e) => matches(e).includes('title'))
  if (titles.length !== 1 || matches(titles[0]).length !== 1)
    return { error: 'Cannot identify a unique listing title. Use the field shortcuts.' }
  const scope = titles[0].form || titles[0].closest('main,[role=main]') || document.body
  const read = (e) => (e.isContentEditable ? e.innerText : e.value)
  if (clean(read(titles[0])) && clean(read(titles[0])) !== clean(values.title))
    return { error: 'The form already has a different title. Check the draft before filling.' }
  const result = { filled: [], check: [], photos: 0, photoNote: '' }
  const handled = new Map()
  for (const key of [
    'title',
    'category',
    'condition',
    'brand',
    'size',
    'color',
    'style',
    'description',
    'originalPrice',
    'price',
    'quantity',
    'SKU',
    'keywords',
    'shipping',
  ]) {
    if (!safe() || !scope.isConnected) return blocked
    const value = values[key]
    const options = controls().filter((e) => scope.contains(e) && matches(e).includes(key))
    if (!value || options.length !== 1) {
      if (
        options.length ||
        ['title', 'description', 'price'].includes(key) ||
        (value && ['category', 'brand', 'condition', 'size'].includes(key))
      )
        result.check.push(key)
      continue
    }
    const e = options[0]
    if (
      matches(e).length !== 1 ||
      e.disabled ||
      e.readOnly ||
      e.matches(':disabled,[aria-disabled=true]') ||
      (e.getAttribute('role') === 'combobox' && e.tagName !== 'SELECT') ||
      (!e.isContentEditable && !['INPUT', 'TEXTAREA', 'SELECT'].includes(e.tagName))
    ) {
      result.check.push(key)
      continue
    }
    if (e.tagName === 'SELECT') {
      const choices = Array.from(e.options).filter(
        (o) =>
          !o.disabled && !o.closest('optgroup[disabled]') && clean(o.textContent) === clean(value),
      )
      if (e.multiple || choices.length !== 1 || (e.value && e.selectedIndex !== choices[0].index)) {
        result.check.push(key)
        continue
      }
      if (e.selectedIndex === choices[0].index) continue
      e.selectedIndex = choices[0].index
    } else {
      if (clean(read(e)) === clean(value)) continue
      if (
        clean(read(e)) ||
        (e.maxLength >= 0 && value.length > e.maxLength) ||
        (e.tagName === 'INPUT' && value.includes('\n')) ||
        e.list ||
        (e.isContentEditable && e.querySelector('img,video,[contenteditable=false]'))
      ) {
        result.check.push(key)
        continue
      }
      if (e.isContentEditable) e.textContent = value
      else Object.getOwnPropertyDescriptor(Object.getPrototypeOf(e), 'value').set.call(e, value)
    }
    const written = read(e)
    if (
      !written ||
      (e.tagName !== 'SELECT' && clean(written) !== clean(value)) ||
      e.validity?.valid === false
    ) {
      if (e.tagName !== 'SELECT' && !e.isContentEditable) e.value = ''
      result.check.push(key)
      continue
    }
    e.dispatchEvent(new Event('input', { bubbles: true, composed: true }))
    e.dispatchEvent(new Event('change', { bubbles: true }))
    handled.set(key, [e, written])
    await new Promise((resolve) => setTimeout(resolve, 40))
  }
  if (!safe() || !scope.isConnected) return blocked
  for (const [key, [e, value]] of handled) {
    if (!e.isConnected || !value || read(e) !== value || e.validity?.valid === false)
      result.check.push(key)
    else result.filled.push(key)
  }
  if (photos.length) {
    const inputs = Array.from(scope.querySelectorAll('input[type=file]')).filter(
      (e) =>
        !e.disabled &&
        !e.matches(':disabled') &&
        !e.closest('[inert]') &&
        !e.hasAttribute('webkitdirectory') &&
        (/image\/|\.(jpe?g|png|webp)/i.test(e.accept) ||
          (!e.accept && /photo|image/i.test(e.name + ' ' + e.id))),
    )
    const file = inputs[0]
    if (
      inputs.length !== 1 ||
      file.files.length ||
      (!file.multiple && photos.length > 1) ||
      !titles[0].isConnected ||
      clean(read(titles[0])) !== clean(values.title) ||
      result.check.includes('title')
    ) {
      result.photoNote = 'Check existing photos or use the photo folder.'
    } else {
      const dt = new DataTransfer()
      for (const [i, p] of photos.entries()) {
        const [prefix, data] = p.split(',')
        const type = prefix.slice(5, -7),
          ext = type === 'image/jpeg' ? 'jpg' : type.split('/')[1]
        if (
          file.accept &&
          !file.accept
            .toLowerCase()
            .split(',')
            .map((s) => s.trim())
            .some(
              (s) =>
                s === 'image/*' ||
                s === type ||
                s === '.' + ext ||
                (ext === 'jpg' && s === '.jpeg'),
            )
        ) {
          result.photoNote = 'Check accepted image formats.'
          return result
        }
        const bytes = Uint8Array.from(atob(data), (ch) => ch.charCodeAt(0))
        dt.items.add(new File([bytes], String(i + 1).padStart(2, '0') + '.' + ext, { type }))
      }
      if (!safe() || !file.isConnected || file.files.length) return blocked
      file.files = dt.files
      result.photos = file.files.length
      file.dispatchEvent(new Event('input', { bubbles: true, composed: true }))
      file.dispatchEvent(new Event('change', { bubbles: true }))
    }
  }
  return result
}

const attempted = new WeakMap()
async function autofill(wc, ctx, lookup, includePhotos) {
  const url = wc?.getURL()
  if (!ctx || ctx.busy || !wc || wc.isLoadingMainFrame() || !parse(ctx.market, url)?.create)
    return { error: 'Wait for the listing page to finish opening.' }
  const x = lookup(ctx.id, ctx.rev, ctx.market)
  if (!x || x.urls?.[ctx.market])
    return {
      error: 'Check stock and existing links. Resume automation if paused, then reopen the item.',
    }
  const token = ctx.market + '-' + x.id
  let seen = attempted.get(wc)
  if (!seen) attempted.set(wc, (seen = new Set()))
  const repeated = seen.has(token)
  const photos = includePhotos && !repeated ? x.photos : []
  const tooLarge = photos.reduce((n, s) => n + s.length, 0) > 48 * 1024 * 1024
  const sendPhotos = tooLarge ? [] : photos
  ctx.busy = true
  if (sendPhotos.length) seen.add(token)
  try {
    const args = [url, payload(x, ctx.market), sendPhotos].map((a) => JSON.stringify(a)).join(',')
    const result = await wc.executeJavaScriptInIsolatedWorld(1007, [
      { code: '(' + fillForm.toString() + ')(' + args + ')' },
    ])
    if (!result || wc.getURL() !== url) throw Error()
    if (!result.photos && sendPhotos.length) seen.delete(token)
    if (repeated)
      result.photoNote =
        'Photos already attempted this session. Check previews and add missing files manually.'
    if (tooLarge) result.photoNote = 'Large photo set. Use the photo folder.'
    return result
  } catch {
    return {
      error:
        'The page changed or interrupted filling. Check the form and photo previews before trying again.',
    }
  } finally {
    ctx.busy = false
  }
}
module.exports = { autofill, payload }
