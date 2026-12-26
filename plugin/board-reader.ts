import { Effect, Option, Schema, Semaphore } from 'effect'
import type { KernelShape } from '@notrecode/kernel/kernel-service'

export const CATEGORY_ORDER = ['backlog', 'todo', 'doing', 'review', 'done'] as const
export type BoardCategory = (typeof CATEGORY_ORDER)[number]

export interface BoardColumnCount {
  readonly category: BoardCategory
  readonly cards: number
}

const MAX_AGE_MS = 10_000
const LIST_LIMIT = 1000

const BacklogListReply = Schema.Struct({
  columns: Schema.Array(Schema.Struct({ id: Schema.String, category: Schema.String })),
  items: Schema.Array(Schema.Struct({ status: Schema.String })),
})
type BacklogListReply = typeof BacklogListReply.Type

const decodeList = Schema.decodeUnknownEffect(BacklogListReply)

const isCategory = (value: string): value is BoardCategory => (CATEGORY_ORDER as ReadonlyArray<string>).includes(value)

export const makeBoardReader = Effect.gen(function* () {
  const lock = yield* Semaphore.make(1)
  let cached: ReadonlyArray<BoardColumnCount> | undefined
  let readAt = 0
  let dirty = true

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
      return CATEGORY_ORDER.filter(category => idsByCategory.has(category)).map(category => ({
        category,
        cards: cardsByCategory.get(category) ?? 0,
      }))
    })

  const read = (kernel: KernelShape): Effect.Effect<ReadonlyArray<BoardColumnCount>> =>
    Effect.gen(function* () {
      const now = Date.now()
      if (!dirty && cached !== undefined && now - readAt < MAX_AGE_MS) return cached
      return yield* lock.withPermits(1)(
        Effect.gen(function* () {
          const again = Date.now()
          if (!dirty && cached !== undefined && again - readAt < MAX_AGE_MS) return cached
          const result = yield* readCounts(kernel).pipe(Effect.option)
          if (Option.isSome(result)) {
            cached = result.value
            readAt = Date.now()
            dirty = false
          }
          return cached ?? []
        }),
      )
    })

  return {
    read,
    invalidate: () => {
      dirty = true
    },
    clear: () => {
      cached = undefined
      readAt = 0
      dirty = true
    },
  }
})
