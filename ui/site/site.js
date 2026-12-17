import {picker,images} from '../src/distro.js'
const dialog = document.querySelector('dialog')
const guest = dialog.querySelector('iframe')
const wordmark = document.querySelector('.workspace-brand')
wordmark.append(document.querySelector('.brand svg').cloneNode(true),'sparkvm')
const distro = document.querySelector('#distro')
const update = picker(distro,false,index=>guest.contentWindow.postMessage({switchTo:index},location.origin))
update(images[0].id)
const expand = document.querySelector('#expand-hero')
const hero = dialog.parentElement
const copy = hero.firstElementChild
const reduced = matchMedia('(prefers-reduced-motion: reduce)')
const timing = {duration:480, easing:'cubic-bezier(.22,.78,.2,1)'}
let motions = []
function settle() {
  motions.forEach(animation => animation.cancel())
  motions = []
}
window.addEventListener('resize',settle)
function animate(node,frames,options=timing) {
  motions.push(node.animate(frames,options))
}
function resize(change) {
  const before = dialog.getBoundingClientRect()
  const height = hero.getBoundingClientRect().height
  const modal = dialog.matches(':modal')
  const panel = guest.contentDocument.querySelector('.console')
  const oldPanel = panel?.getBoundingClientRect()
  settle()
  change()
  layout()
  if (reduced.matches) return
  const after = dialog.getBoundingClientRect()
  const managing = dialog.matches(':modal')
  const endHeight = hero.getBoundingClientRect().height
  const px = n => `${n}px`
  // Animate real edges, not scale: text stays at its native font size.
  const box = rect => ({left:px(rect.left),top:px(rect.top),width:px(rect.width),height:px(rect.height),
    position:'fixed',margin:'0',right:'auto',bottom:'auto',zIndex:5})
  animate(dialog,[box(before),box(after)])
  animate(hero,[{height:px(height)},{height:px(endHeight)}])
  if (modal === managing) {
    if (!hero.classList.contains('wide'))
      animate(copy,[{opacity:0,translate:'-22px 0'},{opacity:1,translate:'0 0'}],
        {...timing,delay:100,duration:350,fill:'backwards'})
    return
  }
  if (!panel) return
  // Keep management breakpoints stable while the outer frame opens.
  if (managing) {
    const size = {width:px(after.width),height:px(after.height-48)}
    animate(guest,[size,size])
    for (const el of guest.contentDocument.querySelectorAll('aside,header,.title,.metrics,.bar'))
      animate(el,[{opacity:0},{opacity:1}],{duration:230,delay:150,fill:'backwards'})
  } else {
    animate(document.body,[{opacity:1},{opacity:0}],{...timing,pseudoElement:'::after'})
  }
  const target = panel.getBoundingClientRect()
  animate(panel,[box(oldPanel),box(target)])
}
expand.onclick = () => {
  resize(()=>hero.classList.toggle('wide'))
  const wide = hero.classList.contains('wide')
  expand.setAttribute('aria-expanded', String(wide))
  expand.textContent = wide ? 'Collapse ↙' : 'Expand ↗'
  guest.contentDocument.querySelector('#panels > div:not([hidden]) textarea')?.focus()
}
if (location.origin !== 'http://127.0.0.1:8624') {
  const server = location.origin === 'https://sparkvm.up.railway.app' ? '' : `--server ${location.origin} `
  document.querySelector('#ssh-example').textContent = `sparkvm ssh ${server}<machine-id>`
}
function layout() {
  const expanded = dialog.matches(':modal')
  guest.contentDocument.body?.classList.toggle('hero', !expanded)
  if (expanded) guest.contentDocument.querySelector('#panels > div:not([hidden]) textarea')?.focus()
}
guest.addEventListener('load', layout)
window.addEventListener('message', event => {
  if (event.source !== guest.contentWindow || event.origin !== location.origin || !event.data?.status) return
  distro.disabled = false
  update(event.data.distro)
  const state = document.querySelector('#state')
  state.textContent = event.data.status
  state.className = event.data.status
})
for (const link of document.querySelectorAll('[data-boot]')) {
  link.onclick = event => {
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return
    event.preventDefault()
    resize(()=>{dialog.close(); dialog.showModal()})
  }
}
function minimize() {
  resize(()=>{dialog.close(); dialog.show()})
}
dialog.oncancel = e => { e.preventDefault(); minimize() }
document.querySelector('#minimize').onclick = minimize
for (const button of document.querySelectorAll('.cmd button')) {
  button.onclick = async () => {
    const code = button.previousElementSibling
    try {
      await navigator.clipboard.writeText(code.textContent)
      button.textContent = 'Copied!'
    } catch {
      const range = document.createRange()
      range.selectNodeContents(code)
      const selection = getSelection()
      selection.removeAllRanges()
      selection.addRange(range)
      button.textContent = 'Selected'
    }
    setTimeout(() => button.textContent = 'Copy', 1800)
  }
}
