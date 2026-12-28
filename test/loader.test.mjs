import assert from 'node:assert/strict'
import { join } from 'node:path'
import { test } from 'node:test'
import { pathToFileURL } from 'node:url'
import { effect, notrecode } from './support.mjs'

let loaderId = 0

const makeCanvas = (gl, width = 800, height = 500) => {
  const listeners = new Map()
  const captured = new Set()
  const canvas = {
    style: {},
    clientWidth: width,
    clientHeight: height,
    width,
    height,
    addEventListener(type, listener) {
      listeners.set(type, [...(listeners.get(type) ?? []), listener])
    },
    dispatch(type, event = {}) {
      for (const listener of listeners.get(type) ?? []) listener({ preventDefault() {}, ...event })
    },
    setPointerCapture(pointerId) {
      captured.add(pointerId)
    },
    hasPointerCapture(pointerId) {
      return captured.has(pointerId)
    },
    releasePointerCapture(pointerId) {
      captured.delete(pointerId)
    },
    getContext(kind) {
      return kind === 'webgl' ? gl : null
    },
  }
  gl.canvas = canvas
  return canvas
}

export const loadLoader = async () => {
  globalThis.officeWasm = 'AAAA'
  globalThis.characterTextures = []
  globalThis.furnitureModels = {}
  globalThis.createImageBitmap = async () => ({})
  globalThis.matchMedia = () => ({ matches: false, addEventListener() {} })
  globalThis.requestAnimationFrame = () => 1
  globalThis.cancelAnimationFrame = () => {}
  globalThis.devicePixelRatio = 1
  if (typeof globalThis.CustomEvent === 'undefined') {
    globalThis.CustomEvent = class CustomEvent {
      constructor(type, init = {}) {
        this.type = type
        this.detail = init.detail
      }
    }
  }
  let instantiate = async () => {
    throw new Error('no WebAssembly.instantiate stub')
  }
  globalThis.WebAssembly = {
    compile: async () => ({}),
    instantiate: (module, imports) => instantiate(module, imports),
  }
  const module = await import(`../web/loader.js?test=${loaderId++}`)
  const start = async ({ id = 'thread-ada', openBoard = false, width = 800, height = 500 } = {}) => {
    const calls = []
    const listeners = []
    let capturedEnv = null
    let buffer = null
    const gl = {}
    const canvas = makeCanvas(gl, width, height)
    const root = {
      clientWidth: width,
      clientHeight: height,
      dispatchEvent(event) {
        listeners.push(event)
        return true
      },
    }
    const label = {
      textContent: '',
      style: {},
      get offsetWidth() {
        return (this.textContent?.length ?? 0) * 10
      },
      offsetHeight: 22,
      getBoundingClientRect() {
        return { width: this.offsetWidth, height: this.offsetHeight }
      },
    }
    instantiate = async (module, { env }) => {
      capturedEnv = env
      buffer = new ArrayBuffer(65536)
      return {
        exports: {
          memory: { buffer },
          blood_alloc: () => 1024,
          blood_free: () => {},
          office_bytes: () => 2048,
          office_open: () => calls.push('open'),
          office_motion: () => {},
          office_wheel: () => {},
          office_press: (state, x, y, w, h) => calls.push(['press', x, y, w, h]),
          office_drag: (state, x, y, w, h) => calls.push(['drag', x, y, w, h]),
          office_whole: () => calls.push('whole'),
          office_release: () => {
            calls.push('release')
            if (openBoard) {
              env.page_open_board()
              return
            }
            const text = new TextEncoder().encode(id)
            new Uint8Array(buffer, 100, text.length).set(text)
            env.page_open_thread(100, text.length)
          },
          office_cancel: () => calls.push('cancel'),
          office_point: (state, x, y, w, h) => calls.push(['point', x, y, w, h]),
          office_leave: () => calls.push('leave'),
          office_frame: () => {},
          office_answer: () => {},
        },
      }
    }
    const controller = await module.openOffice(gl, root, label)
    const textOf = (name, at = 200) => {
      const text = new TextEncoder().encode(name)
      new Uint8Array(buffer, at, text.length).set(text)
      return text.length
    }
    return {
      controller,
      canvas,
      gl,
      root,
      label,
      calls,
      listeners,
      env: capturedEnv,
      showName: (name, x, y) => capturedEnv.page_show_name(200, textOf(name), x, y),
      hideName: () => capturedEnv.page_hide_name(),
      setPointer: value => capturedEnv.page_pointer(value),
      dispatch: canvas.dispatch.bind(canvas),
    }
  }
  return { ...module, start }
}

