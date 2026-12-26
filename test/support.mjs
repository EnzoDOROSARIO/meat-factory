import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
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

export const notrecode = findNotrecode()
export const skip = notrecode === undefined
  ? 'NOTREcode packages are not here: @notrecode/runtime-contracts/ui-contribution cannot be loaded'
  : false

const modules = notrecode === undefined ? undefined : await (async () => {
  const kernelRequire = createRequire(join(notrecode, 'packages/kernel/package.json'))
  const fromFile = path => import(pathToFileURL(path).href)
  const effect = await fromFile(kernelRequire.resolve('effect'))
  const NodeServices = await fromFile(kernelRequire.resolve('@effect/platform-node/NodeServices'))
  const { makeKernel } = await fromFile(join(notrecode, 'packages/kernel/src/kernel.ts'))
  const { defineOperation } = await fromFile(join(notrecode, 'packages/kernel/src/operation.ts'))
  const { definePlugin } = await fromFile(join(notrecode, 'packages/kernel/src/plugin.ts'))
  const { contribute } = await fromFile(join(notrecode, 'packages/kernel/src/contribution.ts'))
  const { withInvocation } = await fromFile(join(notrecode, 'packages/kernel/src/invocation.ts'))
  const { RuntimeConfig } = await fromFile(join(notrecode, 'packages/runtime-contracts/src/services.ts'))
  return { fromFile, effect, Effect: effect.Effect, Layer: effect.Layer, Schema: effect.Schema, NodeServices, makeKernel, defineOperation, definePlugin, contribute, withInvocation, RuntimeConfig }
})()

const { fromFile, effect, Effect, Layer, Schema, NodeServices, makeKernel, defineOperation, definePlugin, contribute, withInvocation, RuntimeConfig } = modules ?? {}
export { effect, Effect, makeKernel }
export const withInvocationOf = withInvocation

const setupLinks = temp => {
  mkdirSync(join(temp, 'node_modules/@notrecode'), { recursive: true })
  symlinkSync(join(notrecode, 'packages/kernel'), join(temp, 'node_modules/@notrecode/kernel'))
  symlinkSync(join(notrecode, 'packages/runtime-contracts'), join(temp, 'node_modules/@notrecode/runtime-contracts'))
  symlinkSync(join(notrecode, 'node_modules/effect'), join(temp, 'node_modules/effect'))
}

export const loadPlugin = async (label = 'plugin') => {
  if (notrecode === undefined) throw new Error(skip)
  const temp = mkdtempSync(join(tmpdir(), `meat-factory-${label}-`))
  setupLinks(temp)
  for (const file of readdirSync(join(root, 'plugin'))) {
    if (file.endsWith('.ts')) cpSync(join(root, 'plugin', file), join(temp, file))
  }
  const module = await fromFile(join(temp, 'meat-factory.plugin.ts'))
  return { plugin: module.default, module, temp, cleanup: () => rmSync(temp, { recursive: true, force: true }) }
}

export const makeBoard = (options = {}) => {
  const calls = []
  const columns = options.columns ?? [
    { id: 'backlog', category: 'backlog' },
    { id: 'todo', category: 'todo' },
    { id: 'doing', category: 'doing' },
    { id: 'review', category: 'review' },
    { id: 'done', category: 'done' },
    { id: 'dropped', category: 'dropped' },
  ]
  let items = (options.items ?? []).map(item => ({ ...item }))
  let failList = false
  let listDelay = 0

  const BoardError = Schema.TaggedError()('BoardError', { message: Schema.String })
  const list = defineOperation({
    id: 'backlog.list',
    kind: 'query',
    input: Schema.Struct({ status: Schema.optionalKey(Schema.Array(Schema.String)), limit: Schema.optionalKey(Schema.Number) }),
    output: Schema.Struct({
      columns: Schema.Array(Schema.Struct({ id: Schema.String, category: Schema.String })),
      items: Schema.Array(Schema.Struct({ id: Schema.String, status: Schema.String })),
    }),
    error: BoardError,
  })
  const create = defineOperation({
    id: 'backlog.create',
    kind: 'mutation',
    input: Schema.Struct({ id: Schema.String, status: Schema.String }),
    output: Schema.Struct({ id: Schema.String }),
  })
  const move = defineOperation({
    id: 'backlog.move',
    kind: 'mutation',
    input: Schema.Struct({ id: Schema.String, status: Schema.String, fail: Schema.optionalKey(Schema.Boolean) }),
    output: Schema.Struct({ id: Schema.String, status: Schema.String }),
    error: BoardError,
  })
  const suggestTitle = defineOperation({
    id: 'backlog.suggestTitle',
    kind: 'mutation',
    input: Schema.Struct({ id: Schema.String }),
    output: Schema.Struct({ title: Schema.String }),
  })

  const board = definePlugin({
    id: 'board',
    version: '1.0.0',
    operations: [list, create, move, suggestTitle],
    setup: effect.Effect.succeed([
      contribute(list).impl({
        name: 'list',
        run: input => {
          calls.push(input)
          const filtered = input.status === undefined ? items : items.filter(item => input.status.includes(item.status))
          const result = { columns: columns.map(column => ({ ...column })), items: filtered.slice(0, input.limit ?? 1000).map(item => ({ ...item })) }
          const done = failList ? effect.Effect.fail(new BoardError({ message: 'the board could not be read' })) : effect.Effect.succeed(result)
          const delay = listDelay === 0 ? effect.Effect.void : effect.Effect.sleep(`${listDelay} millis`)
          return delay.pipe(effect.Effect.andThen(done))
        },
      }),
      contribute(create).impl({
        name: 'create',
        run: input => effect.Effect.sync(() => {
          items.push({ id: input.id, status: input.status })
          return { id: input.id }
        }),
      }),
      contribute(move).impl({
        name: 'move',
        run: input =>
          input.fail === true
            ? effect.Effect.fail(new BoardError({ message: 'the move was refused' }))
            : effect.Effect.sync(() => {
                items = items.map(item => (item.id === input.id ? { ...item, status: input.status } : item))
                return { id: input.id, status: input.status }
              }),
      }),
      contribute(suggestTitle).impl({
        name: 'suggest',
        run: () => effect.Effect.succeed({ title: 'A suggested title' }),
      }),
    ]),
  })

  return {
    plugin: board,
    calls,
    setListFails: value => {
      failList = value
    },
    setListDelay: value => {
      listDelay = value
    },
  }
}

export const provideFor = (temp, dataDir) =>
  Layer.mergeAll(
    NodeServices.layer,
    Layer.succeed(RuntimeConfig, {
      home: temp,
      project: null,
      participant: { id: 'local', kind: 'human' },
      dataDir,
      sqlite: join(dataDir, 'notrecode.sqlite'),
      approvals: { mode: 'ask' },
    }),
  )

export const tempDir = (prefix = 'meat-factory-') => mkdtempSync(join(tmpdir(), prefix))
