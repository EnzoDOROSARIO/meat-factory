import { definePlugin } from '@notrecode/kernel/plugin'
import { contributeUi, uiModule } from '@notrecode/runtime-contracts/ui'
import { uiContributions } from '@notrecode/runtime-contracts/ui-contribution'
import { serveUiFolder } from '@notrecode/runtime-contracts/ui-host'
import { Effect } from 'effect'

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
            description: 'An office where working agents are people at their desks, pinned agents stay at their own desk in glass offices against the far wall, also when idle, and idle agents who are not pinned rest in the open break area; people come in and go out through the door, visit the one they wrote to, or meet in a room when they wrote to several.',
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
