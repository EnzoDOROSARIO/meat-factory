import { defineOperation } from '@notrecode/kernel/operation'
import { Schema } from 'effect'

export const BOARD_CATEGORY_ORDER = ['backlog', 'todo', 'doing', 'review', 'done'] as const
export const BoardCategory = Schema.Literals(BOARD_CATEGORY_ORDER)
export type BoardCategory = typeof BoardCategory.Type

export const BoardColumnCount = Schema.Struct({ category: BoardCategory, cards: Schema.Number })
export type BoardColumnCount = typeof BoardColumnCount.Type

export const BoardVisit = Schema.Struct({ thread: Schema.String, change: Schema.Number, at: Schema.Number })
export type BoardVisit = typeof BoardVisit.Type

export const BoardAnswer = Schema.Struct({ columns: Schema.Array(BoardColumnCount), visits: Schema.Array(BoardVisit) })
export type BoardAnswer = typeof BoardAnswer.Type

export const OptionsAnswer = Schema.Struct({ whiteboard: Schema.Boolean, boardOn: Schema.Boolean })
export type OptionsAnswer = typeof OptionsAnswer.Type

export class BoardOff extends Schema.TaggedError<BoardOff>()('BoardOff', {
  message: Schema.String,
  hint: Schema.String,
}) {}

export class OptionsSaveFailed extends Schema.TaggedError<OptionsSaveFailed>()('OptionsSaveFailed', {
  message: Schema.String,
  hint: Schema.String,
}) {}

export const meatFactoryBoard = defineOperation({
  id: 'meat-factory.board',
  kind: 'query',
  exposure: ['ui'],
  description: 'Counts of Board cards per state and recent agent visits to the Board, for the whiteboard. Read-only.',
  input: Schema.Struct({}),
  output: BoardAnswer,
})

export const meatFactoryOptions = defineOperation({
  id: 'meat-factory.options',
  kind: 'query',
  exposure: ['ui'],
  description: 'Whether the whiteboard option is on and whether the Board plugin is on. Read-only.',
  input: Schema.Struct({}),
  output: OptionsAnswer,
})

export const meatFactorySetOptions = defineOperation({
  id: 'meat-factory.setOptions',
  kind: 'mutation',
  exposure: ['ui'],
  description: 'Turns the whiteboard option on or off. Turning it on needs the Board plugin. Runs only when the user asked.',
  input: Schema.Struct({ whiteboard: Schema.Boolean }),
  output: OptionsAnswer,
  error: Schema.Union([BoardOff, OptionsSaveFailed]),
})

export const operations = [meatFactoryBoard, meatFactoryOptions, meatFactorySetOptions] as const
