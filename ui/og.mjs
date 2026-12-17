// Run from ui/ with `CHROMIUM=/usr/bin/chromium node og.mjs`.
import { chromium } from 'playwright'
import { readFileSync } from 'node:fs'

const brand = readFileSync('site/index.html', 'utf8').match(/<svg width="38"[\s\S]*?<\/svg>/)[0]
const valley = readFileSync('public/valley.svg', 'utf8')
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM })
try {
  const page = await browser.newPage({ viewport: { width: 1200, height: 630 } })
  await page.setContent(`<style>
    body{margin:60px;color:#1b1916;background:#ff5c23;font:28px Arial,sans-serif}
    header{display:flex;align-items:center;gap:12px;font:bold 50px Arial;letter-spacing:-3px}
    header svg{width:50px;height:56px}
    h1{font:94px/1 "Liberation Serif",serif;letter-spacing:-6px;margin:94px 0 58px -4px}
    p{line-height:1.35;letter-spacing:-.8px}
    article{position:absolute;width:492px;height:358px;top:154px;left:606px;transform:rotate(-5deg);
      border:5px solid;border-radius:22px;overflow:hidden;background:#fffbf1;box-shadow:0 8px #1b1916}
    article:first-of-type{transform:rotate(8deg);left:637px;top:86px;background:#ffc9a1}
    nav{display:flex;gap:9px;align-items:center;height:56px;border-bottom:4px solid;padding:0 18px;font:bold 18px monospace}
    i{width:14px;height:14px;border:3px solid;border-radius:50%;background:#ff5c23}
    span{margin:auto;padding-right:70px}
    main{background:#1b1916;color:#fff7e6;font:22px/1.5 monospace;padding:17px 24px;position:absolute;bottom:0;width:100%}
    b{color:#ff8956}em{background:#ff8956;display:inline-block;width:13px;height:22px;vertical-align:middle}
    section{height:165px;overflow:hidden}section svg{width:100%;margin-top:-88px}
  </style><header>${brand}sparkvm</header>
  <h1>Linux VMs<br>in your browser.</h1>
  <p>Boot Debian in a tab.<br>Fork a VM or connect over SSH.</p>
  ${['debian-01','debian-02'].map(name => `<article>
    <nav><i></i><i></i><i></i><span>${name}</span></nav>
    <section>${valley}</section>
    <main><b>root@${name}:~#</b> uname -sm<br>Linux aarch64<br><b>root@${name}:~#</b> <em></em></main>
  </article>`).join('')}`)
  await page.screenshot({ path: 'public/og.png' })
} finally {
  await browser.close()
}
