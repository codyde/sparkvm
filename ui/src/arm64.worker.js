import { createKernel, decodeSnapshot, encodeSnapshot, openDistroDisk } from 'unkernel/web'
import kernel from 'unkernel/unkernel.wasm?url'

const emit = (type, value) => postMessage({type, value})
const fail = error => emit('error', String(error))
let vm, held, resume, size
let control, approved, pending
const streams = new Set()
const endpoint = `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}`

async function sshStream(ticket, hostKey) {
  const guest = await vm.connect(2222)
  const writer = guest.writable.getWriter()
  const ws = new WebSocket(`${endpoint}/stream/${ticket}`)
  streams.add(ws)
  ws.binaryType = 'arraybuffer'
  ws.onclose = () => { streams.delete(ws); guest.close() }
  ws.onmessage = ({data}) => writer.write(new Uint8Array(data)).catch(()=>ws.close())
  ws.onopen = () => {
    ws.send(hostKey)
    guest.readable.pipeTo(new WritableStream({
      write: bytes => ws.send(bytes),
    })).catch(()=>{}).finally(()=>ws.close())
  }
}

function deny(ticket) {
  const ws = new WebSocket(`${endpoint}/stream/${ticket}`)
  ws.onopen = () => { ws.send('denied'); ws.close() }
}

function toggleSSH() {
  if (control) return control.close()
  const link = control = new WebSocket(`${endpoint}/register`)
  link.onclose = () => {
    for (const stream of streams) stream.close()
    pending?.resolve(false)
    pending = approved = control = null
    emit('ssh', null)
  }
  link.onerror = () => emit('sshError','Unable to reach the SSH relay')
  control.onmessage = async ({data}) => {
    try {
      const {key, machine, ticket} = JSON.parse(data)
      if (machine) return emit('ssh',machine)
      if (approved) return approved.key === key ? await sshStream(ticket, approved.host) : deny(ticket)
      if (pending) return deny(ticket)
      if (!/^ssh-ed25519 [A-Za-z0-9+/]{68}$/.test(key)) throw Error('Invalid agent key')
      const granted = await new Promise(resolve => {
        pending = {ticket, resolve}
        const raw = Uint8Array.from(atob(key.split(' ')[1]),c=>c.charCodeAt(0))
        crypto.subtle.digest('SHA-256',raw).then(hash=>{
          const fingerprint = btoa(String.fromCharCode(...new Uint8Array(hash))).replace(/=+$/,'')
          emit('approve',{ticket, fingerprint})
        })
      })
      if (link !== control) return
      if (!granted) { pending = null; return deny(ticket) }
      const result = await vm.exec('/bin/bash',['-ec',`
        umask 077
        mkdir -p /run/sshd
        cat > /run/spark-authorized
        test -f /run/spark-host || ssh-keygen -q -t ed25519 -N '' -f /run/spark-host
        if ! test -f /run/spark.pid || ! kill -0 "$(cat /run/spark.pid)" 2>/dev/null; then
          daemon=/usr/sbin/sshd
          test -x "$daemon" || daemon=/usr/bin/sshd
          "$daemon" -f /dev/null -h /run/spark-host -p 2222 -o ListenAddress=127.0.0.1 \
            -o PidFile=/run/spark.pid -o AuthorizedKeysFile=/run/spark-authorized \
            -o AuthenticationMethods=publickey -o PermitRootLogin=prohibit-password \
            -o DisableForwarding=yes -o Subsystem="sftp internal-sftp"
        fi
        cut -d' ' -f1-2 /run/spark-host.pub
      `],{user:0,input:key+'\n'})
      if (result.exitCode !== 0) throw Error(result.stderr)
      if (link !== control) return
      approved = {key,host:result.stdout.trim()}
      pending = null
      await sshStream(ticket,approved.host)
    } catch(e) {
      emit('sshError', String(e))
      control?.close()
    }
  }
}

const net = {
  async lookup(name) {
    const response = await fetch(`/dns/${encodeURIComponent(name)}`, {method:'POST'})
    if (response.status === 404) return []
    if (!response.ok) throw Error(`DNS lookup failed: ${response.status}`)
    return response.json()
  },
  connect({host, port}, ev) {
    const socket = new WebSocket(`${endpoint}/tcp/${encodeURIComponent(host)}/${port}`)
    socket.binaryType = 'arraybuffer'
    let waiting = false, closed = false, draining
    const queue = []
    socket.onopen = () => ev.onConnect()
    socket.onmessage = e => {
      if (waiting) queue.push(e.data)
      else ev.onData(new Uint8Array(e.data))
    }
    socket.onclose = e => {
      clearInterval(draining)
      if (closed) return
      const clean = e.wasClean && e.code !== 1008
      if (e.code === 1008) emit('notice', e.reason)
      if (clean) ev.onEnd()
      ev.onClose(clean ? null : new Error(e.reason || 'TCP destination unavailable'))
    }
    return {
      write(data) {
        socket.send(data)
        if (!draining) draining = setInterval(() => {
          if (!socket.bufferedAmount) { clearInterval(draining); draining = null }
          ev.onDrain()
        }, 20)
      },
      end() { if (socket.readyState === WebSocket.OPEN) socket.send('fin') },
      destroy() { closed = true; socket.close() },
      pause() { waiting = true },
      resume() {
        waiting = false
        while (!waiting && queue.length) ev.onData(new Uint8Array(queue.shift()))
      },
      get buffered() { return socket.bufferedAmount },
    }
  }
}

// Retry only transient read failures, keeping unkernel's image validator intact.
async function diskRead(read) {
  for (let attempt = 0; ; attempt++) {
    try { return await read() }
    catch (error) {
      if (attempt === 4 || !/fetch|network|truncated|short read|HTTP (408|429|5\d\d)/i.test(String(error))) throw error
      await new Promise(resolve => setTimeout(resolve, 200 * 2 ** attempt))
    }
  }
}

async function boot({state, disk}) {
  const restore = state && decodeSnapshot(new Uint8Array(state))
  const distro = await diskRead(()=>openDistroDisk(disk))
  const read = distro.read.bind(distro)
  distro.read = (offset, buffers) => diskRead(()=>read(offset, buffers))
  vm = await createKernel({kernel, distro, memoryMiB:1024, net, restore})
  emit('started')
  vm.onOutput(bytes => emit('data', bytes))
  if (size) vm.resize(size.cols, size.rows)
  vm.exited.then(result => fail(`Guest exited: ${result.reason || result.kind}`))
}
self.onmessage = async ({data:{type,value}}) => {
  try {
    if (type === 'boot') await boot(value)
    if (type === 'ssh') toggleSSH()
    if (type === 'decision' && value.ticket === pending?.ticket) pending.resolve(value.allow)
    if (type === 'input') vm.write(value)
    if (type === 'resize') { size = value; vm?.resize(size.cols, size.rows) }
    if (type === 'toggle') {
      if (held) {
        held = null
        resume('continue')
      } else {
        await vm.snapshot({commit:()=>{}, hold: snapshot => new Promise(resolve => {
          held = snapshot
          resume = resolve
          emit('running', false)
        })})
        emit('running', true)
      }
    }
    if (type === 'capture') {
      const bytes = encodeSnapshot(held ?? await vm.snapshot())
      const buffer = bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength)
      postMessage({type,value:buffer},[buffer])
    }
  } catch (e) { fail(e) }
}
