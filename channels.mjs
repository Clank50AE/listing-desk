import { safe } from './worker.mjs'
const json = { 'Content-Type': 'application/json' },
  form = { 'Content-Type': 'application/x-www-form-urlencoded' },
  basic = (a, b) => 'Basic ' + Buffer.from(a + ':' + b).toString('base64')
async function call(url, method = 'GET', headers = {}, body, signal) {
  let r, data
  try {
    r = await fetch(url, {
      method,
      headers,
      body,
      redirect: 'error',
      signal: AbortSignal.any([AbortSignal.timeout(25000), ...(signal ? [signal] : [])]),
    })
    data = await r.text()
  } catch {
    throw Object.assign(
      safe(signal?.aborted ? 'Stopped. Check the last request.' : 'Network unavailable or timed out.'),
      { temporary: !signal?.aborted },
    )
  }
  if (!r.ok) {
    let retry = r.headers.get('retry-after'),
      retryAfter = retry ? Number(retry) * 1000 || Date.parse(retry) - Date.now() : 0
    throw Object.assign(
      safe(
        [401, 403].includes(r.status)
          ? 'Reconnect your account. Permission or token expired.'
          : r.status === 429
            ? 'Marketplace rate limit reached.'
            : 'Marketplace returned HTTP ' +
              r.status +
              '. Check listing fields and account permissions.',
      ),
      { status: r.status, temporary: r.status >= 500 || [408, 429].includes(r.status), retryAfter },
    )
  }
  if (!data) return
  try {
    return JSON.parse(data)
  } catch {
    throw safe('Unexpected marketplace response.')
  }
}

