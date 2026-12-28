import assert from 'node:assert/strict'
import { test } from 'node:test'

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
  const start = async ({ id = 'thread-ada', onOpen, width = 800, height = 500 } = {}) => {
    const calls = []
    const listeners = []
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
      offsetWidth: 120,
      offsetHeight: 22,
      clientWidth: 120,
      clientHeight: 22,
      getBoundingClientRect() {
        return { width: this.offsetWidth, height: this.offsetHeight }
      },
    }
    instantiate = async (module, { env }) => {
      const buffer = new ArrayBuffer(65536)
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
            const text = new TextEncoder().encode(id)
            new Uint8Array(buffer, 100, text.length).set(text)
            env.page_open_thread(100, text.length)
          },
          office_frame: () => {},
          office_answer: () => {},
        },
      }
    }
    const controller = await module.openOffice(gl, root, label)
    return { controller, canvas, gl, root, label, calls, listeners, dispatch: canvas.dispatch.bind(canvas) }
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
  cancelled.dispatch('pointerup', pointer())
  assert.equal(cancelled.calls.filter(c => c === 'release').length, 0)
  cancelled.dispatch('pointerdown', pointer())
  cancelled.dispatch('lostpointercapture', pointer())
  assert.equal(cancelled.calls.filter(c => c === 'release').length, 0)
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

test('page_open_thread sends exactly the thread panel and the root dispatches it', async () => {
  const loader = await loadLoader()
  const { dispatch, listeners } = await loader.start({ id: 'thread-ada' })
  dispatch('pointerdown', pointer())
  dispatch('pointerup', pointer())
  assert.equal(listeners.length, 1)
  assert.equal(listeners[0].type, 'open-thread')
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
