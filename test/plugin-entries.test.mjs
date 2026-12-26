import assert from 'node:assert/strict'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = dirname(dirname(fileURLToPath(import.meta.url)))

const findNotrecode = () => {
  const candidates = [process.env.NOTRECODE_SOURCE]
  for (let dir = root; ; dir = dirname(dir)) {
    candidates.push(join(dir, 'NOTREcode'), join(dir, '..', 'NOTREcode'))
    if (dirname(dir) === dir) break
  }
  for (const candidate of candidates) {
    if (
      candidate &&
      existsSync(join(candidate, 'packages/runtime-contracts/src/ui-contribution.ts')) &&
      existsSync(join(candidate, 'node_modules/effect/dist/index.js'))
    ) {
      return candidate
    }
  }
  return undefined
}

const notrecode = findNotrecode()
const skip = notrecode === undefined
  ? 'NOTREcode packages are not here: @notrecode/runtime-contracts/ui-contribution cannot be loaded'
  : false

test('every UI entry the plugin declares passes NOTREcode schema', { skip }, async t => {
  const temp = mkdtempSync(join(tmpdir(), 'meat-factory-plugin-'))
  t.after(() => rmSync(temp, { recursive: true, force: true }))
  process.env.NOTRECODE_HOME = join(temp, 'home')
  mkdirSync(join(temp, 'node_modules/@notrecode'), { recursive: true })
  symlinkSync(join(notrecode, 'packages/kernel'), join(temp, 'node_modules/@notrecode/kernel'))
  symlinkSync(join(notrecode, 'packages/runtime-contracts'), join(temp, 'node_modules/@notrecode/runtime-contracts'))
  symlinkSync(join(notrecode, 'node_modules/effect'), join(temp, 'node_modules/effect'))
  for (const file of readdirSync(join(root, 'plugin'))) {
    if (file.endsWith('.ts')) cpSync(join(root, 'plugin', file), join(temp, file))
  }
  const pluginFile = join(temp, 'meat-factory.plugin.ts')
  const plugin = (await import(pathToFileURL(pluginFile).href)).default
  const effect = await import(pathToFileURL(join(notrecode, 'node_modules/effect/dist/index.js')).href)
  const { UiContribution } = await import(
    pathToFileURL(join(notrecode, 'packages/runtime-contracts/src/ui-contribution.ts')).href
  )
  const contributions = await effect.Effect.runPromise(effect.Effect.scoped(plugin.setup))
  const declared = contributions.filter(contribution => contribution.only === 'ui.contributions')
  assert.ok(declared.length > 0)
  const entries = []
  for (const contribution of declared) {
    const sent = await effect.Effect.runPromise(contribution.build({}).map([], {}))
    entries.push(...sent)
  }
  assert.ok(entries.length > 0)
  assert.deepStrictEqual(
    entries.map(entry => entry._tag).sort(),
    ['PanelKind', 'SettingsSection'],
  )
  const settings = entries.find(entry => entry._tag === 'SettingsSection')
  assert.deepStrictEqual(
    [settings.title, settings.group, settings.source],
    ['Meat factory', 'plugins', { _tag: 'Module', path: 'ui/settings.js' }],
  )
  for (const entry of entries) {
    effect.Schema.decodeUnknownSync(UiContribution)(entry)
  }
})
