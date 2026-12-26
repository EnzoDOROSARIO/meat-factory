import { definePlugin } from '@notrecode/kernel/plugin'
import { contributeUi, uiModule } from '@notrecode/runtime-contracts/ui'
import { uiContributions } from '@notrecode/runtime-contracts/ui-contribution'
import { serveUiFolder } from '@notrecode/runtime-contracts/ui-host'
import { Effect } from 'effect'

/** One full view, "Meat factory": an office where working agents are people at their desks, pinned threads have glass offices, and idle people rest in the break room; people come in and go out through the door. */
export const contracts = [uiContributions, uiModule]

export default definePlugin({
  id: 'meat-factory',
  version: '0.1.0',
  setup: Effect.gen(function* () {
    return [
      yield* serveUiFolder({ plugin: 'meat-factory', root: import.meta.dirname }),
      contributeUi({
        plugin: 'meat-factory',
        entries: [
          {
            _tag: 'PanelKind',
            plugin: 'meat-factory',
            id: 'meat-factory.office',
            title: 'Meat factory',
            description: 'An office where working agents are people at their desks, pinned threads have glass offices, and idle people rest in the break room; people come in and go out through the door.',
            icon: 'panel',
            multiple: false,
            opensIn: 'main',
            pageColumn: false,
            header: 'own',
            category: 'agents',
            keywords: 'office agents working people 3d',
            source: { _tag: 'Module', path: 'ui/office.js' },
          },
        ],
      }),
    ]
  }),
})
