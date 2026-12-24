import fs from 'node:fs'
import path from 'node:path'
export function vault(dir, secure, template) {
  const file = path.join(dir, 'settings.json'),
    keyfile = path.join(dir, 'accounts.bin'),
    legacy = path.join(dir, 'etsy-token.json')
  const cfg = JSON.parse(fs.readFileSync(file))
  const ok = secure.isEncryptionAvailable() && secure.getSelectedStorageBackend?.() !== 'basic_text'
  const write = (f, data) => {
    fs.writeFileSync(f + '.tmp', data, { mode: 0o600 })
    fs.renameSync(f + '.tmp', f)
  }
  let warning = '',
    creds = structuredClone(template)
  const keys = ['ebay', 'etsy', 'woo']
  const has = keys.some((k) => Object.values(cfg[k] || {}).some(Boolean)) || fs.existsSync(legacy)
  if (!ok)
    warning =
      'Unlock or install the system keyring to connect sellers.' +
      (has ? ' Existing settings are unchanged and disabled.' : '')
  else
    try {
      if (fs.existsSync(keyfile)) creds = JSON.parse(secure.decryptString(fs.readFileSync(keyfile)))
      if (has) {
        for (let k of keys) if (Object.values(cfg[k] || {}).some(Boolean)) creds[k] = cfg[k]
        if (fs.existsSync(legacy))
          creds.etsy.refreshToken = JSON.parse(fs.readFileSync(legacy)).refresh_token
        write(keyfile, secure.encryptString(JSON.stringify(creds)))
        JSON.parse(secure.decryptString(fs.readFileSync(keyfile)))
        write(
          file,
          JSON.stringify({ ...template, mode: cfg.mode, ollamaModel: cfg.ollamaModel }, null, 2),
        )
        fs.rmSync(legacy, { force: true })
      }
    } catch {
      warning = 'Could not unlock seller credentials. Check your system keyring.'
    }
  function set(k, data) {
    if (!ok || warning || !keys.includes(k)) throw Error('Secure storage unavailable.')
    let next = { ...creds, [k]: data }
    write(keyfile, secure.encryptString(JSON.stringify(next)))
    Object.assign(creds, next)
  }
  return {
    warning,
    mode: cfg.mode === 'demo' ? 'demo' : 'live',
    model: cfg.ollamaModel || 'llama3.2',
    set,
    creds: warning ? structuredClone(template) : creds,
  }
}
