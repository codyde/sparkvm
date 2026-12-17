import './distro.css'

export const images = [
  {id:'ubuntu24', name:'Ubuntu', version:'24.04 LTS', disk:'/ubuntu.ext4'},
  {id:'debian13', name:'Debian', version:'13', disk:'/spark.ext4'},
  {id:'alpine322', name:'Alpine', version:'3.22', disk:'/alpine.ext4'},
  {id:'archarm', name:'Arch', version:'Rolling', disk:'/arch.ext4'},
]
export const logo = image => `<img src="/${image.name.toLowerCase()}.svg" width="18" height="18" alt="">`

export function picker(button, create, choose) {
  const menu = document.createElement('div')
  menu.popover = 'auto'
  menu.className = 'distro-menu'
  menu.innerHTML = `<b>${create?'New machine':'Distribution'}</b>` + images.map(image =>
    `<button type="button">${logo(image)}${image.name}<small>${image.version}</small></button>`
  ).join('') + (create?'':'<div>Switching keeps your other VMs running.</div>')
  button.after(menu)
  button.popoverTargetElement = menu
  const options = [...menu.querySelectorAll('button')]
  options.forEach((el,index) => {
    el.onclick = () => {
      menu.hidePopover()
      choose(index)
    }
  })
  function place() {
    const box = button.getBoundingClientRect()
    menu.style.left = `${Math.max(6,Math.min(box.left,innerWidth-274))}px`
    menu.style.top = `${box.bottom+6}px`
  }
  menu.addEventListener('beforetoggle',place)
  window.addEventListener('resize',place)
  window.addEventListener('scroll',place,{passive:true})
  return id => {
    const image = images.find(i=>i.id===id)
    if (!image || create) return
    button.innerHTML = `${logo(image)}${image.name}<span>${image.version}</span><svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true"><path d="M3 6l5 5 5-5" fill="none" stroke="currentColor" stroke-width="1.6"/></svg>`
    options.forEach((option,i)=>option.setAttribute('aria-pressed',images[i]===image))
  }
}
