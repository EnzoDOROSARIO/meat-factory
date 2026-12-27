import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

const page = readFileSync(new URL('../src/page.blood', import.meta.url), 'utf8')
const loader = readFileSync(new URL('../web/loader.js', import.meta.url), 'utf8')

const sameNames = (label, declared, used) => {
  assert.ok(declared.size > 0, `no ${label} declared in src/page.blood`)
  assert.ok(used.size > 0, `no ${label} used in web/loader.js`)
  const missing = [...declared].filter(name => !used.has(name)).sort()
  const extra = [...used].filter(name => !declared.has(name)).sort()
  assert.ok(
    missing.length === 0 && extra.length === 0,
    `${label} differ: in src/page.blood but not web/loader.js: [${missing.join(', ')}]; in web/loader.js but not src/page.blood: [${extra.join(', ')}]`,
  )
}

test('extern service names match the imports web/loader.js returns', () => {
  const declared = new Set(
    [...page.matchAll(/=\s*"((?:gl_|page_)[a-z0-9_]*)"/g)].map(match => match[1]),
  )
  const makeImports = loader.slice(loader.indexOf('const makeImports'), loader.indexOf('const openOffice'))
  const used = new Set(
    [...makeImports.matchAll(/^\s*((?:gl_|page_)[a-z0-9_]+)\s*:/gm)].map(match => match[1]),
  )
  sameNames('imports', declared, used)
})

test('exported page functions match the exports web/loader.js calls', () => {
  const declared = new Set(
    [...page.matchAll(/@export\("(office_[a-z0-9_]+)"\)/g)].map(match => match[1]),
  )
  const used = new Set(
    [...loader.matchAll(/exports\.(office_[a-z0-9_]+)/g)].map(match => match[1]),
  )
  sameNames('exports', declared, used)
})
