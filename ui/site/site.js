import {picker,images} from '../src/distro.js'
const dialog = document.querySelector('dialog')
const guest = dialog.querySelector('iframe')
const distro = document.querySelector('#distro')
const update = picker(distro,false,index=>guest.contentWindow.postMessage({switchTo:index},location.origin))
update(images[0].id)
const expand = document.querySelector('#expand-hero')
expand.onclick = () => {
  const wide = dialog.parentElement.classList.toggle('wide')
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
    dialog.close()
    dialog.showModal()
    layout()
  }
}
function minimize() {
  dialog.close()
  dialog.show()
  layout()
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
