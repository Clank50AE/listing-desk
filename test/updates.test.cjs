const { test } = require('node:test')
const assert = require('node:assert/strict')
const { EventEmitter } = require('node:events')
const { startUpdates } = require('../updates.cjs')
test('startup checks once, downloads only stable newer releases, installs on normal exit', async () => {
  const client = new EventEmitter(),
    messages = []
  let calls = 0
  client.checkForUpdates = function () {
    calls++
    assert.equal(this.autoDownload, true)
    assert.equal(this.autoInstallOnAppQuit, true)
    assert.equal(this.allowPrerelease, false)
    assert.equal(this.allowDowngrade, false)
    this.emit('checking-for-update')
    this.emit('update-available', { version: '2.3.0' })
    this.emit('update-downloaded', { version: '2.3.0' })
  }
  await startUpdates(client, (s) => messages.push(s))
  assert.equal(calls, 1)
  assert.match(messages.at(-1), /2.3.0 ready/)
})
test('offline startup keeps the application usable', async () => {
  const client = new EventEmitter()
  client.checkForUpdates = async () => {
    throw Error('offline')
  }
  let status
  await startUpdates(client, (s) => (status = s))
  assert.match(status, /retry/)
  client.emit('error', new Error('network unavailable'))
  assert.match(status, /retry/)
})