const pointer = (overrides = {}) => ({
  pointerId: 1,
  isPrimary: true,
  button: 0,
  buttons: 1,
  ctrlKey: false,
  pointerType: 'mouse',
  offsetX: 100,
  offsetY: 100,
  ...overrides,
})

test('pointerup of the active pointer releases, pointercancel and lost capture do not', async () => {
  const loader = await loadLoader()
  const { calls, dispatch, canvas } = await loader.start()
  dispatch('pointerdown', pointer())
  await Promise.resolve()
  assert.deepEqual(calls.at(-1), ['press', 100, 100, 800, 500])
  dispatch('pointerup', pointer())
  assert.equal(calls.filter(c => c === 'release').length, 1)
  assert.equal(canvas.style.cursor, 'grab')

  const cancelled = await loader.start()
  cancelled.dispatch('pointerdown', pointer())
  cancelled.dispatch('pointercancel', pointer())
  assert.equal(cancelled.calls.filter(c => c === 'release').length, 0)
  assert.equal(cancelled.calls.filter(c => c === 'cancel').length, 1)
  cancelled.dispatch('pointerup', pointer())
  assert.equal(cancelled.calls.filter(c => c === 'release').length, 0)
  cancelled.dispatch('pointerdown', pointer())
  cancelled.dispatch('lostpointercapture', pointer())
  assert.equal(cancelled.calls.filter(c => c === 'release').length, 0)
  assert.equal(cancelled.calls.filter(c => c === 'cancel').length, 2)
  cancelled.dispatch('pointerup', pointer())
  assert.equal(cancelled.calls.filter(c => c === 'release').length, 0)
  cancelled.dispatch('pointerdown', pointer())
  cancelled.dispatch('pointermove', pointer({ buttons: 0 }))
  assert.equal(cancelled.calls.filter(c => c === 'cancel').length, 3)
  cancelled.dispatch('pointerup', pointer())
  assert.equal(cancelled.calls.filter(c => c === 'release').length, 0)

  const right = await loader.start()
  right.dispatch('pointerdown', pointer({ button: 2 }))
  right.dispatch('pointerup', pointer({ button: 2 }))
  assert.equal(right.calls.filter(c => c === 'release').length, 0)
  right.dispatch('pointerdown', pointer({ ctrlKey: true }))
  right.dispatch('pointerup', pointer({ ctrlKey: true }))
  assert.equal(right.calls.filter(c => c === 'release').length, 0)

  const finger = await loader.start()
  finger.dispatch('pointerdown', pointer({ pointerType: 'touch' }))
  finger.dispatch('pointerup', pointer({ pointerType: 'touch' }))
  assert.equal(finger.calls.filter(c => c === 'release').length, 1)
})

test('a second pointer down cancels the active press before its release', async () => {
  const loader = await loadLoader()
  const { calls, dispatch } = await loader.start()
  dispatch('pointerdown', pointer({ pointerId: 1 }))
  dispatch('pointerdown', pointer({ pointerId: 2, isPrimary: false, pointerType: 'touch' }))
  dispatch('pointerup', pointer({ pointerId: 1 }))
  const cancelAt = calls.indexOf('cancel')
  const releaseAt = calls.indexOf('release')
  assert.ok(cancelAt >= 0, 'the press was not cancelled')
  assert.ok(releaseAt > cancelAt, `cancel ${cancelAt} release ${releaseAt}`)
})

test('page_open_thread sends exactly the thread panel and the root dispatches it', async () => {
  const loader = await loadLoader()
  const { dispatch, listeners } = await loader.start({ id: 'thread-ada' })
  dispatch('pointerdown', pointer())
  dispatch('pointerup', pointer())
  assert.equal(listeners.length, 1)
  assert.equal(listeners[0].type, 'open-panel')
  assert.deepEqual(listeners[0].detail, { kind: 'thread', params: { threadId: 'thread-ada' } })
  assert.deepEqual(Object.keys(listeners[0].detail).sort(), ['kind', 'params'])
  assert.deepEqual(Object.keys(listeners[0].detail.params), ['threadId'])

  const seen = []
  const imports = loader.makeImports({
    gl: {},
    bytes: () => new Uint8Array(new TextEncoder().encode('hello')),
    onQuestion() {},
    onOpen: panel => seen.push(panel),
  })
  imports.page_open_thread(0, 5)
  assert.deepEqual(seen, [{ kind: 'thread', params: { threadId: 'hello' } }])
  assert.deepEqual(Object.keys(seen[0]).sort(), ['kind', 'params'])
})

