import assert from 'node:assert/strict'
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import {
  Effect,
  effect,
  makeBoard,
  makeKernel,
  loadPlugin,
  provideFor,
  skip,
  tempDir,
  withInvocationOf,
} from './support.mjs'

const agent = (thread = 'thread-a') => ({ participant: { id: 'agent:coder', kind: 'agent' }, scope: { thread }, correlationId: 'c' })
const person = (thread = 'thread-a') => ({ participant: { id: 'local', kind: 'human' }, scope: { thread }, correlationId: 'c' })
const mcp = (thread = 'thread-m') => ({ participant: { id: 'mcp:editor', kind: 'mcp' }, scope: { thread }, correlationId: 'c' })

const withKernel = async (t, options, body) => {
  const temp = tempDir()
  t.after(() => rmSync(temp, { recursive: true, force: true }))
  const dataDir = options.dataDir ?? join(temp, 'data')
  const loaded = await loadPlugin()
  t.after(loaded.cleanup)
  const board = options.noBoard ? undefined : makeBoard(options.board)
  const program = Effect.gen(function* () {
    const kernel = yield* makeKernel(board ? [board.plugin, loaded.plugin] : [loaded.plugin])
    yield* body({ kernel, board, loaded, dataDir, temp })
  })
  await Effect.runPromise(Effect.scoped(program).pipe(Effect.provide(provideFor(temp, dataDir))))
}

const call = (kernel, id, input, inv) => {
  const effect = kernel.invokeEncoded(id, input)
  return inv === undefined ? effect : withInvocationOf(inv)(effect)
}

const optionsOf = (kernel) => call(kernel, 'meat-factory.options', {})
const boardOf = (kernel) => call(kernel, 'meat-factory.board', {})
const setOption = (kernel, whiteboard) => call(kernel, 'meat-factory.setOptions', { whiteboard })
const settle = () => Effect.sleep('25 millis')

const columns = [
  { id: 'ideas', category: 'backlog' },
  { id: 'todo-a', category: 'todo' },
  { id: 'todo-b', category: 'todo' },
  { id: 'doing', category: 'doing' },
  { id: 'review', category: 'review' },
  { id: 'done-a', category: 'done' },
  { id: 'done-b', category: 'done' },
  { id: 'dust', category: 'dropped' },
]

const items = [
  { id: 'c1', status: 'ideas' },
  { id: 'c2', status: 'todo-a' },
  { id: 'c3', status: 'todo-a' },
  { id: 'c4', status: 'todo-b' },
  { id: 'c5', status: 'doing' },
  { id: 'c6', status: 'review' },
  { id: 'c7', status: 'done-a' },
  { id: 'c8', status: 'done-b' },
  { id: 'c9', status: 'done-b' },
  { id: 'c10', status: 'dust' },
  { id: 'c11', status: 'dust' },
]

test('option off reads nothing from the Board and answers empty', { skip }, async (t) => {
  await withKernel(t, { board: { columns, items } }, function* ({ kernel, board }) {
    const answer = yield* boardOf(kernel)
    assert.deepStrictEqual(answer, { columns: [], visits: [] })
    assert.deepStrictEqual(board.calls, [])
    const options = yield* optionsOf(kernel)
    assert.deepStrictEqual(options, { whiteboard: false, boardOn: true })
  })
})

test('Board plugin absent answers empty without an error, and refuses turning the option on', { skip }, async (t) => {
  await withKernel(t, { noBoard: true }, function* ({ kernel, loaded }) {
    const options = yield* optionsOf(kernel)
    assert.deepStrictEqual(options, { whiteboard: false, boardOn: false })
    assert.deepStrictEqual(yield* boardOf(kernel), { columns: [], visits: [] })
    const set = loaded.module.operations.find(operation => operation.id === 'meat-factory.setOptions')
    const refused = yield* kernel.invoke(set, { whiteboard: true }).pipe(Effect.flip)
    assert.strictEqual(refused._tag, 'BoardOff')
    assert.deepStrictEqual(yield* optionsOf(kernel), { whiteboard: false, boardOn: false })
  })
})

