import { definePlugin } from '@notrecode/kernel/plugin'
import { contributeUi, uiModule } from '@notrecode/runtime-contracts/ui'
import { uiContributions } from '@notrecode/runtime-contracts/ui-contribution'
import { serveUiFolder } from '@notrecode/runtime-contracts/ui-host'
import { Effect } from 'effect'

/** One full view, "Meat factory": an office with a room for every project, where working agents are people at their desks, and idle ones walk around. */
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
            description: 'An office with a room for every project, where working agents are people at their desks, and idle ones walk around.',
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
