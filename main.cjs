const {
  app,
  BrowserWindow,
  WebContentsView,
  ipcMain,
  shell,
  dialog,
  Menu,
  session,
  Notification,
  Tray,
  nativeImage,
} = require('electron')
const fs = require('fs'),
  path = require('path'),
  { pathToFileURL } = require('url')
app.setName('Listing Desk')
if (!app.requestSingleInstanceLock()) app.quit()
let tray,
  quitting = false,
  win,
  view,
  engine,
  views = new Map(),
  targets = new Map()
const domains = [
  'poshmark.com',
  'ebay.com',
  'mercari.com',
  'depop.com',
  'facebook.com',
  'etsy.com',
  'vinted.com',
  'grailed.com',
  'offerup.com',
  'craigslist.org',
]
function allowed(s) {
  try {
    let u = new URL(s)
    return (
      u.protocol === 'https:' &&
      !u.username &&
      !u.password &&
      !u.port &&
      domains.some((d) => u.hostname === d || u.hostname.endsWith('.' + d))
    )
  } catch {
    return false
  }
}
const local = pathToFileURL(path.join(__dirname, 'public/ListingDesk.html')).href
function send() {
  if (win && !win.isDestroyed()) win.webContents.send('location', view?.webContents.getURL() || '')
}
function resize() {
  if (!view) return
  let [w, h] = win.getContentSize()
  view.setBounds({ x: 374, y: 62, width: w - 374, height: h - 62 })
}
function hide() {
  if (view) win.contentView.removeChildView(view)
  view = null
}
function open(s, fresh = false) {
  if (!allowed(s)) return
  let key = domains.find((d) => new URL(s).hostname === d || new URL(s).hostname.endsWith('.' + d))
  hide()
  let v = views.get(key),
    load = !v || fresh || targets.get(key) !== s
  if (!v) {
    v = new WebContentsView({
      webPreferences: {
        partition: 'persist:shops',
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
      },
    })
    views.set(key, v)
    let wc = v.webContents
    wc.setWindowOpenHandler(({ url }) => {
      if (allowed(url)) open(url, true)
      return { action: 'deny' }
    })
    for (let event of ['will-navigate', 'will-redirect'])
      wc.on(event, (e, url) => {
        if (!allowed(url)) e.preventDefault()
      })
    for (let ev of ['did-navigate', 'did-navigate-in-page', 'did-stop-loading'])
      wc.on(ev, () => {
        if (view === v) send()
      })
    wc.on('did-fail-load', (_, code, desc, url, main) => {
      if (main && code !== -3 && view === v)
        win.webContents.send('location', 'Page unavailable · ' + desc)
    })
    wc.once('destroyed', () => views.delete(key))
  }
  view = v
  win.contentView.addChildView(v)
  resize()
  if (load) {
    targets.set(key, s)
    v.webContents.loadURL(s).catch(() => {})
  }
  send()
}
function handle(key, fn) {
  ipcMain.handle(key, (event, ...args) => {
    if (event.sender !== win.webContents || event.senderFrame.url !== local)
      throw Error('Invalid window')
    return fn(...args)
  })
}
app.on('second-instance', () => {
  win?.show()
  win?.focus()
})
app.on('before-quit', () => {
  quitting = true
})
app.on('window-all-closed', () => app.quit())
app
  .whenReady()
  .then(async () => {
    let folder = app.getPath('userData')
    fs.mkdirSync(folder, { recursive: true })
    process.chdir(folder)
    if (!fs.existsSync('settings.json'))
      fs.copyFileSync(path.join(__dirname, 'settings.example.json'), 'settings.json')
    fs.chmodSync('settings.json', 0o600)
    engine = await import('./server.mjs')
    let shop = session.fromPartition('persist:shops')
    shop.setPermissionRequestHandler((_, __, cb) => cb(false))
    shop.setPermissionCheckHandler(() => false)
    shop.on('will-download', (e) => e.preventDefault())
    win = new BrowserWindow({
      width: 1410,
      height: 930,
      minWidth: 760,
      minHeight: 700,
      backgroundColor: '#f6f5ef',
      title: 'Listing Desk',
      webPreferences: {
        preload: path.join(__dirname, 'preload.cjs'),
        partition: engine.practice ? 'persist:demo' : 'persist:live',
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        backgroundThrottling: false,
      },
    })
    const pixels = Buffer.alloc(32 * 32 * 4)
    for (let y = 2; y < 30; y++)
      for (let x = 3; x < 29; x++) {
        let i = (y * 32 + x) * 4
        pixels.set(x < 10 || y > 21 ? [175, 240, 194, 255] : [67, 73, 24, 255], i)
      }
    try {
      tray = new Tray(nativeImage.createFromBitmap(pixels, { width: 32, height: 32 }))
      tray.setToolTip('Listing Desk')
      tray.setContextMenu(
        Menu.buildFromTemplate([
          { label: 'Show Listing Desk', click: () => win.show() },
          { label: 'Stop automation', click: engine.stop },
          { role: 'quit' },
        ]),
      )
      tray.on('click', () => win.show())
    } catch {}
    win.on('close', (e) => {
      if (!quitting && engine.background() && tray) {
        e.preventDefault()
        win.hide()
      }
    })
    let wc = win.webContents
    wc.on('will-navigate', (e) => e.preventDefault())
    wc.setWindowOpenHandler(() => ({ action: 'deny' }))
    win.on('resize', resize)
    win.on('closed', () => {
      for (let v of views.values()) v.webContents.close()
    })
    Menu.setApplicationMenu(
      Menu.buildFromTemplate([
        {
          label: 'Listing Desk',
          submenu: [
            { label: 'Open settings folder', click: () => shell.openPath(folder) },
            {
              label: 'Clear marketplace sign-ins',
              click: async () => {
                if (
                  dialog.showMessageBoxSync(win, {
                    message: 'Clear all embedded marketplace sessions and restart?',
                    buttons: ['Cancel', 'Clear'],
                  }) === 1
                ) {
                  await shop.clearStorageData()
                  app.relaunch()
                  app.quit()
                }
              },
            },
            { type: 'separator' },
            { role: 'quit' },
          ],
        },
        { role: 'editMenu' },
      ]),
    )
    handle('api', async (input) => {
      try {
        return await engine.request(input)
      } catch (e) {
        return {
          failure: e.code
            ? 'Storage or network problem. Check your connection and disk space.'
            : String(e.message).slice(0, 220),
        }
      }
    })
    handle('browse', open)
    handle('control', async (op) => {
      let c = view?.webContents
      if (op === 'close') hide()
      if (op === 'tray') return !!tray
      if (op === 'back' && c?.navigationHistory.canGoBack()) c.navigationHistory.goBack()
      if (op === 'reload') c?.reload()
      if (op === 'url') return c?.getURL() || ''
      if (op === 'settings') await shell.openPath(folder)
      if (op === 'mode') {
        let dest = engine.practice ? 'live' : 'demo'
        if (
          dialog.showMessageBoxSync(win, {
            message: 'Restart in ' + dest + ' mode?',
            detail:
              'Each mode has separate inventory. Live API publishing and removals affect real accounts.',
            buttons: ['Cancel', 'Restart'],
            defaultId: 0,
          }) === 1
        ) {
          let f = path.join(folder, 'settings.json'),
            config = JSON.parse(fs.readFileSync(f))
          config.mode = dest
          fs.writeFileSync(f + '.tmp', JSON.stringify(config, null, 2), { mode: 0o600 })
          fs.renameSync(f + '.tmp', f)
          app.relaunch()
          app.quit()
        }
      }
    })
    handle('notice', (s) => {
      if (Notification.isSupported())
        new Notification({ title: 'Listing Desk', body: String(s).slice(0, 220) }).show()
    })
    handle('photos', async (id, pics) => {
      if (!Number.isSafeInteger(id)) return
      let dir = fs.mkdtempSync(path.join(app.getPath('temp'), 'ListingDesk-' + id + '-'))
      pics.forEach((p, i) => {
        if (/^data:image\/jpeg;base64,/.test(p))
          fs.writeFileSync(
            path.join(dir, String(i + 1).padStart(2, '0') + '.jpg'),
            Buffer.from(p.split(',')[1], 'base64'),
          )
      })
      await shell.openPath(dir)
    })
    await win.loadFile(path.join(__dirname, 'public/ListingDesk.html'))
    const show = (status) => {
      if (!win.isDestroyed()) win.setTitle('Listing Desk ' + app.getVersion() + ' · ' + status)
    }
    if (
      app.isPackaged &&
      (process.platform === 'win32' || (process.platform === 'linux' && process.env.APPIMAGE))
    ) {
      try {
        const { autoUpdater } = require('electron-updater')
        require('./updates.cjs').startUpdates(autoUpdater, show)
      } catch {
        show('Updater unavailable')
      }
    } else show('Development or unpacked build')
  })
  .catch((e) => {
    dialog.showErrorBox('Listing Desk', e.message)
    app.quit()
  })