test('counting adds columns of one category, keeps the order and leaves dropped out', { skip }, async (t) => {
  await withKernel(t, { board: { columns, items } }, function* ({ kernel, board }) {
    yield* setOption(kernel, true)
    const answer = yield* boardOf(kernel)
    assert.deepStrictEqual(answer.columns, [
      { category: 'backlog', cards: 1 },
      { category: 'todo', cards: 3 },
      { category: 'doing', cards: 1 },
      { category: 'review', cards: 1 },
      { category: 'done', cards: 3 },
    ])
    assert.strictEqual(board.calls.length, 1)
  })
})

test('many questions within 10 s cause one read, also when asked at the same time', { skip }, async (t) => {
  await withKernel(t, { board: { columns, items } }, function* ({ kernel, board }) {
    yield* setOption(kernel, true)
    board.setListDelay(80)
    const answers = yield* Effect.all(Array.from({ length: 6 }, () => boardOf(kernel)), { concurrency: 'unbounded' })
    for (const answer of answers) {
      assert.deepStrictEqual(answer.columns, [
        { category: 'backlog', cards: 1 },
        { category: 'todo', cards: 3 },
        { category: 'doing', cards: 1 },
        { category: 'review', cards: 1 },
        { category: 'done', cards: 3 },
      ])
    }
    assert.strictEqual(board.calls.length, 1)
    yield* boardOf(kernel)
    assert.strictEqual(board.calls.length, 1)
  })
})

test('a change is seen by the next question', { skip }, async (t) => {
  await withKernel(t, { board: { columns, items } }, function* ({ kernel, board }) {
    yield* setOption(kernel, true)
    assert.strictEqual((yield* boardOf(kernel)).columns.find(column => column.category === 'todo').cards, 3)
    yield* call(kernel, 'backlog.create', { id: 'c12', status: 'todo-b' }, agent())
    yield* settle()
    const after = yield* boardOf(kernel)
    assert.strictEqual(after.columns.find(column => column.category === 'todo').cards, 4)
    assert.strictEqual(board.calls.length, 2)
  })
})

test('a change during a read causes a second read', { skip }, async (t) => {
  await withKernel(t, { board: { columns, items } }, function* ({ kernel, board }) {
    yield* setOption(kernel, true)
    board.setListDelay(150)
    const [first] = yield* Effect.all(
      [
        boardOf(kernel),
        Effect.sleep('40 millis').pipe(Effect.andThen(call(kernel, 'backlog.create', { id: 'c12', status: 'todo-b' }, person()))),
      ],
      { concurrency: 'unbounded' },
    )
    assert.strictEqual(first.columns.find(column => column.category === 'todo').cards, 3)
    yield* settle()
    board.setListDelay(0)
    const after = yield* boardOf(kernel)
    assert.strictEqual(after.columns.find(column => column.category === 'todo').cards, 4)
    assert.strictEqual(board.calls.length, 2)
  })
})

test('a read interrupted by a timeout keeps its change dirty', { skip }, async (t) => {
  await withKernel(t, { board: { columns, items } }, function* ({ kernel, board }) {
    yield* setOption(kernel, true)
    yield* boardOf(kernel)
    yield* call(kernel, 'backlog.create', { id: 'c12', status: 'todo-b' }, person())
    yield* settle()
    board.setListDelay(300)
    const interrupted = yield* boardOf(kernel).pipe(Effect.timeoutOption('50 millis'))
    assert.strictEqual(effect.Option.isNone(interrupted), true)
    board.setListDelay(0)
    const after = yield* boardOf(kernel)
    assert.strictEqual(after.columns.find(column => column.category === 'todo').cards, 4)
    assert.strictEqual(board.calls.length, 3)
  })
})

