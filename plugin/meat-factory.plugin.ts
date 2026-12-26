import {
  Cause,
  Effect,
  Exit,
  FileSystem,
  Option,
  Path,
  Schema,
  Semaphore,
} from 'effect'
import { contribute, contributeEach } from '@notrecode/kernel/contribution'
import { CurrentInvocation } from '@notrecode/kernel/invocation'
import { isLoaded, Kernel } from '@notrecode/kernel/kernel-service'
import type { KernelShape } from '@notrecode/kernel/kernel-service'
import { defineOperation } from '@notrecode/kernel/operation'
import { definePlugin } from '@notrecode/kernel/plugin'
import { whenLoaded } from '@notrecode/kernel/when-loaded'
import type { Exposure } from '@notrecode/runtime-contracts/exposure'
import { exposeTools, toolsExposed } from '@notrecode/runtime-contracts/exposure'
import { RuntimeConfig } from '@notrecode/runtime-contracts/services'
import { contributeUi, uiModule } from '@notrecode/runtime-contracts/ui'
import { uiContributions } from '@notrecode/runtime-contracts/ui-contribution'
import { serveUiFolder } from '@notrecode/runtime-contracts/ui-host'

const BOARD_CATEGORY_ORDER = ['backlog', 'todo', 'doing', 'review', 'done'] as const
const BoardCategory = Schema.Literals(BOARD_CATEGORY_ORDER)
type BoardCategory = typeof BoardCategory.Type

const BoardColumnCount = Schema.Struct({ category: BoardCategory, cards: Schema.Number })
type BoardColumnCount = typeof BoardColumnCount.Type

const BoardVisit = Schema.Struct({ thread: Schema.String, change: Schema.Number, at: Schema.Number })
type BoardVisit = typeof BoardVisit.Type

const BoardAnswer = Schema.Struct({ columns: Schema.Array(BoardColumnCount), visits: Schema.Array(BoardVisit) })
const OptionsAnswer = Schema.Struct({ whiteboard: Schema.Boolean, boardOn: Schema.Boolean })

class BoardOff extends Schema.TaggedError<BoardOff>()('BoardOff', {
  message: Schema.String,
  hint: Schema.String,
}) {}

class OptionsSaveFailed extends Schema.TaggedError<OptionsSaveFailed>()('OptionsSaveFailed', {
  message: Schema.String,
  hint: Schema.String,
}) {}

class BoardReadFailed extends Schema.TaggedError<BoardReadFailed>()('BoardReadFailed', {
  message: Schema.String,
  hint: Schema.String,
}) {}

const meatFactoryBoard = defineOperation({
  id: 'meat-factory.board',
  kind: 'query',
  exposure: ['ui'],
  description: 'Counts of Board cards per state and recent agent visits to the Board, for the whiteboard. Read-only.',
  input: Schema.Struct({}),
  output: BoardAnswer,
  error: BoardReadFailed,
})

const meatFactoryOptions = defineOperation({
  id: 'meat-factory.options',
  kind: 'query',
  exposure: ['ui'],
  description: 'Whether the whiteboard option is on and whether the Board plugin is on. Read-only.',
  input: Schema.Struct({}),
  output: OptionsAnswer,
})

const meatFactorySetOptions = defineOperation({
  id: 'meat-factory.setOptions',
  kind: 'mutation',
  exposure: ['ui'],
  description: 'Turns the whiteboard option on or off. Turning it on needs the Board plugin. Runs only when the user asked.',
  input: Schema.Struct({ whiteboard: Schema.Boolean }),
  output: OptionsAnswer,
  error: Schema.Union([BoardOff, OptionsSaveFailed]),
})

const operations = [meatFactoryBoard, meatFactoryOptions, meatFactorySetOptions] as const

