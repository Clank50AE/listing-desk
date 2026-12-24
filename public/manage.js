const when = (t) => (t ? new Date(t).toLocaleString() : 'Never')
const todo = (x) =>
  x.available > 0 && x.sites.some((m) => !x.live.includes(m) && !sync.jobs[x.id]?.links[m])
const net = (s) => s.amount - s.expenses - s.cost * s.units
const sales = () =>
  items.flatMap((x) => x.sales.filter((s) => !s.reversed).map((s) => ({ ...s, x })))
const total = (rows, fn) => rows.reduce((a, b) => a + fn(b), 0)
const cards = (values) =>
  '<div class=cards>' +
  values
    .map(([k, v]) => '<article><small>' + k + '</small><strong>' + v + '</strong></article>')
    .join('') +
  '</div>'
function summary(x) {
  return (
    '<article class="row item">' +
    photo(x) +
    '<div class=grow><small>' +
    esc(x.sku) +
    ' · ' +
    esc(x.bin) +
    ' · ' +
    x.available +
    ' left</small><h2>' +
    esc(x.title) +
    '</h2><small>' +
    esc(x.live.join(', ') || statusOf(x)) +
    '</small></div><b>' +
    money(x.price) +
    '</b>' +
    btn(x.available ? 'Cross-list' : 'Sale details', () => desk(x), 'primary') +
    '</article>'
  )
}
function overview() {
  actions = []
  items.forEach(reconcile)
  const day = localDate(),
    month = sales().filter((s) => s.date.startsWith(day.slice(0, 7))),
    p = sync.prefs
  let alerts = []
  for (let [k, c] of Object.entries(sync.checks))
    if (c.error) alerts.push(btn(k + ' · ' + c.error, connections))
  for (let x of items) {
    let j = sync.jobs[x.id]
    if (x.unknownCost) alerts.push(btn(x.title + ' · Enter purchase cost', () => edit(x)))
    if (
      j?.conflict ||
      (x.sale && x.live.length) ||
      Object.values(j?.links || {}).some(
        (l) => l.error || l.state === 'Check manually' || l.state === 'Stock review',
      )
    )
      alerts.push(btn(x.title + ' · ' + (j?.conflict || 'Review listing status'), () => desk(x)))
  }
  const remaining = items.filter((x) => listingTools.pending(x, sync.jobs[x.id]).length)
  const review = sync.queue.filter((t) => t.status === 'review').length
  if (review) alerts.push(btn(review + ' tasks need review', center))
  for (const [id, j] of Object.entries(sync.jobs))
    if (!byId(id)) alerts.push(btn('Missing inventory · ' + j.title, settingsPage))
  if (sync.warning) alerts.push(btn(sync.warning, connections))
  const state = p.paused
    ? 'Automation stopped'
    : sync.running
      ? 'Working on ' + sync.running
      : p.monitor
        ? 'Checking orders every ' + p.interval + ' minutes'
        : 'Order monitoring is off'
  page(
    '<div id=dashView class=row><div class=grow><small>' +
      new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' }) +
      '</small><h1>Dashboard</h1></div>' +
      btn('Create listing', () => edit(), 'primary') +
      '</div><section class="row monitor"><div class=grow><h2>' +
      state +
      '</h2><span>Last verified task · ' +
      when(sync.success) +
      '</span></div>' +
      btn('Manage automation', center) +
      '</section>' +
      browserRuns.controls() +
      cards([
        ['Sales today', month.filter((s) => s.date === day).length],
        ['Revenue this month', money(total(month, (s) => s.amount))],
        [
          'Profit · ' + (month.some((s) => s.estimated) ? 'includes estimates' : 'this month'),
          money(total(month, net)),
        ],
        ['Active listings', total(items, (x) => x.live.length)],
      ]) +
      (remaining.length
        ? '<section class="row monitor"><div class=grow><h2>Sold · still listed</h2><p>' +
          remaining.reduce((n, x) => n + listingTools.pending(x, sync.jobs[x.id]).length, 0) +
          ' listings need removal. Check each site before confirming.</p></div>' +
          btn('Review removals', removalPage, 'primary') +
          '</section>'
        : '') +
      (alerts.length ? '<aside><h2>Needs attention</h2>' + alerts.join(' ') + '</aside>' : '') +
      '<div class=grid><section><div class=row><h2 class=grow>Ready to cross-list · ' +
      items.filter(todo).length +
      '</h2>' +
      btn('View queue', crossList) +
      '</div>' +
      (items.filter(todo).slice(0, 4).map(summary).join('') ||
        '<p>No items waiting.</p>' + btn('Create first listing', () => edit())) +
      '</section><section><h2>Recently sold</h2>' +
      (sales()
        .sort((a, b) => b.date.localeCompare(a.date))
        .slice(0, 5)
        .map(
          (s) =>
            '<p>' +
            esc(s.market) +
            ' · ' +
            money(s.amount) +
            ' ' +
            (s.estimated ? 'estimated' : '') +
            '</p>' +
            btn(s.x.title, () => desk(s.x)),
        )
        .join('') || '<p>Sales appear here once recorded.</p>') +
      '</section></div>',
  )
}
function homePage(only = false) {
  actions = []
  items.forEach(reconcile)
  page(
    '<h1>' +
      (only ? 'Cross-list' : 'Inventory') +
      '</h1><nav><input id=q class=grow placeholder="Search titles, SKUs or bins"><select id=filter><option>All items</option><option>Draft</option><option>Listed</option><option>Sold</option></select>' +
      btn('Import CSV', () => importCSV()) +
      btn('Export CSV', inventoryCSV) +
      btn('Bulk tools', bulk) +
      '</nav>' +
      browserRuns.controls() +
      '<div class=row><label><input type=checkbox id=pick> Select visible</label>' +
      btn('Edit selected', () => mass(checked())) +
      btn('Cross-list selected', () => massPublish(checked())) +
      (sync.demo ? '' : btn('Queue in browser', () => browserRuns.start(checked()), 'primary')) +
      '</div><div id=list></div>',
  )
  const base = actions.length
  const checked = () => Array.from(document.querySelectorAll('.pick:checked'), (e) => byId(e.value))
  function show() {
    actions.length = base
    let a = items.filter(
      (x) =>
        (!only || todo(x)) &&
        ['All items', statusOf(x)].includes($('filter').value) &&
        [x.sku, x.bin, x.title].join(' ').toLowerCase().includes($('q').value.toLowerCase()),
    )
    $('pick').checked = false
    $('list').innerHTML =
      a
        .map(
          (x) =>
            '<div class=row><input class=pick aria-label="Select ' +
            esc(x.title) +
            '" type=checkbox value="' +
            x.id +
            '"><div class=grow>' +
            summary(x) +
            '</div></div>',
        )
        .join('') ||
      '<section><h2>No matching items</h2>' +
        btn('Create first listing', () => edit()) +
        '</section>'
  }
  $('pick').onchange = () =>
    document.querySelectorAll('.pick').forEach((c) => (c.checked = $('pick').checked))
  $('q').oninput = $('filter').onchange = show
  show()
}
function removalPage() {
  actions = []
  const rows = items.filter((x) => listingTools.pending(x, sync.jobs[x.id]).length)
  page(
    '<h1>Sold · still listed</h1><p>Open each listing and remove it on the marketplace. Confirm only after checking the result. Missing or ambiguous links need manual review.</p>' +
      (rows.length && !sync.demo
        ? btn('Queue all removals', () => browserRuns.start(rows, true), 'primary')
        : '') +
      (rows
        .map(
          (x) =>
            '<article class=row>' +
            photo(x) +
            '<div class=grow><h2>' +
            esc(x.title) +
            '</h2><small>' +
            esc(x.sku) +
            ' · Sold on ' +
            esc(x.sale.market) +
            '</small><p>' +
            esc(listingTools.pending(x, sync.jobs[x.id]).join(' · ')) +
            '</p></div>' +
            btn('Details', () => desk(x)) +
            (removals(x).length
              ? btn('Open linked listings', () => openRemovals(x), 'primary')
              : '') +
            '</article>',
        )
        .join('') || '<p>No pending removals.</p>'),
  )
}
function crossList() {
  homePage(true)
}
function mass(rows) {
  if (!rows.length) return toast('Select items first.')
  actions = []
  page(
    '<h1>Edit ' +
      rows.length +
      ' local records</h1><section><p>Blank fields stay unchanged. Online listings are unaffected.</p>' +
      field('bin', 'Storage bin') +
      field('price', 'Price', undefined, 'number') +
      field('category', 'Category') +
      btn(
        'Save changes',
        async () => {
          if (!confirm('Update these records?')) return
          let values = Object.fromEntries(
            ['bin', 'price', 'category']
              .filter((k) => $(k).value)
              .map((k) => [k, k === 'price' ? +$(k).value : $(k).value]),
          )
          await change('save', { rows: rows.map((x) => ({ ...x, ...values })) })
          homePage()
        },
        'primary',
      ) +
      '</section>',
  )
}
function massPublish(rows) {
  if (!rows.length) return toast('Select items first.')
  actions = []
  let choices = sync.enabled.filter((k) =>
    rows.every(
      (x) =>
        x.sites.includes(k) && !x.live.includes(k) && !sync.jobs[x.id]?.links[k] && x.available,
    ),
  )
  page(
    '<h1>Cross-list ' +
      rows.length +
      ' items</h1><p>Only stores selected for every available item are shown. Use Bulk tools for assisted channels.</p>' +
      btn('Bulk tools', bulk) +
      '<section>' +
      choices
        .map((k) => '<label><input type=checkbox name=dest value="' + k + '">' + k + '</label>')
        .join('') +
      (choices.length
        ? field('due', 'Schedule locally', '', 'datetime-local') +
          btn('Review batch', async () => {
            let targets = Array.from(
              document.querySelectorAll('[name=dest]:checked'),
              (e) => e.value,
            )
            if (!targets.length) throw Error('Select a store.')
            if (!sync.demo && rows.some((x) => !x.mapping))
              throw Error('Save the publishing fields on each item first.')
            if (
              !confirm(
                'Queue ' +
                  rows.length +
                  ' listings for ' +
                  targets.join(', ') +
                  ' at saved prices? ' +
                  (sync.demo ? 'Practice only.' : 'Real fees may apply.'),
              )
            )
              return
            let due = $('due').value ? new Date($('due').value).getTime() : Date.now()
            let count = 0
            for (let x of rows) {
              try {
                await change('publish', { id: x.id, rev: x.rev, targets, p: x.mapping || {}, due })
                count++
              } catch (e) {
                alert(count + ' queued. Stopped at ' + x.title + ': ' + e.message)
                break
              }
            }
            center()
          })
        : '<p>No common automated destination.</p>') +
      '</section>' +
      rows.map(summary).join(''),
  )
}
async function center() {
  actions = []
  let p = sync.prefs
  page(
    '<h1>Automation center</h1><section><h2>' +
      (p.paused ? 'Stopped' : 'Worker available') +
      '</h2><p>Last verified task · ' +
      when(sync.success) +
      '<br>Next recurring check · ' +
      (p.paused || !(p.monitor || p.audit || p.imports) ? 'Off' : when(sync.next)) +
      '</p>' +
      Object.entries({
        monitor: 'Check paid orders',
        audit: 'Verify active listings',
        imports: 'Import new WooCommerce products (requires connection)',
        remove: 'End other API listings when stock reaches zero',
        background: 'Keep working in the tray when I close the window',
      })
        .map(
          ([k, v]) =>
            '<label><input type=checkbox id="' +
            k +
            '" ' +
            (p[k] ? 'checked' : '') +
            '>' +
            v +
            '</label>',
        )
        .join('') +
      '<div class=row>' +
      field('interval', 'Minutes between checks', p.interval, 'number') +
      field('limit', 'Tasks per worker pass', p.limit, 'number') +
      '</div><div class=row>' +
      btn(
        'Save settings',
        async () => {
          let values = { interval: +$('interval').value, limit: +$('limit').value }
          for (let k of ['monitor', 'audit', 'imports', 'remove', 'background'])
            values[k] = $(k).checked
          if (
            values.imports &&
            !sync.prefs.imports &&
            !confirm(
              'Import new WooCommerce products at the selected interval? Verify costs and matches after each import.',
            )
          )
            return
          if (values.background && !(await native.control('tray')))
            throw Error('No system tray available. Minimize instead.')
          if (values.imports && (!sync.enabled.includes('WooCommerce') || sync.demo))
            throw Error('Connect WooCommerce in live mode first.')
          if (
            !sync.demo &&
            values.remove &&
            !p.remove &&
            !confirm(
              'Allow real removals of connected listings at zero stock, including waiting removal jobs?',
            )
          )
            return
          await change('prefs', { p: values })
          await center()
          toast('Preferences saved')
        },
        'primary',
      ) +
      btn('Check orders now', async () => {
        toast('Checking accounts…')
        await change('poll')
        center()
      }) +
      btn('Verify listings now', async () => {
        await change('audit')
        center()
      }) +
      (!sync.demo && sync.enabled.includes('WooCommerce')
        ? btn('Import WooCommerce now', async () => {
            if (confirm('Import active simple products with SKUs as linked inventory?')) {
              await change('wooImport')
              center()
            }
          })
        : '') +
      '</div></section><h2>Tasks</h2><div id=taskList></div>',
  )
  let hint = document.createElement('p')
  hint.textContent =
    'Last verified · ' +
    Object.entries(sync.last || {})
      .map(([k, v]) => k + ' ' + when(v))
      .join(' · ')
  if (sync.last) $('app').querySelector('section').append(hint)
  $('app').querySelector('section').oninput = () => (dirty = true)
  tasks()
}
function tasks() {
  const root = $('taskList')
  if (!root) return
  root.replaceChildren()
  for (let t of sync.queue
    .slice()
    .reverse()
    .filter((t) => !['done', 'cancelled'].includes(t.status))) {
    let a = document.createElement('article')
    a.innerHTML =
      '<b>' +
      esc(t.market) +
      ' · ' +
      esc(t.type) +
      ' · ' +
      esc(t.status) +
      '</b><p>' +
      esc(byId(t.id)?.title) +
      ' · ' +
      when(t.due) +
      ' · Attempts ' +
      t.attempt +
      '</p><p>' +
      esc(t.error) +
      '</p>'
    if (t.status !== 'running')
      for (let op of ['pause', 'retry', 'cancel']) {
        if (
          (op === 'pause' && !['queued', 'retry'].includes(t.status)) ||
          (op === 'retry' && t.type === 'publish' && t.started)
        )
          continue
        let b = document.createElement('button')
        b.textContent =
          op === 'retry'
            ? t.status === 'paused'
              ? 'Resume'
              : 'Run now'
            : op === 'pause'
              ? 'Pause'
              : 'Cancel'
        b.onclick = () =>
          attempt(async () => {
            if (op !== 'pause' && !confirm(b.textContent + ' this ' + t.type + ' task?')) return
            await change('control', { key: t.key, p: { op } })
            tasks()
          })
        a.append(b)
      }
    root.append(a)
  }
  if (!root.children.length) root.textContent = 'No outstanding tasks.'
}
function historyPage() {
  actions = []
  page(
    '<h1>Activity history</h1><section>' +
      (sync.history
        .map(
          (h) =>
            '<div class="event ' +
            h.level +
            '"><small>' +
            when(h.at) +
            '</small><div>' +
            esc(h.text) +
            '</div></div>',
        )
        .join('') || 'No activity yet.') +
      '</section>',
  )
}
function connections() {
  actions = []
  page(
    '<h1>Connected marketplaces</h1><p>Sign into assisted sites in Browser. Their orders and removals require your confirmation.</p>' +
      (sync.warning ? '<aside>' + esc(sync.warning) + '</aside>' : '') +
      Object.keys(markets)
        .filter((k) => k !== 'Other')
        .map((m) => {
          let c = sync.checks[m],
            automated = ['eBay', 'Etsy', 'WooCommerce'].includes(m)
          return (
            '<article class=row><div class=grow><h2>' +
            m +
            '</h2><span>' +
            esc(
              sync.demo
                ? 'Practice only'
                : !automated
                  ? 'Assisted publishing'
                  : !sync.enabled.includes(m)
                    ? 'Needs credentials'
                    : c?.error || 'Configured · last order check ' + when(c?.time),
            ) +
            '</span></div>' +
            (!sync.demo && automated
              ? btn('Import credentials', async () => {
                  await change('connect', { market: m })
                  connections()
                })
              : '') +
            (markets[m] ? btn('Open site', () => browse([[m, 'https://' + markets[m]]])) : '') +
            '</article>'
          )
        })
        .join(''),
  )
}
function settingsPage() {
  actions = []
  page(
    '<h1>Settings & backups</h1><section><h2>' +
      (sync.demo ? 'Practice' : 'Live') +
      ' mode</h2><p>Keep live and practice records separate. Website actions are always real.</p>' +
      btn('Switch to ' + (sync.demo ? 'live' : 'practice') + ' mode', () =>
        native.control('mode'),
      ) +
      btn('Open data folder', () => native.control('settings')) +
      '</section><section><h2>Backup and recovery</h2><p>Automatic snapshots include sales, inventory, photos and tasks. Credentials stay on this computer. Stop automation before restoring.</p>' +
      btn('Back up now', async () => {
        await change('backup')
        settingsPage()
      }) +
      btn('Export inventory JSON', () => download(JSON.stringify(items), 'inventory.json')) +
      btn('Import inventory JSON', () => $('json').click()) +
      '<input hidden type=file id=json accept=".json">' +
      sync.backups
        .map(
          (name) =>
            '<article class=row><span class=grow>' +
            when(+name.split('-')[0]) +
            ' · ' +
            esc(name.split('-')[1]) +
            '</span>' +
            btn('Restore', async () => {
              if (
                confirm(
                  'Replace this inventory with the selected snapshot? A safety backup will be made.',
                )
              ) {
                await change('restore', { key: name })
                overview()
              }
            }) +
            '</article>',
        )
        .join('') +
      '</section>',
  )
  let label = document.createElement('label'),
    c = document.createElement('input')
  c.type = 'checkbox'
  c.checked = localStorage.autoRemoval === 'yes'
  c.onchange = () => (localStorage.autoRemoval = c.checked ? 'yes' : 'no')
  label.append(c, 'Open remaining assisted listings when I review a sold item')
  $('app').querySelector('section').append(label)
  if (!sync.demo) {
    let option = document.createElement('label'),
      input = document.createElement('input')
    input.type = 'checkbox'
    input.checked = localStorage.salePages === 'yes'
    input.onchange = () => (localStorage.salePages = input.checked ? 'yes' : 'no')
    option.append(
      input,
      'Open linked listings for removal after the last unit sells while I’m on Dashboard, Inventory or the sold item. I’ll remove them on each site.',
    )
    label.after(option)
  }
  $('json').onchange = (e) =>
    attempt(async () => {
      let rows = JSON.parse(await e.target.files[0].text())
      if (confirm('Import new records only? Duplicate IDs stop the import.')) {
        await change('import', { rows })
        homePage()
      }
    })
}