test('an agent or mcp change records one visit with its thread, and other calls record none', { skip }, async (t) => {
  await withKernel(t, { board: { columns, items } }, function* ({ kernel }) {
    yield* setOption(kernel, true)
    yield* call(kernel, 'backlog.create', { id: 'c12', status: 'todo-a' }, agent('thread-a'))
    yield* settle()
    let visits = (yield* boardOf(kernel)).visits
    assert.strictEqual(visits.length, 1)
    assert.strictEqual(visits[0].thread, 'thread-a')
    assert.strictEqual(typeof visits[0].at, 'number')
    const firstChange = visits[0].change
    assert.ok(firstChange > 1_700_000_000_000, 'the counter starts from the time in ms')

    yield* call(kernel, 'backlog.move', { id: 'c12', status: 'doing' }, person())
    yield* settle()
    assert.strictEqual((yield* boardOf(kernel)).visits.length, 1)

    yield* call(kernel, 'backlog.move', { id: 'c12', status: 'review' }, agent(''))
    yield* call(kernel, 'backlog.create', { id: 'c13', status: 'todo-a' }, { participant: { id: 'claude', kind: 'agent' }, scope: {}, correlationId: 'c' })
    yield* settle()
    assert.strictEqual((yield* boardOf(kernel)).visits.length, 1)

    const failed = yield* call(kernel, 'backlog.move', { id: 'c12', status: 'done-a', fail: true }, agent('thread-a')).pipe(Effect.exit)
    assert.strictEqual(failed._tag, 'Failure')
    yield* settle()
    assert.strictEqual((yield* boardOf(kernel)).visits.length, 1)

    yield* call(kernel, 'backlog.suggestTitle', { id: 'c12' }, agent('thread-a'))
    yield* settle()
    assert.strictEqual((yield* boardOf(kernel)).visits.length, 1)

    yield* call(kernel, 'backlog.move', { id: 'c12', status: 'doing' }, mcp('thread-m'))
    yield* settle()
    visits = (yield* boardOf(kernel)).visits
    assert.strictEqual(visits.length, 2)
    assert.strictEqual(visits[1].thread, 'thread-m')
    assert.strictEqual(visits[1].change, firstChange + 1)
  })
})

test('option off records no visit and turning it on starts empty', { skip }, async (t) => {
  await withKernel(t, { board: { columns, items } }, function* ({ kernel }) {
    yield* call(kernel, 'backlog.create', { id: 'c12', status: 'todo-a' }, agent('thread-a'))
    yield* settle()
    yield* setOption(kernel, true)
    const answer = yield* boardOf(kernel)
    assert.deepStrictEqual(answer.visits, [])
    assert.strictEqual(answer.columns.find(column => column.category === 'todo').cards, 4)
  })
})

test('a failed Board read with nothing known fails the operation and backs off until a change arrives', { skip }, async (t) => {
  await withKernel(t, { board: { columns, items } }, function* ({ kernel, board, loaded }) {
    yield* setOption(kernel, true)
    board.setListFails(true)
    const boardOp = loaded.module.operations.find(operation => operation.id === 'meat-factory.board')
    const failed = yield* kernel.invoke(boardOp, {}).pipe(Effect.flip)
    assert.strictEqual(failed._tag, 'BoardReadFailed')
    assert.strictEqual(board.calls.length, 1)
    const again = yield* kernel.invoke(boardOp, {}).pipe(Effect.flip)
    assert.strictEqual(again._tag, 'BoardReadFailed')
    assert.strictEqual(board.calls.length, 1)
    board.setListFails(false)
    yield* call(kernel, 'backlog.create', { id: 'c12', status: 'todo-a' }, person())
    yield* settle()
    const answer = yield* boardOf(kernel)
    assert.strictEqual(answer.columns.find(column => column.category === 'todo').cards, 4)
    assert.strictEqual(board.calls.length, 2)
  })
})

test('a failed Board read with known numbers answers them and backs off', { skip }, async (t) => {
  await withKernel(t, { board: { columns, items } }, function* ({ kernel, board }) {
    yield* setOption(kernel, true)
    const known = yield* boardOf(kernel)
    board.setListFails(true)
    yield* call(kernel, 'backlog.create', { id: 'c12', status: 'todo-a' }, person())
    yield* settle()
    const fallback = yield* boardOf(kernel)
    assert.deepStrictEqual(fallback.columns, known.columns)
    assert.strictEqual(board.calls.length, 2)
    const again = yield* boardOf(kernel)
    assert.deepStrictEqual(again.columns, known.columns)
    assert.strictEqual(board.calls.length, 2)
  })
})

test('a slow Board read answers empty when the option is turned off meanwhile', { skip }, async (t) => {
  await withKernel(t, { board: { columns, items } }, function* ({ kernel, board }) {
    yield* setOption(kernel, true)
    board.setListDelay(200)
    const [answer] = yield* Effect.all(
      [
        boardOf(kernel),
        Effect.sleep('50 millis').pipe(Effect.andThen(setOption(kernel, false))),
      ],
      { concurrency: 'unbounded' },
    )
    assert.deepStrictEqual(answer, { columns: [], visits: [] })
    assert.strictEqual((yield* optionsOf(kernel)).whiteboard, false)
  })
})

