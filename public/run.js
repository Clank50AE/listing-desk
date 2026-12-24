// Persist only local identifiers and the selected destinations. Rebuild URLs from inventory.
const browserRuns = (() => {
  const key = 'listing-desk-browser-run-v1'
  let active = false
  function read() {
    try {
      const run = JSON.parse(localStorage.getItem(key))
      if (Array.isArray(run?.rows) && run.rows.length) return run
    } catch {}
  }
  function pause() {
    active = false
  }
  function destinations(x, removal) {
    if (sync.demo || !x || sync.jobs[x.id]?.conflict) return []
    if (removal) return removals(x)
    if (!x.available || soldOn(x)) return []
    return listFor(x).filter(([m]) => assisted.includes(m) && !x.urls?.[m])
  }
  function start(selected, removal = false) {
    if (sync.prefs.paused || sync.demo) return toast('Resume automation in Live mode first.')
    const rows = []
    for (const x of selected) {
      const sites = destinations(x, removal).map(([m]) => m)
      if (sites.length) rows.push({ id: x.id, rev: x.rev, sites })
    }
    if (!rows.length)
      return toast('Select eligible items with unlinked destinations or review saved links.')
    if (
      read() &&
      !confirm('Replace the saved browser queue? Linked listings and sales will stay saved.')
    )
      return
    localStorage.setItem(
      key,
      JSON.stringify({ rows, removal, total: rows.length, skipped: selected.length - rows.length }),
    )
    resume()
  }
  function resume() {
    return step(false)
  }
  function step(keepTabs) {
    const run = read()
    if (!run) return
    if (sync.prefs.paused || sync.demo) {
      if (active) overview()
      return toast('Resume automation in Live mode first.')
    }
    while (run.rows.length) {
      const row = run.rows[0],
        x = byId(row.id)
      const list =
        x?.rev === row.rev
          ? destinations(x, run.removal).filter(([m]) => row.sites.includes(m))
          : []
      if (list.length) {
        localStorage.setItem(key, JSON.stringify(run))
        active = true
        current = x
        browse(list, 0, !keepTabs)
        return
      }
      keepTabs = false
      run.skipped++
      run.rows.shift()
    }
    finish(run)
  }
  function finish(run) {
    pause()
    localStorage.removeItem(key)
    if (run.removal) removalPage()
    else crossList()
    toast('Queue finished · ' + run.skipped + ' items skipped. Check inventory for remaining work.')
  }
  function advance(x, market) {
    if (!active) return false
    const run = read(),
      row = run?.rows[0]
    if (!row || row.id !== x.id || !row.sites.includes(market)) {
      pause()
      return false
    }
    row.sites = row.sites.filter((m) => m !== market)
    row.rev = x.rev
    if (!row.sites.length) run.rows.shift()
    if (!run.rows.length) finish(run)
    else {
      localStorage.setItem(key, JSON.stringify(run))
      step(!!row.sites.length)
    }
    return true
  }
  function controls() {
    const run = read()
    if (sync.demo || !run) return ''
    return (
      '<section class="row monitor"><div class=grow><b>Browser queue · ' +
      (run.removal ? 'Removals' : 'Publishing') +
      '</b><p>' +
      run.rows.length +
      ' items remaining. Check the site for saved drafts or published listings before continuing.</p></div>' +
      btn('Resume queue', resume, 'primary') +
      btn('Clear queue', () => {
        if (confirm('Clear the queue? This leaves listings and sales unchanged.')) {
          localStorage.removeItem(key)
          overview()
        }
      }) +
      '</section>'
    )
  }
  function header() {
    const run = active && read()
    if (!run) return
    const area = document.createElement('div')
    area.className = 'run-header'
    area.innerHTML =
      '<b>Item ' +
      (run.total - run.rows.length + 1) +
      ' of ' +
      run.total +
      '</b> · ' +
      esc(current.sku) +
      '<br>'
    const skip = document.createElement('button')
    skip.textContent = 'Skip item'
    skip.onclick = () => {
      run.rows.shift()
      run.skipped++
      if (!run.rows.length) finish(run)
      else {
        localStorage.setItem(key, JSON.stringify(run))
        resume()
      }
    }
    area.append(skip)
    tools.prepend(area)
  }
  return { start, resume, pause, advance, controls, header, isActive: () => active }
})()
