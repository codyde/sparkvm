import {enableGraphics, imageStream} from './graphics.js'
import { Terminal as Xterm } from '@xterm/xterm'
import {images,logo,picker} from './distro.js'
import { FitAddon } from '@xterm/addon-fit'
import { SerializeAddon } from '@xterm/addon-serialize'
import { get, set, keys, del } from 'idb-keyval'
import { createIcons, Box, Camera, Plus, Pause, Play, GitFork, Trash2, Cpu, MemoryStick,
  Clock3, Zap, Terminal, Maximize, Minimize, Eraser, HardDrive, Menu, X, Info, ChevronRight, Layers } from 'lucide'

const icons = { Box, Camera, Plus, Pause, Play, GitFork, Trash2, Cpu, MemoryStick,
  Clock3, Zap, Terminal, Maximize, Minimize, Eraser, HardDrive, Menu, X, Info, ChevronRight, Layers }
const $ = selector => document.querySelector(selector)
const handles = new Map()
const embedded = window !== parent && new URLSearchParams(location.search).has('hero')
document.body.classList.toggle('embedded',embedded)
if (embedded) document.body.classList.toggle('hero', !frameElement?.closest('dialog:modal'))
let app, active, timer

export function html(id, content) { document.getElementById(id).innerHTML = content }
export function refresh(status, busy) {
  const {machine, connecting} = handles.get(active)
  $('#ssh').textContent = connecting ? 'Linking…' : machine ? 'Disconnect SSH' : 'Enable SSH'
  $('#ssh').disabled = connecting || (!machine && (busy || status !== 'Running'))
  $('#agent').hidden = !machine
  const server = location.origin === 'https://sparkvm.up.railway.app' ? '' : `--server ${location.origin} `
  $('#agent code').textContent = machine ? `sparkvm ssh ${server}${machine}` : ''
  $('#status').className = status
  const image = handles.get(active).image
  $('.local').innerHTML = `${logo(image)}${image.name} ${image.version} · ARM64`
  for (const row of document.querySelectorAll('[data-machine]')) {
    const guest = handles.get(+row.dataset.machine).image
    row.firstElementChild.outerHTML = logo(guest)
    row.title = guest.name
  }
  if (embedded) parent.postMessage({status,distro:image.id},location.origin)
  for (const button of document.querySelectorAll('main .actions button')) {
    button.disabled = busy || (button.id !== 'remove' && status !== 'Running' && status !== 'Paused')
  }
  createIcons({icons})
}
export function notify(text) {
  $('#notice').textContent = text
  $('#notice').hidden = false
  clearTimeout(timer)
  timer = setTimeout(() => $('#notice').hidden = true, 4000)
}

export function spawn(id, capture, distro) {
  const image = images.find(i=>i.id===distro)
  const worker = new Worker(new URL('./arm64.worker.js', import.meta.url), {type:'module'})
  const panel = $('#panels').appendChild(document.createElement('div'))
  const term = new Xterm({
    fontFamily: '"JetBrains Mono", monospace', fontSize: 14, lineHeight: 1,
    cursorBlink: true, scrollback: 3000,
    theme: { background:'#191a1c', foreground:'#e5e6e8', cursor:'#ff814f', selectionBackground:'#704437', green:'#8bdeaa', brightBlack:'#a2a6ae' },
  })
  const fit = new FitAddon()
  const serialize = new SerializeAddon()
  term.loadAddon(fit)
  term.loadAddon(serialize)
  term.open(panel)
  enableGraphics(term)
  term.onData(data => app.input(id, data))
  term.write(capture ? 'Restoring machine…' : `Booting SparkVM · ${image.name} ${image.version} ARM64…\r\n`)
  const fail = message => {
    clearTimeout(timeout)
    worker.terminate()
    app.event(id, 'error', message, 0)
  }
  const timeout = setTimeout(() => fail('Linux startup timed out'), 180000)
  handles.set(id, { worker, term, fit, panel, timeout, image, normalize: imageStream() })
  term.onResize(({cols, rows}) => send(id,'resize',{cols,rows}))
  const decoder = new TextDecoder()
  worker.onerror = e => fail(e.message || 'Worker failed')
  worker.onmessage = async ({data:{type,value}}) => {
    if (type === 'approve') {
      const allow = !$('dialog').open && await dialog(
        `Allow SSH to spark-${String(id).padStart(2,'0')}?`,
        `Compare this fingerprint with your terminal. This key gets root access until SSH is disconnected.\n\nSHA256:${value.fingerprint}`,
        'Allow SSH')
      if (handles.has(id)) send(id,'decision',{ticket:value.ticket,allow})
      return
    }
    if (type === 'sshError' || type === 'notice') return notify(value)
    if (type === 'ssh') {
      Object.assign(handles.get(id),{machine:value,connecting:false})
      if (id === active) refresh($('#status').className, $('#remove').disabled)
      return
    }
    if (type === 'error') return fail(value)
    if (type === 'started') {
      if (capture) {
        term.reset()
        term.write(capture.screen)
        capture = null
        app.event(id, 'restored', null, 0)
      }
      return
    }
    if (type === 'data') {
      value = decoder.decode(value, {stream:true})
    }
    if (type === 'capture') {
      const screen = serialize.serialize({scrollback:200})
      app.event(id, type, {state:value,screen}, value.byteLength)
    } else app.event(id, type, value, 0)
  }
  worker.postMessage({type:'boot',value:{state:capture?.state,disk:image.disk}},capture ? [capture.state] : [])
}
export function booted(id) { clearTimeout(handles.get(id).timeout) }
export function send(id, type, value) { handles.get(id).worker.postMessage({type,value}) }
export function write(id, text) {
  const {term, normalize} = handles.get(id)
  term.write(normalize(text))
}
export function destroy(id) {
  const {worker, term, panel, timeout} = handles.get(id)
  clearTimeout(timeout)
  worker.terminate()
  term.dispose()
  panel.remove()
  handles.delete(id)
}
function resize() {
  const {panel, term, fit} = handles.get(active)
  term.options.fontSize = panel.clientWidth < 570 ? 12 : 14
  fit.fit()
}
export function select(id) {
  active = id
  for (const [key,vm] of handles) vm.panel.hidden = key !== id
  document.body.classList.remove('open')
  resize()
  if (!document.body.classList.contains('hero')) handles.get(id).term.focus()
}