const exposures: ReadonlyArray<Exposure> = [
  {
    _tag: 'View',
    operation: 'meat-factory.board',
    reason: 'the office page asks it once per round for the whiteboard; nothing else reads it',
  },
  {
    _tag: 'View',
    operation: 'meat-factory.options',
    reason: 'the Meat factory settings page reads the whiteboard option and Board plugin state',
  },
  {
    _tag: 'View',
    operation: 'meat-factory.setOptions',
    reason: 'the Meat factory settings page turns the whiteboard option on or off',
  },
]

const StoredOptions = Schema.Struct({ whiteboard: Schema.Boolean })
const OptionsJson = Schema.fromJsonString(StoredOptions)

const makeOptionsStore = Effect.gen(function* () {
  const fs = Option.getOrNull(yield* Effect.serviceOption(FileSystem.FileSystem))
  const path = Option.getOrNull(yield* Effect.serviceOption(Path.Path))
  const runtime = Option.getOrNull(yield* Effect.serviceOption(RuntimeConfig))
  const file = fs !== null && path !== null && runtime !== null ? path.join(runtime.dataDir, 'meat-factory', 'options.json') : undefined

  const saveFailure = () =>
    new OptionsSaveFailed({
      message: 'The whiteboard option could not be saved.',
      hint: 'Check that the NOTREcode data directory is writable, then try again.',
    })

  const read: Effect.Effect<boolean> = Effect.gen(function* () {
    if (file === undefined || fs === null) return false
    const text = yield* fs.readFileString(file).pipe(Effect.option)
    if (Option.isNone(text)) return false
    const decoded = yield* Schema.decodeUnknownEffect(OptionsJson)(text.value).pipe(Effect.option)
    return Option.isSome(decoded) ? decoded.value.whiteboard : false
  })

  const save = (whiteboard: boolean): Effect.Effect<void, OptionsSaveFailed> => {
    if (file === undefined || fs === null || path === null) return Effect.fail(saveFailure())
    return Effect.gen(function* () {
      yield* fs.makeDirectory(path.dirname(file), { recursive: true })
      const temporary = `${file}.${Math.random().toString(36).slice(2)}.tmp`
      yield* fs.writeFileString(temporary, `${JSON.stringify({ whiteboard })}\n`)
      yield* fs.rename(temporary, file)
    }).pipe(Effect.mapError(saveFailure))
  }

  return { read, save }
})

const MAX_AGE_MS = 10_000
const RETRY_MS = 10_000
const READ_TIMEOUT = '1 second'
const LIST_LIMIT = 1000

const BacklogListReply = Schema.Struct({
  columns: Schema.Array(Schema.Struct({ id: Schema.String, category: Schema.String })),
  items: Schema.Array(Schema.Struct({ status: Schema.String })),
})

const decodeList = Schema.decodeUnknownEffect(BacklogListReply)
const isCategory = (value: string): value is BoardCategory => (BOARD_CATEGORY_ORDER as ReadonlyArray<string>).includes(value)

