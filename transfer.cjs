const tools = require('./public/listings.js')
const fs = require('node:fs')
const path = require('node:path')
function writePhotos(dir, photos) {
  return photos.map((p, i) => {
    const match = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/.exec(p)
    if (!match) throw Error('Unsupported photo')
    const file = path.join(
      dir,
      String(i + 1).padStart(2, '0') + '.' + (match[1] === 'jpeg' ? 'jpg' : match[1]),
    )
    fs.writeFileSync(file, Buffer.from(match[2], 'base64'), { mode: 0o600 })
    return file
  })
}
function shortcut(input, context, url, lookup) {
  if (
    !context ||
    input.type !== 'keyDown' ||
    input.isAutoRepeat ||
    input.alt ||
    input.meta ||
    !input.control ||
    !input.shift ||
    (!/^Digit[1-8]$/.test(input.code) && input.code !== 'Space')
  )
    return
  const { id, rev, market } = context
  if (!tools.parse(market, url)?.create) return
  const x = lookup(id, rev, market)
  if (!x) return { message: 'Inventory changed. Reopen this item before listing.' }
  if (input.code === 'Space') {
    const order = tools.sequence(x, market)
    const cursor = context.cursor || 0
    if (cursor >= order.length)
      return { message: 'All quick fields used. Review the form or restart the sequence.' }
    return { text: tools.fields(x, market)[order[cursor]], cursor: cursor + 1 }
  }
  const [name, text] = Object.entries(tools.fields(x, market))[Number(input.code.slice(-1)) - 1]
  return text ? { text } : { message: 'No saved ' + name + ' for this item.' }
}
module.exports = { writePhotos, shortcut }