test('a slow Board times out after one second, answers known numbers and backs off until a change', { skip }, async (t) => {
  await withKernel(t, { board: { columns, items } }, function* ({ kernel, board }) {
    yield* setOption(kernel, true)
    const known = yield* boardOf(kernel)
    assert.strictEqual(board.calls.length, 1)
    board.setListDelay(1500)
    yield* call(kernel, 'backlog.create', { id: 'c12', status: 'todo-b' }, person())
    yield* settle()
    const started = Date.now()
    const slow = yield* boardOf(kernel)
    assert.ok(Date.now() - started >= 900)
    assert.deepStrictEqual(slow.columns, known.columns)
    assert.strictEqual(board.calls.length, 2)
    const retryStarted = Date.now()
    const cachedAgain = yield* boardOf(kernel)
    assert.ok(Date.now() - retryStarted < 500)
    assert.deepStrictEqual(cachedAgain.columns, known.columns)
    assert.strictEqual(board.calls.length, 2)
    board.setListDelay(0)
    yield* call(kernel, 'backlog.create', { id: 'c13', status: 'todo-b' }, person())
    yield* settle()
    const after = yield* boardOf(kernel)
    assert.strictEqual(after.columns.find(column => column.category === 'todo').cards, 5)
    assert.strictEqual(board.calls.length, 3)
  })
})

test('a slow Board with nothing known fails and backs off until a change', { skip }, async (t) => {
  await withKernel(t, { board: { columns, items } }, function* ({ kernel, board, loaded }) {
    yield* setOption(kernel, true)
    board.setListDelay(1500)
    const boardOp = loaded.module.operations.find(operation => operation.id === 'meat-factory.board')
    const started = Date.now()
    const failed = yield* kernel.invoke(boardOp, {}).pipe(Effect.flip)
    assert.ok(Date.now() - started >= 900)
    assert.strictEqual(failed._tag, 'BoardReadFailed')
    assert.strictEqual(board.calls.length, 1)
    const retryStarted = Date.now()
    const again = yield* kernel.invoke(boardOp, {}).pipe(Effect.flip)
    assert.ok(Date.now() - retryStarted < 500)
    assert.strictEqual(again._tag, 'BoardReadFailed')
    assert.strictEqual(board.calls.length, 1)
    board.setListDelay(0)
    yield* call(kernel, 'backlog.create', { id: 'c12', status: 'todo-a' }, person())
    yield* settle()
    const answer = yield* boardOf(kernel)
    assert.strictEqual(answer.columns.find(column => column.category === 'todo').cards, 4)
    assert.strictEqual(board.calls.length, 2)
  })
})

test('more than 1000 cards does not lose the open ones', { skip }, async (t) => {
  const many = [
    ...Array.from({ length: 1000 }, (_, index) => ({ id: `done-${index}`, status: 'done-a' })),
    { id: 'open-1', status: 'todo-a' },
    { id: 'open-2', status: 'todo-b' },
  ]
  const simpleColumns = [
    { id: 'todo-a', category: 'todo' },
    { id: 'todo-b', category: 'todo' },
    { id: 'done-a', category: 'done' },
  ]
  await withKernel(t, { board: { columns: simpleColumns, items: many } }, function* ({ kernel, board }) {
    yield* setOption(kernel, true)
    const answer = yield* boardOf(kernel)
    assert.deepStrictEqual(answer.columns, [
      { category: 'todo', cards: 2 },
      { category: 'done', cards: 1000 },
    ])
    assert.ok(board.calls.some(input => input.status?.includes('todo-a')))
    assert.ok(board.calls.some(input => input.status?.includes('todo-b')))
  })
})

test('saving without a data directory fails with OptionsSaveFailed', { skip }, async (t) => {
  const loaded = await loadPlugin()
  t.after(loaded.cleanup)
  const board = makeBoard({ columns, items })
  await Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const kernel = yield* makeKernel([board.plugin, loaded.plugin])
        const set = loaded.module.operations.find(operation => operation.id === 'meat-factory.setOptions')
        const failed = yield* kernel.invoke(set, { whiteboard: true }).pipe(Effect.flip)
        assert.strictEqual(failed._tag, 'OptionsSaveFailed')
        assert.deepStrictEqual(yield* optionsOf(kernel), { whiteboard: false, boardOn: true })
      }),
    ),
  )
})

