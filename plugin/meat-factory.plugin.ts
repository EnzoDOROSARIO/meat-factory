import { contribute, contributeEach } from '@notrecode/kernel/contribution'
import { CurrentInvocation } from '@notrecode/kernel/invocation'
import { isLoaded, Kernel } from '@notrecode/kernel/kernel-service'
import { definePlugin } from '@notrecode/kernel/plugin'
import { whenLoaded } from '@notrecode/kernel/when-loaded'
import { exposeTools, toolsExposed } from '@notrecode/runtime-contracts/exposure'
import { contributeUi, uiModule } from '@notrecode/runtime-contracts/ui'
import { uiContributions } from '@notrecode/runtime-contracts/ui-contribution'
import { serveUiFolder } from '@notrecode/runtime-contracts/ui-host'
import { Effect } from 'effect'
import { makeBoardReader } from './board-reader.ts'
import { makeVisitLog, VISIT_OPERATIONS } from './board-visits.ts'
import {
  BoardOff,
  meatFactoryBoard,
  meatFactoryOptions,
  meatFactorySetOptions,
  operations,
  OptionsSaveFailed,
} from './contracts.ts'
import { entries as exposures } from './exposures.ts'
import { makeOptionsStore } from './options-store.ts'

const boardOperation = 'backlog.list'

export const contracts = [uiContributions, uiModule, toolsExposed, ...operations]
export { operations }

export default definePlugin({
  id: 'meat-factory',
  version: '0.1.0',
  operations,
  setup: Effect.gen(function* () {
    const store = yield* makeOptionsStore
    let whiteboardOn = yield* store.read
    const reader = yield* makeBoardReader
    const visits = yield* makeVisitLog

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
            yield* store.save(input.whiteboard).pipe(
              Effect.mapError(
                () =>
                  new OptionsSaveFailed({
                    message: 'The whiteboard option could not be saved.',
                    hint: 'Check that the NOTREcode data directory is writable, then try again.',
                  }),
              ),
            )
            whiteboardOn = input.whiteboard
            visits.clear()
            reader.clear()
            return { whiteboard: whiteboardOn, boardOn }
          }),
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
            description: 'The whiteboard over the office.',
            source: { _tag: 'Module', path: 'ui/settings.js' },
          },
        ],
      }),
    ]
  }),
})
