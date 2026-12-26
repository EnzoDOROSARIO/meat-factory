import { Effect, FileSystem, Option, Path, Schema } from 'effect'
import { RuntimeConfig } from '@notrecode/runtime-contracts/services'
import { OptionsSaveFailed } from './contracts.ts'

const StoredOptions = Schema.Struct({ whiteboard: Schema.Boolean })
const OptionsJson = Schema.fromJsonString(StoredOptions)

const saveFailure = () =>
  new OptionsSaveFailed({
    message: 'The whiteboard option could not be saved.',
    hint: 'Check that the NOTREcode data directory is writable, then try again.',
  })

export interface OptionsStore {
  readonly read: Effect.Effect<boolean>
  readonly save: (whiteboard: boolean) => Effect.Effect<void, OptionsSaveFailed>
}

export const makeOptionsStore = Effect.gen(function* () {
  const fs = Option.getOrNull(yield* Effect.serviceOption(FileSystem.FileSystem))
  const path = Option.getOrNull(yield* Effect.serviceOption(Path.Path))
  const runtime = Option.getOrNull(yield* Effect.serviceOption(RuntimeConfig))
  const file = fs !== null && path !== null && runtime !== null ? path.join(runtime.dataDir, 'meat-factory', 'options.json') : undefined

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

  return { read, save } satisfies OptionsStore
})