test('page_open_board sends exactly the Board panel and the root dispatches it', async () => {
  const loader = await loadLoader()
  const { dispatch, listeners } = await loader.start({ openBoard: true })
  dispatch('pointerdown', pointer())
  dispatch('pointerup', pointer())
  assert.equal(listeners.length, 1)
  assert.equal(listeners[0].type, 'open-panel')
  assert.deepEqual(listeners[0].detail, { kind: 'backlog.board', params: {} })
  assert.deepEqual(Object.keys(listeners[0].detail).sort(), ['kind', 'params'])
  assert.deepEqual(Object.keys(listeners[0].detail.params), [])

  const seen = []
  const imports = loader.makeImports({
    gl: {},
    bytes: () => new Uint8Array(new TextEncoder().encode('hello')),
    onQuestion() {},
    onOpen: panel => seen.push(panel),
  })
  imports.page_open_board()
  assert.deepEqual(seen, [{ kind: 'backlog.board', params: {} }])
  assert.deepEqual(Object.keys(seen[0]).sort(), ['kind', 'params'])
  assert.deepEqual(Object.keys(seen[0].params), [])
})

test('a mouse or pen hovers, a finger does not, and pointerleave leaves', async () => {
  const loader = await loadLoader()
  const { dispatch, calls } = await loader.start()
  dispatch('pointermove', pointer({ pointerType: 'touch', offsetX: 20, offsetY: 30 }))
  assert.equal(calls.filter(c => Array.isArray(c) && c[0] === 'point').length, 0)
  dispatch('pointermove', pointer({ pointerType: 'pen', offsetX: 20, offsetY: 30 }))
  assert.deepEqual(calls.filter(c => Array.isArray(c) && c[0] === 'point'), [['point', 20, 30, 800, 500]])
  dispatch('pointermove', pointer({ offsetX: 40, offsetY: 50, buttons: 0 }))
  assert.equal(calls.filter(c => Array.isArray(c) && c[0] === 'point').length, 2)
  dispatch('pointerleave', pointer())
  assert.equal(calls.filter(c => c === 'leave').length, 1)
})

test('the cursor is grabbing while pressed, pointer when clickable, else grab', async () => {
  const loader = await loadLoader()
  const { canvas, dispatch, setPointer } = await loader.start()
  assert.equal(canvas.style.cursor, 'grab')
  setPointer(1)
  assert.equal(canvas.style.cursor, 'pointer')
  dispatch('pointerdown', pointer())
  assert.equal(canvas.style.cursor, 'grabbing')
  setPointer(0)
  assert.equal(canvas.style.cursor, 'grabbing')
  dispatch('pointerup', pointer())
  assert.equal(canvas.style.cursor, 'grab')
  setPointer(1)
  assert.equal(canvas.style.cursor, 'pointer')
  setPointer(0)
  assert.equal(canvas.style.cursor, 'grab')
})

