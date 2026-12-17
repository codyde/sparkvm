import {chromium} from 'playwright'
import assert from 'node:assert/strict'

const browser = await chromium.launch({executablePath:process.env.CHROMIUM})
const page = await browser.newPage()
const guest = page.frameLocator('iframe')
const active = guest.locator('#panels > div:not([hidden])')
const shell = async (command, result) => {
  await active.locator('.xterm').click()
  await page.keyboard.type(command)
  await page.keyboard.press('Enter')
  await active.locator('.xterm-rows').filter({hasText:result}).waitFor()
}
const ready = async name => {
  await page.locator('#distro').filter({hasText:name}).waitFor()
  await page.locator('#state.Running').waitFor({state:'attached',timeout:120000})
}
try {
  await page.goto(process.env.URL || 'http://127.0.0.1:8624')
  await ready('Ubuntu')
  await shell('echo 42 > /work/probe; . /etc/os-release; echo os:$ID','os:ubuntu')
  for (const name of ['Debian','Alpine','Arch','Ubuntu']) {
    await page.click('#distro')
    await page.locator('.distro-menu button').filter({hasText:name}).click()
    await ready(name)
    await shell('. /etc/os-release; echo os:$ID',`os:${name==='Arch'?'archarm':name.toLowerCase()}`)
    if (name==='Arch') await shell('pacman -Q bash','bash 5.')
  }
  await shell('echo kept:$(cat /work/probe)','kept:42')
  assert.equal(await guest.locator('[data-machine]').count(),4)
  await page.click('.toolbar [data-boot]')
  await guest.locator('[data-machine="4"]').click()
  await ready('Arch')
  await shell('echo 73 > /work/probe; echo ready:$((2+3))','ready:5')
  await guest.locator('#snapshot').click()
  await guest.locator('[data-load]').first().waitFor({timeout:90000})
  await guest.locator('#new').click()
  await guest.locator('.distro-menu button').filter({hasText:'Debian'}).click()
  await ready('Debian')
  await guest.locator('[data-load]').first().click()
  await ready('Arch')
  await shell('. /etc/os-release; echo restored:$ID:$(cat /work/probe)','restored:archarm:73')
  await guest.locator('#fork').click()
  await guest.locator('[data-machine="7"].selected').waitFor({timeout:90000})
  await ready('Arch')
  await shell('. /etc/os-release; echo fork:$ID:$(cat /work/probe)','fork:archarm:73')
  console.log('Verified distribution switching, VM continuity, new machine, snapshot restore and fork')
} finally {
  await browser.close()
}