const makeBoardReader = Effect.gen(function* () {
  const lock = yield* Semaphore.make(1)
  let cached: ReadonlyArray<BoardColumnCount> | undefined
  let readAt = 0
  let dirty = true
  let retryAt = 0
  let changes = 0

  const list = (kernel: KernelShape, input: { readonly status?: ReadonlyArray<string>; readonly limit?: number }) =>
    kernel.invokeEncoded('backlog.list', input).pipe(Effect.flatMap(decodeList))

  const readCounts = (kernel: KernelShape): Effect.Effect<ReadonlyArray<BoardColumnCount>, unknown> =>
    Effect.gen(function* () {
      const first = yield* list(kernel, { limit: LIST_LIMIT })
      const idsByCategory = new Map<BoardCategory, Array<string>>()
      for (const column of first.columns) {
        if (!isCategory(column.category)) continue
        const ids = idsByCategory.get(column.category) ?? []
        ids.push(column.id)
        idsByCategory.set(column.category, ids)
      }
      if (idsByCategory.size === 0) return []
      const cardsByCategory = new Map<BoardCategory, number>()
      if (first.items.length < LIST_LIMIT) {
        const byStatus = new Map<string, number>()
        for (const item of first.items) byStatus.set(item.status, (byStatus.get(item.status) ?? 0) + 1)
        for (const [category, ids] of idsByCategory) {
          let cards = 0
          for (const id of ids) cards += byStatus.get(id) ?? 0
          cardsByCategory.set(category, cards)
        }
      } else {
        for (const [category, ids] of idsByCategory) {
          let cards = 0
          for (const id of ids) {
            const part = yield* list(kernel, { status: [id], limit: LIST_LIMIT })
            cards += part.items.length
          }
          cardsByCategory.set(category, cards)
        }
      }
      return BOARD_CATEGORY_ORDER.filter(category => idsByCategory.has(category)).map(category => ({
        category,
        cards: cardsByCategory.get(category) ?? 0,
      }))
    })

  const readFailure = () =>
    new BoardReadFailed({
      message: 'The Board could not be read.',
      hint: 'The whiteboard keeps its last picture; try again shortly.',
    })

  const answerCached = () => (cached === undefined ? Effect.fail(readFailure()) : Effect.succeed(cached))

  const read = (kernel: KernelShape): Effect.Effect<ReadonlyArray<BoardColumnCount>, BoardReadFailed> =>
    Effect.gen(function* () {
      const now = Date.now()
      if (!dirty && cached !== undefined && now - readAt < MAX_AGE_MS) return cached
      if (dirty && now < retryAt) return yield* answerCached()
      return yield* lock.withPermits(1)(
        Effect.gen(function* () {
          const again = Date.now()
          if (!dirty && cached !== undefined && again - readAt < MAX_AGE_MS) return cached
          if (dirty && again < retryAt) return yield* answerCached()
          const seen = changes
          dirty = false
          const outcome = yield* readCounts(kernel).pipe(
            Effect.timeoutOption(READ_TIMEOUT),
            Effect.onExit(exit =>
              Effect.sync(() => {
                if (Exit.isSuccess(exit) && Option.isSome(exit.value)) return
                dirty = true
                if (Exit.isFailure(exit) && Cause.hasInterruptsOnly(exit.cause)) return
                retryAt = changes === seen ? Date.now() + RETRY_MS : 0
              }),
            ),
            Effect.exit,
          )
          if (Exit.isSuccess(outcome) && Option.isSome(outcome.value)) {
            cached = outcome.value.value
            readAt = Date.now()
            retryAt = 0
            return cached
          }
          if (Exit.isFailure(outcome) && Cause.hasInterruptsOnly(outcome.cause)) return yield* Effect.failCause(outcome.cause)
          return yield* answerCached()
        }),
      )
    })

  return {
    read,
    invalidate: () => {
      dirty = true
      retryAt = 0
      changes += 1
    },
    clear: () => {
      cached = undefined
      readAt = 0
      dirty = true
      retryAt = 0
      changes += 1
    },
  }
})

const KEEP_MS = 60_000
const KEEP_COUNT = 100

const VISIT_OPERATIONS = new Set([
  'backlog.split',
  'backlog.create',
  'backlog.update',
  'backlog.move',
  'backlog.capture',
  'backlog.triage',
  'backlog.reorder',
  'backlog.done',
  'backlog.comment',
  'backlog.remove',
  'backlog.claim',
  'backlog.release',
  'backlog.start',
])

const makeVisitLog = Effect.sync(() => {
  let change = Date.now()
  let visits: Array<BoardVisit> = []

  const prune = (now: number) => {
    visits = visits.filter(visit => now - visit.at <= KEEP_MS)
    if (visits.length > KEEP_COUNT) visits = visits.slice(visits.length - KEEP_COUNT)
  }

  return {
    record: (thread: string) => {
      const at = Date.now()
      change += 1
      visits.push({ thread, change, at })
      prune(at)
    },
    recent: (now = Date.now()) => {
      prune(now)
      return visits.map(visit => ({ ...visit }))
    },
    clear: () => {
      visits = []
    },
  }
})

export const contracts = [uiContributions, uiModule, toolsExposed, ...operations]
export { operations }

