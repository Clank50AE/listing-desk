// Same identity checks in the inventory worker and local browser sidebar.
const listingTools = (() => {
  const sites = {
    Poshmark: [
      'poshmark.com',
      /^\/listing\/(?:[^/]+-)?([0-9a-f]{24})\/?$/i,
      /^\/create-listing\/?$/,
    ],
    Mercari: ['mercari.com', /^\/(?:us\/)?item\/(m\d+)\/?$/i, /^\/(?:us\/)?sell\/?$/],
    'Facebook Marketplace': [
      'facebook.com',
      /^\/marketplace\/item\/(\d+)\/?$/,
      /^\/marketplace\/create\/item\/?$/,
    ],
  }
  function parse(m, raw) {
    if (!Object.hasOwn(sites, m)) return
    try {
      const [host, pattern, create] = sites[m],
        u = new URL(raw)
      if (
        u.protocol !== 'https:' ||
        u.username ||
        u.password ||
        u.port ||
        ![host, 'www.' + host, ...(host === 'facebook.com' ? ['m.facebook.com'] : [])].includes(
          u.hostname,
        )
      )
        return
      if (create.test(u.pathname)) return { create: true }
      const id = u.pathname.match(pattern)?.[1]
      if (id) return { id: id.toLowerCase(), url: u.origin + u.pathname }
    } catch {}
  }
  function same(m, a, b) {
    const id = parse(m, a)?.id
    return !!id && id === parse(m, b)?.id
  }
  function fields(x, m) {
    const description = [
      x.desc,
      ...['brand', 'size', 'condition', 'color', 'style', 'shipping']
        .filter((k) => x[k])
        .map((k) => k[0].toUpperCase() + k.slice(1) + ': ' + x[k]),
    ]
      .filter(Boolean)
      .join('\n')
    return {
      title: x.title,
      price: String(x.prices?.[m] || x.price),
      description,
      brand: x.brand,
      size: x.size,
      category: x.category,
      condition: x.condition,
      SKU: x.sku,
    }
  }
  function pending(x, job) {
    if (x.available !== 0 || !x.sale || job?.conflict) return []
    return [...new Set(x.live)].filter(
      (m) => Object.hasOwn(sites, m) && m !== x.sale.market && !job?.links[m],
    )
  }
  function sequence(x, m) {
    const values = fields(x, m)
    const order =
      m === 'Facebook Marketplace'
        ? ['title', 'price', 'description']
        : ['title', 'description', 'price']
    return order.filter((key) => values[key])
  }
  return { parse, same, fields, pending, sequence }
})()
if (typeof module !== 'undefined') module.exports = listingTools
