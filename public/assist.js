const assisted = ['Poshmark', 'Mercari', 'Facebook Marketplace']
const soldOn = (x) => sync.jobs[x.id]?.sold || x.sale?.market
const destinations = [
  'https://poshmark.com/create-listing',
  'https://www.mercari.com/sell/',
  'https://www.facebook.com/marketplace/create/item',
]
const keyFor = (x) => 'LD-' + x.id
function safeLink(m, s) {
  try {
    let u = new URL(s),
      domain = ['poshmark.com', 'mercari.com', 'facebook.com'][assisted.indexOf(m)]
    if (
      u.protocol === 'https:' &&
      !u.port &&
      !u.username &&
      !u.password &&
      (u.hostname === domain || u.hostname.endsWith('.' + domain)) &&
      u.pathname.length > 1
    )
      return u.origin + u.pathname
  } catch {}
}
function out(url, label) {
  return '<a target="_blank" rel="noopener noreferrer" href="' + esc(url) + '">' + esc(label) + ' ↗</a>'
}
function assist(x) {
  let sites = x.sites.filter(
    (m) =>
      assisted.includes(m) &&
      !sync.jobs[x.id]?.links[m] &&
      (sync.demo || !sync.enabled.includes(m) || x.live.includes(m)),
  )
  if (!sites.length) return
  let s = document.createElement('section')
  $('app').querySelector('nav').after(s)
  s.innerHTML =
    '<h2>' +
    (soldOn(x) ? 'Finish removals' : 'Assisted listings') +
    '</h2><p>Use Bulk tools to prepare files. Publish and remove on each site yourself. Save the published URL to jump back to it after a sale.</p>' +
    sites
      .map((m) => {
        let live = x.live.includes(m),
          href = safeLink(m, x.urls?.[m])
        function link() {
          let v = window.promptURL(m, href)
          if (!v) return
          if (v === null) return
          let url = safeLink(m, v.trim())
          if (!url) return toast('Use an HTTPS listing URL from ' + m)
          save({ ...x, urls: { ...x.urls, [m]: url }, live: [...new Set([...x.live, m])] }, desk)
        }
        return (
          '<div class="row market"><b class=grow>' +
          m +
          '</b>' +
          (live
            ? (href
                ? out(href, soldOn(x) ? 'Open to remove' : 'View listing')
                : out(
                    destinations[assisted.indexOf(m)].split('/').slice(0, 3).join('/'),
                    'Go to site',
                  )) +
              btn(href ? 'Edit URL' : 'Save URL', link) +
              (soldOn(x) ? '' : btn('Sold here', () => sale(x, m))) +
              btn('Confirm removed', () => {
                if (confirm('Already removed on ' + m + '? This only updates inventory.'))
                  save({ ...x, live: x.live.filter((k) => k !== m) }, desk)
              })
            : soldOn(x)
              ? soldOn(x) === m
                ? 'Sold'
                : 'Inactive'
              : out(destinations[assisted.indexOf(m)], 'Open') + btn('Link live listing', link)) +
          '</div>'
        )
      })
      .join('')
}
$('batch').onclick = () => go(bulk)
function bulk() {
  actions = []
  items.forEach(reconcile)
  page(
    '<h1>Bulk tools</h1><p>Prepare drafts for selected marketplaces. Review all files before uploading. These tools do not sign in or post.</p><section><h2>Match a sale notice</h2><p>Paste the listing URL, SKU or message text. Verify the paid order in the seller account before recording a sale.</p><select id=source>' +
      assisted.map((m) => '<option>' + m + '</option>').join('') +
      '</select><textarea rows=3 style="width:100%;margin:10px 0" id=notice placeholder="Paste sale details here"></textarea><button id=match>Find item</button><div id=matches></div></section><section><h2>Prepare listings</h2><select id=dest>' +
      assisted.map((m) => '<option>' + m + '</option>').join('') +
      '</select><div id=options></div></section>',
  )
  $('match').onclick = () => {
    let m = $('source').value,
      t = $('notice').value.trim().toLowerCase(),
      box = $('matches')
    box.replaceChildren()
    let hits = items.filter(
      (x) =>
        !soldOn(x) &&
        x.sites.includes(m) &&
        [safeLink(m, x.urls?.[m]), keyFor(x), x.sku, x.title].some(
          (v) => v && v.length >= 3 && t.includes(v.toLowerCase()),
        ),
    )
    if (!hits.length) box.textContent = 'No unsold match. Check the marketplace or search inventory.'
    for (let x of hits) {
      let b = document.createElement('button')
      b.textContent = 'Review sale · ' + x.title + ' · ' + (x.sku || keyFor(x))
      b.onclick = () => sale(x, m)
      box.append(b)
    }
  }
  $('dest').onchange = options
  options()
}
function options() {
  let m = $('dest').value,
    pos = m === assisted[0],
    merc = m === assisted[1],
    rows = items.filter((x) => !soldOn(x) && !x.live.includes(m) && x.sites.includes(m))
  let intro = pos
    ? 'For eligible Poshmark accounts, download the Photos on Your Computer template. Choose the blank XLSX here to fill it and export CSV. A matching ZIP holds the photos.'
    : merc
      ? 'Use Mercari’s desktop import tool with a published eBay, Poshmark or Depop listing. Review and activate each imported draft. The list below is for reference.'
      : 'If your account offers Create multiple listings, download its blank XLSX template and select it here. Follow the template’s category and condition options. Upload photos separately.'
  $('options').innerHTML =
    '<p>' +
    intro +
    '</p>' +
    out(destinations[assisted.indexOf(m)], 'Open ' + m) +
    ' ' +
    (merc ? out('https://www.mercari.com/us/help_center/article/609/', 'Import help') : '') +
    (rows.length ? '' : '<p>No eligible items. Select this site on an unsold item first.</p>')
  if (!rows.length) return
  if (merc) {
    let list = rows.map((x) => {
      let id = sync.jobs[x.id]?.links.eBay?.id
      let src =
        !sync.demo && /^\d+$/.test(id)
          ? 'https://www.ebay.com/itm/' + id
          : x.live.includes('Poshmark') && safeLink('Poshmark', x.urls?.Poshmark)
      return x.title + ' · ' + (src || 'Source URL needed')
    })
    let area = document.createElement('textarea')
    area.rows = 6
    area.style.width = '100%'
    area.readOnly = true
    area.value = list.join('\n')
    $('options').append(area)
    let b = document.createElement('button')
    b.textContent = 'Copy source links'
    b.onclick = async () => {
      let links = list.map((s) => s.split(' · ').pop()).filter((v) => v.startsWith('https://'))
      if (!links.length) return toast('Link a published source first.')
      await navigator.clipboard.writeText(links.join('\n'))
      toast('Copied ' + links.length + ' links')
    }
    $('options').append(b)
    return
  }
  $('options').innerHTML +=
    '<label>Blank marketplace template<input id=template type=file accept=".xlsx"></label>' +
    rows
      .map(
        (x, i) =>
          '<article><label><input type=checkbox checked id=use' +
          i +
          '>' +
          esc(x.title) +
          ' · ' +
          money(x.price) +
          ' · ' +
          x.photos.length +
          ' photos</label><div class=row>' +
          field('cat' + i, 'Category') +
          (pos
            ? field('dept' + i, 'Department') + field('sz' + i, 'Size', x.size)
            : field('cond' + i, 'Condition', x.condition)) +
          '</div></article>',
      )
      .join('') +
    '<button class=primary id=generate>Fill template</button> <span id=filesOut></span><p id=feedback></p>'
  $('generate').onclick = async () => {
    let b = $('generate'),
      area = $('filesOut'),
      msg = $('feedback')
    area.replaceChildren()
    b.disabled = true
    try {
      let f = $('template').files[0]
      if (!f || f.size > 15000000) throw Error('Choose a blank XLSX template up to 15 MB.')
      let selected = rows.flatMap((x, i) =>
        $('use' + i).checked
          ? [
              {
                x,
                category: $('cat' + i).value.trim(),
                department: $('dept' + i)?.value.trim(),
                size: $('sz' + i)?.value.trim(),
                condition: $('cond' + i)?.value.trim(),
              },
            ]
          : [],
      )
      if (
        !selected.length ||
        selected.some((r) => !r.category || !(pos ? r.size && r.department : r.condition))
      )
        throw Error('Select items and complete the fields for each.')
      msg.textContent = 'Preparing files…'
      await buildFiles(f, selected, pos, area)
      msg.textContent =
        'Prepared ' +
        selected.length +
        ' rows. Review required fields and photos. Poshmark SKUs matching existing listings can overwrite them.'
    } catch (e) {
      msg.textContent = e.message
    } finally {
      b.disabled = false
    }
  }
}
async function buildFiles(file, rows, pos, area) {
  const wb = new ExcelJS.Workbook()
  await wb.xlsx.load(await file.arrayBuffer())
  let sheet, start, cols
  for (let ws of wb.worksheets) {
    for (let i = 1; i <= Math.min(40, ws.rowCount); i++) {
      let c = []
      ws.getRow(i).eachCell((cell, j) => {
        c[j] = cell.text
          .toLowerCase()
          .split(/\n|\(/)[0]
          .replace(/[^a-z0-9]/g, '')
          .replace(/required|optional/g, '')
      })
      if (
        c.includes('title') &&
        c.includes('description') &&
        c.includes('category') &&
        (pos
          ? c.includes('sku') &&
            c.includes('listingprice') &&
            c.includes('department') &&
            c.includes('size') &&
            c.includes('quantity')
          : c.includes('price') && c.includes('condition'))
      ) {
        sheet = ws
        start = i
        cols = c
        break
      }
    }
    if (sheet) break
  }
  if (!sheet) throw Error('No matching listing headers. Use the marketplace’s blank English template.')
  let files = {},
    csv = [],
    norm = (v) => {
      let t = String(v ?? '')
      return '"' + (/^[\s]*[=+@-]/.test(t) ? "'" : '') + t.replaceAll('"', '""') + '"'
    }
  if (pos)
    csv.push(
      Array.from({ length: cols.length - 1 }, (_, i) =>
        norm(sheet.getRow(start).getCell(i + 1).text),
      ).join(','),
    )
  for (let [index, r] of rows.entries()) {
    let x = r.x,
      id = keyFor(x),
      line = sheet.getRow(start + 1 + index),
      v = {
        sku: id,
        title: x.title,
        description: details(x),
        price: x.prices?.['Facebook Marketplace'] || x.price,
        listingprice: x.prices?.Poshmark || x.price,
        brand: x.brand,
        quantity: 1,
        department: r.department,
        category: r.category,
        condition: r.condition,
        size: r.size,
        availability: 'Draft',
        itemavailability: 'Draft',
      }
    let pics = x.photos.slice(0, pos ? 16 : 10).map((p, i) => {
      let name =
        (pos ? '' : String(index + 1).padStart(3, '0') + '/') +
        id +
        '-' +
        String(i + 1).padStart(2, '0') +
        '.jpg'
      files[name] = Uint8Array.from(atob(p.split(',')[1]), (c) => c.charCodeAt(0))
      return name
    })
    if (pos) {
      v.primaryimage = v.covershot = v.primaryimagefilename = pics[0]
      pics.slice(1).forEach((n, i) => {
        v['altimage' + (i + 1)] = n
        v['altimage' + (i + 1) + 'filename'] = n
      })
    }
    let values = []
    for (let j = 1; j < cols.length; j++) {
      let k = cols[j],
        val = Object.hasOwn(v, k) ? (v[k] ?? '') : ''
      values.push(norm(val))
      if (!pos && k) {
        if (line.getCell(j).text)
          throw Error('Use a blank template without example listings below the headers.')
        line.getCell(j).value = val
      }
    }
    csv.push(values.join(','))
  }
  function link(name, data) {
    let a = document.createElement('a')
    a.textContent = name
    a.download = name
    a.href = URL.createObjectURL(new Blob([data]))
    area.append(a)
    setTimeout(() => URL.revokeObjectURL(a.href), 1800000)
  }
  let zipped = Object.keys(files).length ? fflate.zipSync(files, { level: 0 }) : null
  if (pos) link('Poshmark.csv', csv.join('\r\n'))
  else link('Facebook.xlsx', await wb.xlsx.writeBuffer())
  if (zipped) link('Photos.zip', zipped)
}
