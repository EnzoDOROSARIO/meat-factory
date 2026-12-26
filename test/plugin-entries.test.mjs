import assert from 'node:assert/strict'
import { join } from 'node:path'
import { test } from 'node:test'
import { pathToFileURL } from 'node:url'
import { effect, loadPlugin, notrecode, skip } from './support.mjs'

test('every UI entry the plugin declares passes NOTREcode schema', { skip }, async t => {
  const loaded = await loadPlugin('plugin-entries')
  t.after(loaded.cleanup)
  const { UiContribution } = await import(
    pathToFileURL(join(notrecode, 'packages/runtime-contracts/src/ui-contribution.ts')).href
  )
  const contributions = await effect.Effect.runPromise(effect.Effect.scoped(loaded.plugin.setup))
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
    [settings.title, settings.group, settings.description, settings.source],
    ['Meat factory', 'plugins', 'Options of the office.', { _tag: 'Module', path: 'ui/settings.js' }],
  )
  for (const entry of entries) {
    effect.Schema.decodeUnknownSync(UiContribution)(entry)
  }
})
