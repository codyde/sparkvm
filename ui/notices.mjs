import {readFileSync, writeFileSync} from 'node:fs'

const read = file => readFileSync(file, 'utf8').trim()
const sections = ['../NOTICE', '../THIRD_PARTY.md', '../LICENSE'].map(read)
const {packages} = JSON.parse(read('package-lock.json'))
for (const [dir, info] of Object.entries(packages)) {
  if (!dir || info.dev) continue
  const name = dir.slice('node_modules/'.length)
  const header = `${name} ${info.version} — ${info.license}`
  let text
  if (name === 'unkernel') {
    text = ['LICENSE-MIT', 'THIRD-PARTY.md', 'LICENSE']
      .map(file => `${file}\n\n${read(`${dir}/${file}`)}`).join('\n\n')
  } else if (name === '@xterm/addon-serialize') {
    // This package has an MIT source header but no standalone license file.
    const credit = read(`${dir}/src/SerializeAddon.ts`).match(/Copyright[^\n]+/)[0]
    text = credit + '\n\n' + read('node_modules/@xterm/xterm/LICENSE')
  } else {
    text = read(`${dir}/${name === 'idb-keyval' ? 'LICENCE' : 'LICENSE'}`)
  }
  sections.push(header + '\n\n' + text)
}
sections.push(read('../third_party/licenses/rust-dependencies.txt'))
writeFileSync('dist/licenses.txt', sections.join('\n\n' + '='.repeat(76) + '\n\n') + '\n')
