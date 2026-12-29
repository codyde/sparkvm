import {chromium} from 'playwright'
import assert from 'node:assert/strict'

// These tests read the terminal through its DOM renderer, so keep WebGL off.
const browser = await chromium.launch({executablePath:process.env.CHROMIUM,args:['--disable-3d-apis']})
const page = await browser.newPage()
const guest = page.frameLocator('iframe')
const terminal = guest.locator('.xterm-rows')
const command = async text => {
  await guest.locator('.xterm').click()
  await page.keyboard.type(text)
  await page.keyboard.press('Enter')
}
try {
  await page.goto(process.env.URL || 'http://127.0.0.1:8624')
  await page.waitForSelector('#state.Running',{timeout:120000})
  await command('echo $$ >/work/pid; getconf GNU_LIBC_VERSION')
  await terminal.filter({hasText:'glibc 2.'}).waitFor()
  const before = await page.locator('iframe').boundingBox()
  await page.click('#expand-hero')
  await page.locator('dialog').evaluate(el=>Promise.all(el.getAnimations().map(a=>a.finished)))
  assert((await page.locator('iframe').boundingBox()).width > before.width)
  assert(await guest.locator('#ssh').isHidden())
  await page.click('.toolbar [data-boot]')
  await guest.locator('#ssh').waitFor()
  await command('test $$ = $(cat /work/pid) && echo same-$((6*7))')
  await terminal.filter({hasText:'same-42'}).waitFor()
  await page.click('#minimize')
  await page.click('#expand-hero')
  await page.setViewportSize({width:390,height:844})
  await command('echo mobile-$((6*8))')
  await terminal.filter({hasText:'mobile-48'}).waitFor()
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
  console.log('Hero auto-boot, glibc, expansion, shell continuity and mobile input passed')
} catch(error) {
  console.log((await guest.locator('body').innerText()).slice(-900))
  throw error
} finally {
  await browser.close()
}