async function inventory() { app.inventory(await keys()) }
export async function save(key, capture) {
  try {
    await set(key, capture)
    await inventory()
    notify('Snapshot saved in this browser')
  } catch { notify('Snapshot failed. Check browser storage space.') }
}
export async function load(key) {
  try {
    const capture = await get(key)
    if (!capture) throw Error()
    const index = images.findIndex(i=>key.startsWith(i.id+':'))
    if (index<0) throw Error()
    app.event(index,'restore',capture,0)
  } catch { notify('Snapshot unavailable') }
}
export async function remove(key) {
  try { await del(key); await inventory() }
  catch { notify('Could not delete snapshot') }
}
function dialog(title, description, action = 'Got it') {
  const el = $('dialog')
  $('dialog h2').textContent = title
  $('dialog p').textContent = description
  $('dialog [value=ok]').textContent = action
  $('dialog [value=cancel]').hidden = action === 'Got it'
  el.returnValue = ''
  el.showModal()
  return new Promise(resolve => el.onclose = () => resolve(el.returnValue === 'ok'))
}
export function bind(runtime) {
  app = runtime
  picker($('#new'),true,index=>app.action('new',index))
  if (embedded) window.addEventListener('message',event=>{
    const index = event.data?.switchTo
    if (event.source!==parent || event.origin!==location.origin || !Number.isInteger(index) || !images[index]) return
    const existing = [...handles].find(([,handle])=>handle.image===images[index])
    if (handles.get(active).image!==images[index]) {
      if (existing) app.action('select',existing[0])
      else app.action('new',index)
    }
    handles.get(active).term.focus()
  })
  $('#app').onclick = async e => {
    const el = e.target.closest('button')
    if (!el) return
    if (el.id==='new' || el.closest('.distro-menu')) return
    const {machine,load,delete:drop} = el.dataset
    const {term} = handles.get(active)
    if (machine) return app.action('select', +machine)
    if (load) return app.action('load', +load)
    if (drop) {
      if (await dialog('Delete snapshot?', el.parentElement.textContent, 'Delete')) app.action('delete', +drop)
      return
    }
    switch(el.id) {
      case 'menu': return document.body.classList.add('open')
      case 'close': return document.body.classList.remove('open')
      case 'clear': term.clear(); break
      case 'copy-ssh':
        try {
          await navigator.clipboard.writeText($('#agent code').textContent)
          notify('SSH command copied')
        } catch {
          window.getSelection().selectAllChildren($('#agent code'))
          notify('SSH command selected. Use your keyboard to copy.')
        }
        return
      case 'ssh':
        handles.get(active).connecting = true
        el.disabled = true
        el.textContent = 'Linking…'
        send(active,'ssh')
        break
      case 'expand': {
        const panel = $('.console')
        const bounds = () => {
          const {left,top,width,height} = panel.getBoundingClientRect()
          return {position:'fixed',zIndex:3,left:`${left}px`,top:`${top}px`,
            width:`${width}px`,height:`${height}px`,right:'auto',bottom:'auto'}
        }
        const from = bounds()
        panel.getAnimations().forEach(animation=>animation.cancel())
        const big = panel.classList.toggle('expanded')
        if (!matchMedia('(prefers-reduced-motion: reduce)').matches)
          panel.animate([from,bounds()],{duration:420,easing:'cubic-bezier(.22,.78,.2,1)'})
        el.innerHTML = `<i data-lucide="${big?'minimize':'maximize'}"></i>`
        el.title = big ? 'Exit expanded view' : 'Expand terminal'
        createIcons({icons})
        break
      }
      case 'info': return dialog('SparkVM', `${handles.get(active).image.name} ARM64 runs in this tab. Choose Enable SSH and run the displayed command with the sparkvm CLI. Check the fingerprint before granting access. Save a snapshot before closing the tab.`)
      case 'remove':
        if (await dialog(`Delete ${$('#name').textContent}?`, 'Unsaved state will be lost. Saved snapshots will remain in this browser.', 'Delete')) app.action('remove',0)
        return
      default: app.action(el.id,0)
    }
    handles.get(active).term.focus()
  }
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && $('.console').classList.contains('expanded')) $('#expand').click()
  })
  new ResizeObserver(resize).observe($('#panels'))
  document.fonts.ready.then(resize)
  setInterval(()=>app.tick(),1000)
  inventory().catch(()=>notify('Browser storage unavailable'))
}