test('the label is text only, hides when asked, and stays inside the view with 8px of margin', async () => {
  const loader = await loadLoader()
  const { label, showName, hideName } = await loader.start({ width: 400, height: 300 })
  let htmlWrites = 0
  Object.defineProperty(label, 'innerHTML', {
    get: () => '',
    set: () => {
      htmlWrites += 1
    },
  })
  const nasty = '<img src=x onerror=alert(1)> & <b>hi</b>'
  showName(nasty, 0.5, 0.5)
  assert.equal(label.textContent, nasty)
  assert.equal(htmlWrites, 0)
  assert.equal(label.style.display, 'block')
  hideName()
  assert.equal(label.style.display, 'none')
  assert.equal(label.textContent, '')

  const long = 'a very long invented title '.repeat(20)
  for (const [x, y] of [
    [0, 0],
    [1, 0],
    [0, 1],
    [1, 1],
    [0.5, 0.5],
  ]) {
    showName(long, x, y)
    const left = parseFloat(label.style.left)
    const top = parseFloat(label.style.top)
    const maxWidth = parseFloat(label.style.maxWidth)
    const width = Math.min(long.length * 10, maxWidth)
    assert.ok(maxWidth <= 320 && maxWidth <= 400 - 16)
    assert.ok(left >= 8 && left + width <= 400 - 8 + 1e-6, `left ${left} width ${width}`)
    assert.ok(top >= 8 && top + 22 <= 300 - 8 + 1e-6, `top ${top}`)
  }

  assert.deepEqual(loader.placeLabel(0, 0, 400, 300, 100, 20), { left: 8, top: 8, maxWidth: 320 })
  const right = loader.placeLabel(1, 1, 400, 300, 100, 20)
  assert.equal(right.left, 292)
  assert.equal(right.top, 272)
  const veryLong = loader.placeLabel(0, 0, 400, 300, 1000, 20)
  assert.equal(veryLong.maxWidth, 320)
  assert.ok(veryLong.left + 320 <= 400 - 8)
  assert.equal(loader.labelMaxWidth(400), 320)
  assert.equal(loader.labelMaxWidth(300), 284)
})

test('the label is measured only when its name or the view size changes', async () => {
  const loader = await loadLoader()
  const { label, canvas, showName, hideName } = await loader.start({ width: 400, height: 300 })
  let measures = 0
  label.getBoundingClientRect = () => {
    measures += 1
    return { width: label.offsetWidth, height: label.offsetHeight }
  }
  showName('An invented title', 0.5, 0.5)
  assert.equal(measures, 1)
  const firstLeft = label.style.left
  showName('An invented title', 0.5, 0.5)
  assert.equal(measures, 1)
  showName('An invented title', 0.7, 0.5)
  assert.equal(measures, 1)
  assert.notEqual(label.style.left, firstLeft)
  showName('An invented title', 0.7, 0.5)
  assert.equal(measures, 1)
  canvas.clientWidth = 300
  canvas.clientHeight = 300
  showName('An invented title', 0.7, 0.5)
  assert.equal(measures, 2)
  assert.equal(label.style.maxWidth, '284px')
  hideName()
  showName('An invented title', 0.7, 0.5)
  assert.equal(measures, 3)
  assert.equal(label.style.display, 'block')
})

test(
  'the custom element event ends in the emitted OpenPanel with real @effect/ui',
  { skip: notrecode === undefined ? 'NOTREcode is not present' : false },
  async () => {
    const loader = await loadLoader()
    const from = (path) => import(pathToFileURL(join(notrecode, path)).href)
    const ui = await from('packages/web-plugin/node_modules/@effect/ui/dist/index.js')
    const html = await from('packages/web-plugin/node_modules/@effect/ui/dist/html/index.js')
    const { Locator } = await from('packages/web-plugin/node_modules/@effect/ui/dist/testing/index.js')
    const { HtmlScene } = await from('packages/web-plugin/node_modules/@effect/ui/dist/html/testing/index.js')
    let officeMount
    const capturedUi = {
      ...ui,
      Mount: {
        ...ui.Mount,
        make: (...args) => {
          officeMount = ui.Mount.make(...args)
          return officeMount
        },
      },
    }
    const module = loader.default({
      Effect: effect.Effect,
      Schema: effect.Schema,
      invoke: () => effect.Effect.succeed({}),
      html,
      ui: capturedUi,
    })
    const program = effect.Effect.gen(function* () {
      const scene = yield* HtmlScene.make(module.component, {})
      scene.expectMount(officeMount)
      scene.fireElement({ events: {} }, Locator.tag('meat-factory-office'), 'open-panel', {
        kind: 'thread',
        params: { threadId: 'thread-real' },
      })
      const emitted = scene.current.emitted
      scene.emitted(...emitted)
      return emitted
    })
    const emitted = await effect.Effect.runPromise(effect.Effect.scoped(program))
    assert.deepEqual(emitted, [{ _tag: 'OpenPanel', kind: 'thread', params: { threadId: 'thread-real' } }])
    assert.deepEqual(Object.keys(emitted[0]).sort(), ['_tag', 'kind', 'params'])
  },
)
