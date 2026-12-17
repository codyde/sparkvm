const dialog = document.querySelector('dialog')
const guest = dialog.querySelector('iframe')
if (location.origin !== 'http://127.0.0.1:8624') {
  const server = location.origin === 'https://sparkvm.up.railway.app' ? '' : `--server ${location.origin} `
  document.querySelector('#ssh-example').textContent = `sparkvm ssh ${server}<machine-id>`
}
const path = import.meta.env.DEV || location.pathname.startsWith('/site/') ? '/' : '/play/'
for (const link of document.querySelectorAll('[data-boot]')) {
  link.href = path
  link.onclick = event => {
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return
    event.preventDefault()
    const firstBoot = !guest.hasAttribute('src')
    dialog.showModal()
    if (firstBoot) {
      guest.src = path
      for (const action of document.querySelectorAll('.button[data-boot]')) {
        action.innerHTML = 'Open terminal <span>↗</span>'
      }
      document.querySelector('#start [data-boot]').textContent = 'Open the terminal'
    } else guest.contentWindow.focus()
  }
}
document.querySelector('#guide').onclick = () => dialog.close()
document.querySelector('#minimize').onclick = () => dialog.close()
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