test('a missing or broken option file means off', { skip }, async (t) => {
  const temp = tempDir()
  t.after(() => rmSync(temp, { recursive: true, force: true }))
  const dataDir = join(temp, 'data')
  const file = join(dataDir, 'meat-factory', 'options.json')
  mkdirSync(join(dataDir, 'meat-factory'), { recursive: true })
  writeFileSync(file, '{ not json')
  await withKernel(t, { dataDir, board: { columns, items } }, function* ({ kernel }) {
    assert.deepStrictEqual(yield* optionsOf(kernel), { whiteboard: false, boardOn: true })
  })
  writeFileSync(file, JSON.stringify({ whiteboard: 'yes' }))
  const loaded = await loadPlugin()
  t.after(loaded.cleanup)
  await Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const kernel = yield* makeKernel([loaded.plugin])
        assert.deepStrictEqual(yield* optionsOf(kernel), { whiteboard: false, boardOn: false })
      }),
    ).pipe(Effect.provide(provideFor(temp, dataDir))),
  )
})

test('the value survives a new load', { skip }, async (t) => {
  const temp = tempDir()
  t.after(() => rmSync(temp, { recursive: true, force: true }))
  const dataDir = join(temp, 'data')
  await withKernel(t, { dataDir, board: { columns, items } }, function* ({ kernel }) {
    const options = yield* optionsOf(kernel)
    assert.strictEqual(options.whiteboard, false)
    const saved = yield* setOption(kernel, true)
    assert.deepStrictEqual(saved, { whiteboard: true, boardOn: true })
    const again = yield* withInvocationOf(person())(setOption(kernel, false))
    assert.strictEqual(again.whiteboard, false)
    yield* setOption(kernel, true)
  })
  await withKernel(t, { dataDir, board: { columns, items } }, function* ({ kernel }) {
    assert.deepStrictEqual(yield* optionsOf(kernel), { whiteboard: true, boardOn: true })
    const answer = yield* boardOf(kernel)
    assert.strictEqual(answer.columns.length, 5)
    assert.deepStrictEqual(answer.visits, [])
  })
})

test('a new load starts the visit counter above the previous changes', { skip }, async (t) => {
  await withKernel(t, { board: { columns, items } }, function* ({ kernel, board, loaded }) {
    yield* setOption(kernel, true)
    yield* call(kernel, 'backlog.create', { id: 'c12', status: 'todo-a' }, agent('thread-a'))
    yield* settle()
    const first = (yield* boardOf(kernel)).visits[0].change
    yield* kernel.reload([board.plugin, loaded.plugin])
    yield* setOption(kernel, true)
    yield* call(kernel, 'backlog.create', { id: 'c13', status: 'todo-a' }, agent('thread-a'))
    yield* settle()
    const second = (yield* boardOf(kernel)).visits[0].change
    assert.ok(second > first)
  })
})

test('two setOptions at the same time leave memory and file agreeing', { skip }, async (t) => {
  await withKernel(t, { board: { columns, items } }, function* ({ kernel, dataDir }) {
    for (let round = 0; round < 10; round += 1) {
      yield* Effect.all([setOption(kernel, true), setOption(kernel, false)], { concurrency: 'unbounded' })
      const memory = (yield* optionsOf(kernel)).whiteboard
      const file = JSON.parse(readFileSync(join(dataDir, 'meat-factory', 'options.json'), 'utf8'))
      assert.strictEqual(memory, file.whiteboard)
    }
  })
})

test('turning the Board plugin off answers empty while the option stays stored, and it comes back on', { skip }, async (t) => {
  await withKernel(t, { board: { columns, items } }, function* ({ kernel, loaded, board, dataDir, temp }) {
    yield* setOption(kernel, true)
    yield* call(kernel, 'backlog.create', { id: 'c12', status: 'todo-a' }, agent('thread-a'))
    yield* settle()
    assert.strictEqual((yield* boardOf(kernel)).columns.find(column => column.category === 'todo').cards, 4)

    yield* kernel.reload([loaded.plugin])
    assert.deepStrictEqual(yield* optionsOf(kernel), { whiteboard: true, boardOn: false })
    assert.deepStrictEqual(yield* boardOf(kernel), { columns: [], visits: [] })

    yield* kernel.reload([board.plugin, loaded.plugin])
    const back = yield* boardOf(kernel)
    assert.strictEqual(back.columns.find(column => column.category === 'todo').cards, 4)
  })
})
