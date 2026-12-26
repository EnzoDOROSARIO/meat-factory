// The page's half of the office: a canvas, a clock and the list of agents. `scripts/build.ts` puts this after
// `officeWasm`, the compiled `src/office.blood`, and `characterTextures`, the PNGs in `assets/blocky-characters`, all in
// base64.

const bytesOf = base64 => Uint8Array.from(atob(base64), char => char.charCodeAt(0))

const { instance } = await WebAssembly.instantiate(bytesOf(officeWasm))
const { memory, blood_alloc, blood_free, office_enter, office_step, office_vertices, office_draw } = instance.exports

/** `size_of<Person>()` and `size_of<Vertex>()`, asserted in `src/office.blood`. */
const personBytes = 32
const vertexBytes = 36
/**
 * The grid `src/office.blood` expects in the texture: character `n` in cell `n`, white in the last cell. Cells are half
 * the size of Kenney's textures, which keeps the whole at 4096 pixels, a size every GPU takes.
 */
const cellsAcross = 8
const cellsDown = 4
const cellSize = 512
const characters = await Promise.all(
  characterTextures.map(png =>
    createImageBitmap(new Blob([bytesOf(png)], { type: 'image/png' }), {
      resizeWidth: cellSize,
      resizeHeight: cellSize,
      resizeQuality: 'high',
    }),
  ),
)

/** How often the page asks who is working. */
const refreshEvery = '2 seconds'
/** A tab that was hidden resumes where it was instead of jumping ahead. */
const longestStep = 0.1

const vertexShader = `
attribute vec4 position;
attribute vec3 color;
attribute vec2 place;
varying vec3 shade;
varying vec2 texel;
void main() { gl_Position = position; shade = color; texel = place; }`

const fragmentShader = `
precision mediump float;
varying vec3 shade;
varying vec2 texel;
uniform sampler2D characters;
void main() { gl_FragColor = vec4(shade * texture2D(characters, texel).rgb, 1.0); }`

const alloc = bytes => {
  const pointer = blood_alloc(bytes, 16) >>> 0
  if (pointer === 0) throw new Error(`meat-factory: could not allocate ${bytes} bytes`)
  return pointer
}

/** Everyone in the office, in the module's memory: slot `n` of the array at `pointer()` is the agent `agents[n]`. */
const makeCrowd = () => {
  let room = 16
  let people = alloc(room * personBytes)
  let agents = []

  const slot = index => people + index * personBytes
  const copy = (to, from, bytes) => new Uint8Array(memory.buffer).copyWithin(to, from, from + bytes)

  return {
    pointer: () => people,
    count: () => agents.length,
    /** People still in `present` stay where they are, the others leave, and new ones come in. */
    update: present => {
      const wanted = new Set(present)
      for (let index = agents.length - 1; index >= 0; index--) {
        if (wanted.delete(agents[index])) continue
        const last = agents.length - 1
        copy(slot(index), slot(last), personBytes)
        agents[index] = agents[last]
        agents.pop()
      }
      const total = agents.length + wanted.size
      if (total > room) {
        const larger = alloc(total * 2 * personBytes)
        copy(larger, people, agents.length * personBytes)
        blood_free(people, room * personBytes)
        people = larger
        room = total * 2
      }
      for (const agent of wanted) {
        office_enter(slot(agents.length), 1, Math.floor(Math.random() * 2 ** 32))
        agents.push(agent)
      }
    },
    close: () => blood_free(people, room * personBytes),
  }
}

const makeProgram = gl => {
  const program = gl.createProgram()
  for (const [type, source] of [
    [gl.VERTEX_SHADER, vertexShader],
    [gl.FRAGMENT_SHADER, fragmentShader],
  ]) {
    const shader = gl.createShader(type)
    gl.shaderSource(shader, source)
    gl.compileShader(shader)
    gl.attachShader(program, shader)
  }
  gl.linkProgram(program)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(`meat-factory: ${gl.getProgramInfoLog(program)}`)
  return program
}

/** Puts every character in one texture, so that one draw call shows them all. */
const uploadCharacters = gl => {
  const { TEXTURE_2D: target, RGBA, UNSIGNED_BYTE } = gl
  gl.bindTexture(target, gl.createTexture())
  gl.texImage2D(target, 0, RGBA, cellsAcross * cellSize, cellsDown * cellSize, 0, RGBA, UNSIGNED_BYTE, null)
  characters.forEach((image, n) => {
    const x = (n % cellsAcross) * cellSize
    const y = Math.floor(n / cellsAcross) * cellSize
    gl.texSubImage2D(target, 0, x, y, RGBA, UNSIGNED_BYTE, image)
  })
  const white = new Uint8Array(cellSize * cellSize * 4).fill(255)
  const [x, y] = [(cellsAcross - 1) * cellSize, (cellsDown - 1) * cellSize]
  gl.texSubImage2D(target, 0, x, y, cellSize, cellSize, RGBA, UNSIGNED_BYTE, white)
  gl.generateMipmap(target)
  gl.texParameteri(target, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
}

/** Draws the office on `gl`'s canvas until `close`. */
const openOffice = gl => {
  const canvas = gl.canvas
  const program = makeProgram(gl)
  gl.useProgram(program)
  gl.enable(gl.DEPTH_TEST)
  uploadCharacters(gl)
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
  for (const [name, size, offset] of [
    ['position', 4, 0],
    ['color', 3, 16],
    ['place', 2, 28],
  ]) {
    const location = gl.getAttribLocation(program, name)
    gl.enableVertexAttribArray(location)
    gl.vertexAttribPointer(location, size, gl.FLOAT, false, vertexBytes, offset)
  }

  const crowd = makeCrowd()
  let vertices = { pointer: 0, count: 0 }
  let before = performance.now()
  let frame = 0

  const draw = now => {
    frame = requestAnimationFrame(draw)
    const step = Math.min((now - before) / 1000, longestStep)
    before = now
    if (step > 0) office_step(crowd.pointer(), crowd.count(), step)

    const width = Math.round(canvas.clientWidth * devicePixelRatio)
    const height = Math.round(canvas.clientHeight * devicePixelRatio)
    if (width === 0 || height === 0) return
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width
      canvas.height = height
    }

    const count = office_vertices(crowd.count()) >>> 0
    if (count > vertices.count) {
      if (vertices.count > 0) blood_free(vertices.pointer, vertices.count * vertexBytes)
      vertices = { pointer: alloc(count * vertexBytes), count }
    }
    office_draw(crowd.pointer(), crowd.count(), width / height, vertices.pointer, count)

    gl.viewport(0, 0, width, height)
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT)
    gl.bufferData(gl.ARRAY_BUFFER, new Uint8Array(memory.buffer, vertices.pointer, count * vertexBytes), gl.STREAM_DRAW)
    gl.drawArrays(gl.TRIANGLES, 0, count)
  }
  frame = requestAnimationFrame(draw)

  return {
    update: crowd.update,
    close: () => {
      cancelAnimationFrame(frame)
      crowd.close()
      if (vertices.count > 0) blood_free(vertices.pointer, vertices.count * vertexBytes)
    },
  }
}

