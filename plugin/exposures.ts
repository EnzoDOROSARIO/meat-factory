import type { Exposure } from '@notrecode/runtime-contracts/exposure'

export const entries: ReadonlyArray<Exposure> = [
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
