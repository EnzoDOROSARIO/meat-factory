/**
 * Builds `plugin/ui/office.js`, the one file NOTREcode loads into its page: `src/` compiled to WebAssembly,
 * the characters' textures and the furniture, carried in base64 because the page may only load a plugin's `.js`,
 * followed by `web/loader.js`, and copies the settings page module `web/settings.js` to `plugin/ui/settings.js`.
 */
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, parse } from 'node:path'

const root = join(import.meta.dirname, '..')
const wasm = join(root, 'build/office.wasm')

const has = (command: string) => spawnSync('which', [command]).status === 0

mkdirSync(join(root, 'build'), { recursive: true })
mkdirSync(join(root, 'plugin/ui'), { recursive: true })

execFileSync(
  has('blood') ? 'blood' : join(homedir(), '.blood/bin/blood'),
  ['build', 'meat_factory', '--emit', 'cdylib', '--target', 'wasm32-unknown-unknown', '-o', wasm],
  {
    cwd: root,
    stdio: 'inherit',
    env: { ...process.env, BLOOD_WASM_LD: join(root, 'scripts/wasm-ld') },
  },
)
const base64 = (path: string) => readFileSync(path).toString('base64')
const textures = join(root, 'assets/blocky-characters')
const characters = readdirSync(textures).filter(file => file.endsWith('.png')).sort()
const models = join(root, 'assets/furniture-kit')
const furniture = readdirSync(models).filter(file => file.endsWith('.glb'))

writeFileSync(
  join(root, 'plugin/ui/office.js'),
  [
    `const officeWasm = '${base64(wasm)}'`,
    `const characterTextures = ${JSON.stringify(characters.map(file => base64(join(textures, file))))}`,
    `const furnitureModels = ${JSON.stringify(Object.fromEntries(furniture.map(file => [parse(file).name, base64(join(models, file))])))}`,
    readFileSync(join(root, 'web/loader.js'), 'utf8'),
  ].join('\n'),
)
writeFileSync(join(root, 'plugin/ui/settings.js'), readFileSync(join(root, 'web/settings.js'), 'utf8'))