/** The threads of these runs' agents. One agent per thread: a run of another kind (a trigger, a landing) is nobody. */
const agentsOfRuns = runs =>
  runs
    .filter(run => run.kind === 'agent.turn' || (run.kind.startsWith('agent.external.') && run.agent !== undefined))
    .map(run => run.threadId)
    .filter(thread => typeof thread === 'string')

/**
 * Reads the threads whose agent is in the office: the working ones, and the ones the viewer pinned.
 *
 * - A subagent that a CLI (Claude Code) started by itself has a thread but no run, so `runs.list` misses it:
 *   `threads.counts` names the subagents that work or wait, and their facts say which of the two.
 * - No operation lists the pinned threads, and asking every thread for its facts is too much for every refresh, so that
 *   happens only when the number of pins changes or a pinned thread no longer is.
 */
const makePresentThreads = ({ Effect, invoke }) => {
  let pinned = []
  let pinnedCount = 0

  const factsOf = threads =>
    Effect.gen(function* () {
      const found = []
      for (let from = 0; from < threads.length; from += 100) {
        const { facts } = yield* invoke('threads.facts', { threads: threads.slice(from, from + 100) })
        found.push(...facts)
      }
      return found
    })

  const pinnedIn = facts => facts.filter(fact => fact.pinned).map(fact => fact.thread)

  const allThreads = Effect.gen(function* () {
    const ids = []
    let cursor = null
    do {
      const page = yield* invoke('threads.list', { limit: 200, ...(cursor === null ? {} : { cursor }) })
      ids.push(...page.threads.map(thread => thread.id))
      cursor = page.next
    } while (cursor !== null)
    return ids
  })

  return Effect.gen(function* () {
    const runs = yield* invoke('runs.list', { states: ['running'], limit: 1000 })
    const counts = yield* invoke('threads.counts', {})
    const subagents = counts.activeSubagents.map(subagent => subagent.thread)
    const facts = yield* factsOf([...new Set([...pinned, ...subagents])])

    const stillPinned = new Set(pinnedIn(facts))
    if (counts.pinned !== pinnedCount || !pinned.every(thread => stillPinned.has(thread))) {
      pinned = counts.pinned === 0 ? [] : pinnedIn(yield* factsOf(yield* allThreads))
      pinnedCount = counts.pinned
    }

    const working = facts.filter(fact => fact.state === 'working').map(fact => fact.thread)
    return [...new Set([...agentsOfRuns(runs), ...working, ...pinned])]
  })
}

export default ({ Effect, Schema, invoke, html, ui }) => {
  const Message = ui.UiSchema.TaggedEnum({ WebGlMissing: {} })

  const Office = ui.Mount.make('MeatFactoryOffice', { args: {} }, canvas =>
    Effect.gen(function* () {
      const gl = canvas.getContext('webgl', { antialias: true })
      if (gl === null) return Message.WebGlMissing()
      const office = yield* Effect.acquireRelease(
        Effect.sync(() => openOffice(gl)),
        opened => Effect.sync(() => opened.close()),
      )
      // A read that fails (the server restarts) keeps everyone walking until the next one answers.
      const refresh = makePresentThreads({ Effect, invoke }).pipe(
        Effect.map(threads => office.update(threads)),
        Effect.ignore,
      )
      return yield* refresh.pipe(Effect.andThen(Effect.sleep(refreshEvery)), Effect.forever)
    }),
  )

  const events = ui.UiSchema.TaggedEnum({})
  const component = html.Html.component({
    name: 'MeatFactory',
    model: Schema.Struct({ webGl: Schema.Boolean }),
    message: Message,
    events,
  }).make({
    init: () => ({ webGl: true }),
    update: { WebGlMissing: $ => $.set({ webGl: false }) },
    view: (h, { webGl }) =>
      webGl
        ? h.canvas
            .attr('role', 'img')
            .attr('aria-label', 'An office where every working or pinned agent is a person walking around')
            .style({ display: 'block', width: '100%', height: '100%' })
            .onMount(Office({}))
        : h.p
            .attr('role', 'alert')
            .style({ margin: '0', padding: '24px', color: 'var(--notre-color-fg)' })
            .children('The office needs WebGL, which is off in this browser. In Chrome, turn on graphics acceleration in Settings > System, then relaunch.'),
  })
  return { component, events }
}