const boardOperation = 'backlog.list'

export default definePlugin({
  id: 'meat-factory',
  version: '0.1.0',
  operations,
  setup: Effect.gen(function* () {
    const store = yield* makeOptionsStore
    let whiteboardOn = yield* store.read
    const reader = yield* makeBoardReader
    const visits = yield* makeVisitLog
    const optionsLock = yield* Semaphore.make(1)

    const optionsAnswer = Effect.gen(function* () {
      const kernel = yield* Kernel
      return { whiteboard: whiteboardOn, boardOn: yield* isLoaded(kernel, boardOperation) }
    })

    return [
      contribute(meatFactoryOptions).impl({
        name: 'options',
        run: () => optionsAnswer,
      }),
      contribute(meatFactorySetOptions).impl({
        name: 'set-options',
        run: input =>
          optionsLock.withPermits(1)(
            Effect.gen(function* () {
              const kernel = yield* Kernel
              const boardOn = yield* isLoaded(kernel, boardOperation)
              if (input.whiteboard && !boardOn) {
                return yield* Effect.fail(
                  new BoardOff({
                    message: 'Turn on the Board plugin to use the whiteboard.',
                    hint: 'Enable the Board plugin, then turn the whiteboard on.',
                  }),
                )
              }
              yield* Effect.uninterruptible(
                Effect.gen(function* () {
                  yield* store.save(input.whiteboard)
                  whiteboardOn = input.whiteboard
                  visits.clear()
                  reader.clear()
                }),
              )
              return { whiteboard: whiteboardOn, boardOn }
            }),
          ),
      }),
      contribute(meatFactoryBoard).impl({
        name: 'board',
        run: () =>
          Effect.gen(function* () {
            if (!whiteboardOn) return { columns: [], visits: [] }
            const kernel = yield* Kernel
            if (!(yield* isLoaded(kernel, boardOperation))) {
              reader.invalidate()
              return { columns: [], visits: [] }
            }
            const columns = yield* reader.read(kernel)
            if (!whiteboardOn) return { columns: [], visits: [] }
            return { columns: [...columns], visits: visits.recent() }
          }),
      }),
      contributeEach({
        select: operation => operation.kind === 'mutation' && operation.id.startsWith('backlog.'),
        build: operation => ({
          phase: 'observe',
          name: `board-${operation.id.replaceAll('.', '-')}`,
          tap: event =>
            event._tag !== 'Succeeded'
              ? Effect.void
              : Effect.gen(function* () {
                  reader.invalidate()
                  if (!whiteboardOn || !VISIT_OPERATIONS.has(operation.id)) return
                  const invocation = yield* CurrentInvocation
                  const thread = invocation.scope.thread
                  const kind = invocation.participant.kind
                  if ((kind !== 'agent' && kind !== 'mcp') || typeof thread !== 'string' || thread === '') return
                  visits.record(thread)
                }),
        }),
      }),
      whenLoaded(exposeTools({ name: 'meat-factory', entries: exposures })),
      yield* serveUiFolder({ plugin: 'meat-factory', root: import.meta.dirname }),
      contributeUi({
        plugin: 'meat-factory',
        entries: [
          {
            _tag: 'PanelKind',
            plugin: 'meat-factory',
            id: 'meat-factory.office',
            title: 'Meat factory',
            description: 'An office where working agents are people at their desks, and idle agents rest in the break area.',
            icon: 'panel',
            multiple: false,
            opensIn: 'main',
            pageColumn: false,
            header: 'own',
            category: 'agents',
            keywords: 'office agents working people 3d',
            source: { _tag: 'Module', path: 'ui/office.js' },
          },
          {
            _tag: 'SettingsSection',
            plugin: 'meat-factory',
            id: 'meat-factory.settings',
            title: 'Meat factory',
            group: 'plugins',
            icon: 'panel',
            description: 'Options of the office.',
            source: { _tag: 'Module', path: 'ui/settings.js' },
          },
        ],
      }),
    ]
  }),
})