export function channel(name, c, rotate = () => {}) {
  const cache = {}
  let signal
  let ebay = name === 'eBay',
    etsy = name === 'Etsy',
    base = ebay
      ? 'https://api.ebay.com/sell/'
      : etsy
        ? 'https://api.etsy.com/v3/application/'
        : c.url.replace(/\/$/, '') + '/wp-json/wc/v3/'
  async function auth() {
    if (!etsy && !ebay) return { Authorization: basic(c.key, c.secret) }
    if (!cache[name] || Date.now() > cache[name].until) {
      const refresh = c.refreshToken
      let r = await call(
        ebay
          ? 'https://api.ebay.com/identity/v1/oauth2/token'
          : 'https://api.etsy.com/v3/public/oauth/token',
        'POST',
        { ...form, ...(ebay ? { Authorization: basic(c.clientId, c.secret) } : {}) },
        new URLSearchParams({
          grant_type: 'refresh_token',
          refresh_token: refresh,
          ...(etsy ? { client_id: c.key } : {}),
        }),
        signal,
      )
      if (!r.access_token) throw safe('Reconnect ' + name)
      if (etsy && r.refresh_token) {
        rotate(r.refresh_token)
        c.refreshToken = r.refresh_token
      }
      cache[name] = { token: r.access_token, until: Date.now() + (r.expires_in - 120) * 1000 }
    }
    return {
      Authorization: 'Bearer ' + cache[name].token,
      ...(etsy ? { 'x-api-key': c.key + ':' + c.secret } : { 'Content-Language': 'en-US' }),
    }
  }
  async function api(path, method = 'GET', data) {
    let multi = data instanceof FormData
    try {
      return await call(
        base + path,
        method,
        { ...(await auth()), ...(multi ? {} : etsy ? form : json) },
        multi ? data : data ? (etsy ? new URLSearchParams(data) : JSON.stringify(data)) : undefined,
        signal,
      )
    } catch (e) {
      if (e.status === 401) delete cache[name]
      throw e
    }
  }
  const shop = 'shops/' + c.shop + '/',
    inv = 'inventory/v1/'
  return {
    async publish(x, p, link, flush, s) {
      signal = s
      const sku = 'LD-' + x.id,
        description = [x.desc, x.brand, x.size, x.condition].filter(Boolean).join('\n'),
        price = x.price.toFixed(2)
      if (ebay) {
        await api(inv + 'inventory_item/' + sku, 'PUT', {
          availability: { shipToLocationAvailability: { quantity: 1 } },
          condition: p.condition,
          product: { title: x.title, description, imageUrls: p.urls, aspects: p.aspects },
        })
        const { paymentPolicyId, returnPolicyId, fulfillmentPolicyId } = c
        link.offer = (
          await api(inv + 'offer', 'POST', {
            sku,
            marketplaceId: 'EBAY_US',
            format: 'FIXED_PRICE',
            availableQuantity: 1,
            categoryId: p.category,
            listingDescription: description,
            listingDuration: 'GTC',
            merchantLocationKey: c.location,
            listingPolicies: { paymentPolicyId, returnPolicyId, fulfillmentPolicyId },
            pricingSummary: { price: { value: price, currency: 'USD' } },
          })
        ).offerId
        if (!link.offer) throw Error('Missing offer ID')
        flush()
        return (await api(inv + 'offer/' + link.offer + '/publish', 'POST')).listingId
      }
      if (etsy) {
        let id = (
          await api(shop + 'listings', 'POST', {
            quantity: 1,
            title: x.title,
            description,
            price,
            who_made: p.maker,
            when_made: p.era,
            taxonomy_id: p.taxonomy,
            shipping_profile_id: c.shipping_profile_id,
            readiness_state_id: c.readiness_state_id,
          })
        ).listing_id
        if (!id) throw Error('Missing draft ID')
        link.id = id
        flush()
        for (const [i, img] of x.photos.entries()) {
          let f = new FormData()
          f.append(
            'image',
            new Blob([Buffer.from(img.split(',')[1], 'base64')], { type: 'image/jpeg' }),
            'item.jpg',
          )
          f.append('rank', String(i + 1))
          await api(shop + 'listings/' + id + '/images', 'POST', f)
        }
        await api(shop + 'listings/' + id, 'PATCH', { state: 'active' })
        return id
      }
      return (
        await api('products', 'POST', {
          name: x.title,
          type: 'simple',
          status: 'publish',
          sku,
          regular_price: price,
          description,
          manage_stock: true,
          stock_quantity: x.available,
          backorders: 'no',
          sold_individually: x.available === 1,
          images: p.urls.map((src) => ({ src })),
        })
      ).id
    },
    async remove(l, s) {
      signal = s
      if (ebay) return api(inv + 'offer/' + l.offer + '/withdraw', 'POST')
      if (etsy) return api(shop + 'listings/' + l.id, 'PATCH', { state: 'inactive' })
      return api('products/' + l.id, 'PUT', { status: 'draft', stock_quantity: 0 })
    },
    async products(s) {
      signal = s
      const rows = []
      if (etsy || ebay) throw safe('Use CSV import for this marketplace.')
      for (let page = 1; page <= 20; page++) {
        const batch = await api('products?status=publish&type=simple&per_page=100&page=' + page)
        if (!Array.isArray(batch)) throw safe('Could not read products.')
        for (let product of batch)
          if (
            product.status === 'publish' &&
            product.manage_stock &&
            product.stock_quantity > 0 &&
            product.sku &&
            Number(product.price) > 0
          ) {
            rows.push({
              remote: String(product.id),
              sku: product.sku,
              title: product.name,
              quantity: product.stock_quantity,
              price: Number(product.price),
              description: product.short_description?.replace(/<[^>]*>/g, ' ') || '',
              category: product.categories?.[0]?.name || '',
            })
          }
        if (batch.length < 100) return rows
      }
      throw safe('Import exceeds 2,000 products. Use a smaller CSV.')
    },
    async reduce(l, target, expected, s) {
      signal = s
      if (ebay || etsy || !/^\d+$/.test(String(l.id))) throw safe('Unsupported product.')
      const url = 'products/' + l.id
      const verify = (r) =>
        String(r.id) === String(l.id) && r.status === 'publish' && r.type === 'simple' && !r.on_sale
      let r = await api(url)
      if (!verify(r)) throw safe('Product inactive, discounted or changed. Verify in WooCommerce.')
      if (Number(r.regular_price) === target) return
      if (Number(r.regular_price) !== expected || target >= expected)
        throw safe('Current store price differs from the approved price.')
      await api(url, 'PUT', { regular_price: target.toFixed(2) })
      r = await api(url)
      if (!verify(r) || Number(r.regular_price) !== target) throw safe('Price could not be confirmed.')
    },
    async inspect(l, s) {
      signal = s
      if (!/^[a-z0-9_-]+$/i.test(String(l.id))) throw safe('Invalid listing reference.')
      if (ebay) {
        if (!l.offer || !/^\d+$/.test(String(l.offer))) throw safe('Check the eBay offer ID.')
        let r = await api(inv + 'offer/' + l.offer)
        if (
          String(r.offerId) !== String(l.offer) ||
          (r.listing?.listingId && String(r.listing.listingId) !== String(l.id))
        )
          throw safe('Offer identity changed.')
        return r.status === 'UNPUBLISHED'
          ? 'inactive'
          : r.status === 'PUBLISHED' && String(r.listing?.listingId) === String(l.id)
            ? 'active'
            : 'unknown'
      }
      let r = await api((etsy ? 'listings/' : 'products/') + l.id)
      if (
        String(etsy ? r.listing_id : r.id) !== String(l.id) ||
        (etsy && String(r.shop_id) !== String(c.shop))
      )
        throw safe('Listing identity changed.')
      if (etsy)
        return r.state === 'active'
          ? 'active'
          : ['inactive', 'draft', 'expired'].includes(r.state)
            ? 'inactive'
            : 'unknown'
      return r.status === 'publish'
        ? 'active'
        : r.status === 'draft' && r.stock_quantity === 0
          ? 'inactive'
          : 'unknown'
    },
    async orders(since, s) {
      signal = s
      const events = [],
        iso = new Date(since).toISOString()
      for (let i = 0; i < 100; i++) {
        let r = await api(
          ebay
            ? 'fulfillment/v1/order?limit=100&offset=' +
                i * 100 +
                '&filter=' +
                encodeURIComponent('lastmodifieddate:[' + iso + '..]')
            : etsy
              ? shop +
                'receipts?limit=100&offset=' +
                i * 100 +
                '&min_last_modified=' +
                Math.floor(since / 1000)
              : 'orders?per_page=100&page=' + (i + 1) + '&modified_after=' + encodeURIComponent(iso),
        )
        if (ebay && r === undefined) return events
        let rows = ebay ? (r.orders ?? (r.total === 0 ? [] : null)) : etsy ? r.results : r
        if (!Array.isArray(rows)) throw safe('Order history unavailable.')
        for (let o of rows) {
          const paid = ebay
            ? o.orderPaymentStatus === 'PAID'
            : etsy
              ? o.is_paid === true
              : Boolean(o.date_paid || o.date_paid_gmt) && ['completed', 'processing'].includes(o.status)
          const reversed = ebay
            ? (o.cancelStatus?.cancelState && o.cancelStatus.cancelState !== 'NONE_REQUESTED') ||
              /REFUND/.test(o.orderPaymentStatus)
            : etsy
              ? o.is_canceled || o.refunds?.length
              : ['refunded', 'cancelled'].includes(o.status) || o.refunds?.length
          if (!paid && !reversed) continue
          for (let t of ebay ? o.lineItems : etsy ? o.transactions : o.line_items) {
            let remote = ebay ? t.legacyItemId : etsy ? t.listing_id : t.product_id
            let order = ebay ? o.orderId : etsy ? o.receipt_id : o.id,
              line = ebay ? t.lineItemId : etsy ? t.transaction_id : t.id
            if (!remote || !order || !line)
              throw safe('Missing order or listing ID. Check sales manually.')
            let amount = ebay
              ? Number(t.lineItemCost?.value)
              : etsy
                ? (t.price?.amount / t.price?.divisor) * t.quantity
                : Number(t.total)
            let currency = ebay ? t.lineItemCost?.currency : etsy ? t.price?.currency_code : o.currency
            let date = ebay
              ? o.creationDate
              : etsy
                ? new Date(o.create_timestamp * 1000).toISOString()
                : o.date_paid
            events.push({
              remote,
              key: [order, line, reversed ? 'reversal' : 'paid'].join('/'),
              units: t.quantity,
              confirmed: !!paid,
              reversed: !!reversed,
              amount: currency === 'USD' ? amount : undefined,
              date: date?.slice(0, 10),
            })
          }
        }
        if (rows.length < 100) return events
      }
      throw safe('Order history too large. Check sales manually.')
    },
  }
}
