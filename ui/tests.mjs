import {chromium} from 'playwright'
import {execFile} from 'node:child_process'
import {mkdtempSync,rmSync} from 'node:fs'
import {promisify} from 'node:util'
import {tmpdir} from 'node:os'
import assert from 'node:assert/strict'

const home = mkdtempSync(`${tmpdir()}/sparkvm-test-`)
const stranger = mkdtempSync(`${tmpdir()}/sparkvm-other-`)
// These tests read the terminal through its DOM renderer, so keep WebGL off.
const browser=await chromium.launch({executablePath:process.env.CHROMIUM,args:['--disable-3d-apis']})
const page=await browser.newPage()
page.on('pageerror',console.error)
const host=process.env.URL || 'http://127.0.0.1:8624'
const shell=(args,dir=home)=>promisify(execFile)(process.env.SPARKVM_BIN || '../target/release/sparkvm',args,
  {env:{...process.env,HOME:dir},timeout:45000})
try {
  await page.goto(`${host}/play/`)
  if (process.env.TEST_ARCH) {
    await page.click('#new')
    await page.locator('.distro-menu button').filter({hasText:'Arch'}).click()
  }
  await page.waitForSelector('#status.Running',{timeout:120000})
  await page.click('#ssh')
  await page.waitForSelector('#agent:visible')
  const [bin,...args]=(await page.innerText('#agent code')).split(' ')
  assert.equal(bin,'sparkvm')
  if (host === 'https://sparkvm.up.railway.app') assert.equal(args.length,2)
  const child=shell([...args,`uname -m; python3 -c 'print(6*7)' >/work/answer; cat /work/answer`])
  await Promise.race([child,page.waitForSelector('dialog[open]')])
  const hash=(await page.innerText('dialog p')).split('SHA256:')[1]
  await page.click('dialog [value=ok]')
  const {stdout,stderr}=await child
  assert(stderr.includes(hash))
  assert.match(stdout,/aarch64\s+42/)
  console.log('Verified guest SSH, client fingerprint and ARM64 Python')
  if (process.env.TEST_ARCH) {
    const arch=await shell([...args,'set -e; . /etc/os-release; test "$ID" = archarm; pacman -S --noconfirm tree; tree --version'])
    assert.match(arch.stdout,/tree v/)
    console.log('Verified Arch Linux ARM and signed package installation')
  }
  if (process.env.TEST_NET) {
    const net=await shell([...args,`set -e
      python3 -c 'import socket,ipaddress; ip=socket.gethostbyname("example.com"); print(ip); assert ipaddress.ip_address(ip).is_global'
      curl -fsS --max-time 12 http://example.com/ -o /tmp/http
      curl -fsS --max-time 12 https://example.com/ -o /tmp/https
      grep -q 'Example Domain' /tmp/https
      test -s /tmp/http`])
    console.log('Verified public DNS, HTTP and HTTPS:',net.stdout.trim())
  }
  await assert.rejects(shell([...args,'pwd'],stranger),/declined/)
  console.log('Verified a different key cannot reuse approval')
  await page.locator('.xterm:visible').click()
  await page.keyboard.type('echo guest-$(cat /work/answer)')
  await page.keyboard.press('Enter')
  await page.locator('.xterm-rows').filter({hasText:'guest-42'}).waitFor()
  const again=await shell([...args,'pwd'])
  assert.equal(again.stdout.trim(),'/root')
  if (host === 'http://127.0.0.1:8624') {
    const shorthand=shell(['ssh'])
    shorthand.child.stdin.end('uname -m\nexit\n')
    assert.match((await shorthand).stdout,/aarch64/)
  }
  console.log('Verified browser file visibility and reconnect')
  await page.click('#ssh')
  await page.waitForSelector('#agent',{state:'hidden'})
  await assert.rejects(shell([...args,'pwd']),/No matching VM/)
  console.log('Verified disconnect')
} catch(e) {
  console.log((await page.innerText('body')).slice(-1200))
  throw e
} finally {
  await browser.close()
  rmSync(home,{recursive:true,force:true})
  rmSync(stranger,{recursive:true,force:true})
}
