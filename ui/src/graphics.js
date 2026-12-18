import { ImageAddon } from '@xterm/addon-image'
import { WebglAddon } from '@xterm/addon-webgl'

// Hatchway 0.10.7 omits the optional OSC 1337 byte count, which xterm
// requires. Buffer only a possible small inline PNG, never the whole stream.
export function imageStream() {
  const prefix = '\x1b]1337;File=inline=1;width='
  let pending = ''
  return chunk => {
    const text = pending + chunk
    pending = ''
    let start = text.lastIndexOf('\x1b')
    if (start >= 0) {
      const tail = text.slice(start)
      if (prefix.startsWith(tail) || (tail.startsWith(prefix) && tail.length <= 8192 && !/[\x00-\x1f]/.test(tail.slice(1)))) {
        pending = tail
      }
    }
    return text.slice(0, text.length - pending.length).replace(
      /\x1b\]1337;File=inline=1;width=(14|28);height=(7|14);preserveAspectRatio=1:(iVBOR[\w+/]{1,8100}={0,2})\x07/g,
      (packet, width, height, data) => {
        if (data.length % 4) return packet
        const size = data.length * 3 / 4 - (data.endsWith('==') ? 2 : data.endsWith('=') ? 1 : 0)
        return packet.replace('File=', `File=size=${size};`)
      })
  }
}

export function enableGraphics(term) {
  try {
    const webgl = new WebglAddon()
    webgl.onContextLoss(() => webgl.dispose())
    term.loadAddon(webgl)
  } catch {
    // Keep xterm's DOM renderer on devices without WebGL2.
  }
  term.loadAddon(new ImageAddon({storageLimit: 16, pixelLimit: 4194304,
    iipSizeLimit: 4194304, sixelSizeLimit: 4194304}))
}
