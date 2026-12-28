// `scripts/build.ts` puts this after `officeWasm`, the compiled `src/`, `characterTextures`, the PNGs in
// `assets/blocky-characters`, and `furnitureModels`, the `.glb` files in `assets/furniture-kit` by name, all in base64.

const bytesOf = base64 => Uint8Array.from(atob(base64), char => char.charCodeAt(0))

const office = await WebAssembly.compile(bytesOf(officeWasm))

const furniture = new Map(Object.entries(furnitureModels).map(([name, glb]) => [name, bytesOf(glb)]))

/** `CELL_PIXELS` in `src/page.blood`. */
const cellPixels = 512
const characters = await Promise.all(
  characterTextures.map(png =>
    createImageBitmap(new Blob([bytesOf(png)], { type: 'image/png' }), {
      resizeWidth: cellPixels,
      resizeHeight: cellPixels,
      resizeQuality: 'high',
    }),
  ),
)

/** A canvas with `text` in dark letters on white, from the left, smaller when it would not fit; and how wide the text is. */
const writeSign = (text, width, height) => {
  const canvas = Object.assign(document.createElement('canvas'), { width, height })
  const context = canvas.getContext('2d')
  const use = size => (context.font = `600 ${size}px system-ui, sans-serif`)
  const largest = height * 0.7
  const margin = height * 0.3
  use(largest)
  use(Math.min(largest, (largest * (width - 2 * margin)) / context.measureText(text).width))
  context.fillStyle = '#fff'
  context.fillRect(0, 0, width, height)
  context.fillStyle = '#1d2129'
  context.textBaseline = 'middle'
  context.fillText(text, margin, height / 2)
  return { canvas, written: Math.min(width, Math.ceil(context.measureText(text).width + 2 * margin)) }
}

const LABEL_MARGIN = 8
const LABEL_GAP = 4
const LABEL_MOST_WIDTH = 320

export const labelMaxWidth = viewWidth => Math.max(0, Math.min(LABEL_MOST_WIDTH, viewWidth - 2 * LABEL_MARGIN))

/** Places the name label above a point, or over it near the top edge, inside the view with 8px of margin. */
export const placeLabel = (x, y, viewWidth, viewHeight, labelWidth, labelHeight) => {
  const maxWidth = labelMaxWidth(viewWidth)
  const width = Math.min(Math.max(0, labelWidth), maxWidth)
  const height = Math.max(0, labelHeight)
  const left = Math.min(Math.max(x * viewWidth - width / 2, LABEL_MARGIN), Math.max(LABEL_MARGIN, viewWidth - LABEL_MARGIN - width))
  const top = Math.min(Math.max(y * viewHeight - LABEL_GAP - height, LABEL_MARGIN), Math.max(LABEL_MARGIN, viewHeight - LABEL_MARGIN - height))
  return { left, top, maxWidth }
}

/** The functions `src/page.blood` declares in `WebGl` and `Page`. Blood knows a WebGL object by its place in `objects`. */
export const makeImports = ({
  gl,
  bytes,
  onQuestion,
  onOpen,
  onPointer = () => {},
  onShowName = () => {},
  onHideName = () => {},
}) => {
  const text = (pointer, length) => new TextDecoder().decode(bytes(pointer, length))
  const objects = []
  const keep = object => objects.push(object) - 1
  const model = name => {
    const glb = furniture.get(name)
    if (glb === undefined) throw new Error(`meat-factory: no ${name}.glb in assets/furniture-kit`)
    return glb
  }

  return {
    gl_create_program: () => keep(gl.createProgram()),
    gl_create_shader: kind => keep(gl.createShader(kind)),
    gl_shader_source: (shader, pointer, length) => gl.shaderSource(objects[shader], text(pointer, length)),
    gl_compile_shader: shader => gl.compileShader(objects[shader]),
    gl_attach_shader: (program, shader) => gl.attachShader(objects[program], objects[shader]),
    gl_link_program: program => {
      gl.linkProgram(objects[program])
      if (!gl.getProgramParameter(objects[program], gl.LINK_STATUS)) {
        throw new Error(`meat-factory: ${gl.getProgramInfoLog(objects[program])}`)
      }
    },
    gl_use_program: program => gl.useProgram(objects[program]),
    gl_bind_attrib_location: (program, location, pointer, length) =>
      gl.bindAttribLocation(objects[program], location, text(pointer, length)),
    gl_get_uniform_location: (program, pointer, length) =>
      keep(gl.getUniformLocation(objects[program], text(pointer, length))),
    gl_uniform_matrix4fv: (uniform, pointer, count) =>
      gl.uniformMatrix4fv(objects[uniform], false, new Float32Array(bytes(pointer, count * 4).slice().buffer)),
    gl_uniform1i: (uniform, value) => gl.uniform1i(objects[uniform], value),
    gl_uniform1f: (uniform, value) => gl.uniform1f(objects[uniform], value),
    gl_uniform2f: (uniform, x, y) => gl.uniform2f(objects[uniform], x, y),
    gl_uniform4f: (uniform, x, y, z, w) => gl.uniform4f(objects[uniform], x, y, z, w),
    gl_enable_vertex_attrib_array: location => gl.enableVertexAttribArray(location),
    gl_vertex_attrib_floats: (location, count, stride, offset) =>
      gl.vertexAttribPointer(location, count, gl.FLOAT, false, stride, offset),
    gl_create_buffer: () => keep(gl.createBuffer()),
    gl_bind_buffer: (target, buffer) => gl.bindBuffer(target, objects[buffer]),
    gl_buffer_data: (target, pointer, count, vertexBytes, usage) =>
      gl.bufferData(target, bytes(pointer, count * vertexBytes), usage),
    gl_create_texture: () => keep(gl.createTexture()),
    gl_bind_texture: (target, texture) => gl.bindTexture(target, objects[texture]),
    gl_unbind_texture: () => gl.bindTexture(gl.TEXTURE_2D, null),
    gl_delete_texture: texture => {
      gl.deleteTexture(objects[texture])
      objects[texture] = undefined
    },
    gl_active_texture: unit => gl.activeTexture(gl.TEXTURE0 + unit),
    gl_tex_image_empty: (target, width, height) =>
      gl.texImage2D(target, 0, gl.RGBA, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null),
    gl_tex_sub_image_pixels: (target, x, y, width, height, pointer, length) =>
      gl.texSubImage2D(target, 0, x, y, width, height, gl.RGBA, gl.UNSIGNED_BYTE, bytes(pointer, length)),
    gl_tex_sub_image_character: (target, x, y, character) =>
      gl.texSubImage2D(target, 0, x, y, gl.RGBA, gl.UNSIGNED_BYTE, characters[character]),
    gl_tex_sub_image_text: (target, x, y, width, height, pointer, length) => {
      const { canvas, written } = writeSign(text(pointer, length), width, height)
      gl.texSubImage2D(target, 0, x, y, gl.RGBA, gl.UNSIGNED_BYTE, canvas)
      return written
    },
    gl_tex_parameteri: (target, name, value) => gl.texParameteri(target, name, value),
    gl_generate_mipmap: target => gl.generateMipmap(target),
    gl_create_framebuffer: () => keep(gl.createFramebuffer()),
    gl_delete_framebuffer: framebuffer => {
      gl.deleteFramebuffer(objects[framebuffer])
      objects[framebuffer] = undefined
    },
    gl_bind_framebuffer: framebuffer => gl.bindFramebuffer(gl.FRAMEBUFFER, objects[framebuffer]),
    gl_bind_default_framebuffer: () => gl.bindFramebuffer(gl.FRAMEBUFFER, null),
    gl_framebuffer_texture: texture =>
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, objects[texture], 0),
    gl_framebuffer_complete: () =>
      gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE ? 1 : 0,
    gl_enable: capability => gl.enable(capability),
    gl_disable: capability => gl.disable(capability),
    gl_blend_color: (r, g, b, a) => gl.blendColor(r, g, b, a),
    gl_blend_func: (source, destination) => gl.blendFunc(source, destination),
    gl_color_mask: (r, g, b, a) => gl.colorMask(r !== 0, g !== 0, b !== 0, a !== 0),
    gl_depth_mask: flag => gl.depthMask(flag !== 0),
    gl_clear_color: (r, g, b, a) => gl.clearColor(r, g, b, a),
    gl_viewport: (x, y, width, height) => gl.viewport(x, y, width, height),
    gl_clear: buffers => gl.clear(buffers),
    gl_draw_arrays: (mode, first, count) => gl.drawArrays(mode, first, count),
    page_model_size: (pointer, length) => model(text(pointer, length)).length,
    page_read_model: (pointer, length, into, size) => bytes(into, size).set(model(text(pointer, length))),
    page_ask: (operation, operationLength, input, inputLength, wait, notes, notesLength) =>
      onQuestion({
        operation: text(operation, operationLength),
        input: JSON.parse(text(input, inputLength)),
        wait,
        notes: bytes(notes, notesLength).slice(),
      }),
    page_now: () => BigInt(Date.now()),
    page_open_thread: (pointer, length) =>
      onOpen({ kind: 'thread', params: { threadId: text(pointer, length) } }),
    page_open_board: () => onOpen({ kind: 'backlog.board', params: {} }),
    page_pointer: clickable => onPointer(clickable !== 0),
    page_show_name: (pointer, length, x, y) => onShowName(text(pointer, length), x, y),
    page_hide_name: () => onHideName(),
  }
}

/** Starts an office of its own on `gl`'s canvas, drawn until `close`. */
export const openOffice = async (gl, root, label = null) => {
  const { canvas } = gl
  canvas.style.cursor = 'grab'
  canvas.style.touchAction = 'none'
  canvas.style.userSelect = 'none'
  let question
  let active = null
  let clickable = false
  let shownLabel = null
  const updateCursor = () => {
    canvas.style.cursor = active !== null ? 'grabbing' : clickable ? 'pointer' : 'grab'
  }
  const measureLabel = () => {
    const rect = label.getBoundingClientRect ? label.getBoundingClientRect() : { width: 0, height: 0 }
    return { width: label.offsetWidth || rect.width || 0, height: label.offsetHeight || rect.height || 0 }
  }
  const showName = (name, x, y) => {
    if (label === null) return
    const viewWidth = canvas.clientWidth
    const viewHeight = canvas.clientHeight
    if (
      shownLabel !== null &&
      shownLabel.name === name &&
      shownLabel.x === x &&
      shownLabel.y === y &&
      shownLabel.viewWidth === viewWidth &&
      shownLabel.viewHeight === viewHeight
    ) return
    const remeasure =
      shownLabel === null ||
      shownLabel.name !== name ||
      shownLabel.viewWidth !== viewWidth ||
      shownLabel.viewHeight !== viewHeight
    if (remeasure) {
      label.textContent = name
      label.style.maxWidth = `${labelMaxWidth(viewWidth)}px`
      label.style.display = 'block'
      const size = measureLabel()
      shownLabel = { name, x, y, viewWidth, viewHeight, width: size.width, height: size.height }
    } else {
      shownLabel.x = x
      shownLabel.y = y
    }
    const placed = placeLabel(x, y, viewWidth, viewHeight, shownLabel.width, shownLabel.height)
    label.style.left = `${placed.left}px`
    label.style.top = `${placed.top}px`
  }
  const hideName = () => {
    if (label === null) return
    label.style.display = 'none'
    label.textContent = ''
    shownLabel = null
  }
  const bytes = (pointer, length) => new Uint8Array(exports.memory.buffer, pointer >>> 0, length >>> 0)
  const env = makeImports({
    gl,
    bytes,
    onQuestion: asked => (question = asked),
    onOpen: panel => root.dispatchEvent(new CustomEvent('open-panel', { detail: panel })),
    onPointer: value => {
      clickable = value
      updateCursor()
    },
    onShowName: showName,
    onHideName: hideName,
  })
  const { exports } = await WebAssembly.instantiate(office, { env })

  const alloc = length => {
    const pointer = exports.blood_alloc(length, 16) >>> 0
    if (pointer === 0) throw new Error(`meat-factory: could not allocate ${length} bytes`)
    return pointer
  }
  const state = alloc(exports.office_bytes())
  bytes(state, exports.office_bytes()).fill(0)
  exports.office_open(state)

  const controller = new AbortController()
  const { signal } = controller
  const motion = matchMedia('(prefers-reduced-motion: reduce)')
  const setMotion = () => exports.office_motion(state, motion.matches)
  setMotion()
  motion.addEventListener('change', setMotion, { signal })
  canvas.addEventListener(
    'wheel',
    event => {
      event.preventDefault()
      exports.office_wheel(
        state,
        event.offsetX,
        event.offsetY,
        canvas.clientWidth,
        canvas.clientHeight,
        event.deltaY,
        event.deltaMode,
        event.ctrlKey,
      )
    },
    { passive: false, signal },
  )
  canvas.addEventListener(
    'pointerdown',
    event => {
      if (active !== null) {
        exports.office_cancel(state)
        return
      }
      if (!event.isPrimary || event.button !== 0 || event.ctrlKey) return
      canvas.setPointerCapture(event.pointerId)
      active = event.pointerId
      exports.office_press(state, event.offsetX, event.offsetY, canvas.clientWidth, canvas.clientHeight)
      updateCursor()
    },
    { signal },
  )
  canvas.addEventListener(
    'pointerup',
    event => {
      if (event.pointerId !== active) return
      exports.office_release(state)
      active = null
      if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId)
      updateCursor()
    },
    { signal },
  )
  canvas.addEventListener(
    'pointercancel',
    event => {
      if (event.pointerId !== active) return
      active = null
      exports.office_cancel(state)
      updateCursor()
    },
    { signal },
  )
  canvas.addEventListener(
    'pointermove',
    event => {
      if (event.pointerType !== 'touch') {
        exports.office_point(state, event.offsetX, event.offsetY, canvas.clientWidth, canvas.clientHeight)
      }
      if (event.pointerId !== active || !canvas.hasPointerCapture(event.pointerId)) return
      if ((event.buttons & 1) === 0) {
        active = null
        exports.office_cancel(state)
        if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId)
        updateCursor()
        return
      }
      exports.office_drag(state, event.offsetX, event.offsetY, canvas.clientWidth, canvas.clientHeight)
    },
    { signal },
  )
  canvas.addEventListener(
    'pointerleave',
    () => {
      exports.office_leave(state)
    },
    { signal },
  )
  canvas.addEventListener(
    'lostpointercapture',
    event => {
      if (event.pointerId !== active) return
      active = null
      exports.office_cancel(state)
      updateCursor()
    },
    { signal },
  )
  canvas.addEventListener(
    'dblclick',
    () => {
      exports.office_whole(state)
    },
    { signal },
  )

  let before = performance.now()
  let last = before
  let framedSinceAnswer = false
  let frame = 0
  const draw = now => {
    frame = requestAnimationFrame(draw)
    const width = Math.round(canvas.clientWidth * devicePixelRatio)
    const height = Math.round(canvas.clientHeight * devicePixelRatio)
    if (canvas.width !== width || canvas.height !== height) Object.assign(canvas, { width, height })
    exports.office_frame(state, (now - before) / 1000, width, height)
    before = now
    last = now
    framedSinceAnswer = true
  }
  frame = requestAnimationFrame(draw)

  return {
    question: () => question,
    /** Hands over the server's reply to `question()`, `''` when it gave none; the office then has its next question. */
    answer: reply => {
      const now = performance.now()
      const elapsed = (now - last) / 1000
      const hidden = !framedSinceAnswer
      const given = [question.notes, new TextEncoder().encode(reply)].map(content => {
        const pointer = alloc(content.length + 1)
        bytes(pointer, content.length).set(content)
        return { pointer, length: content.length }
      })
      const seed = Math.floor(Math.random() * 2 ** 32)
      exports.office_answer(state, ...given.flatMap(({ pointer, length }) => [pointer, length]), seed, elapsed)
      last = now
      if (hidden) before = now
      framedSinceAnswer = false
      for (const { pointer, length } of given) exports.blood_free(pointer, length + 1)
    },
    close: () => {
      controller.abort()
      cancelAnimationFrame(frame)
    },
  }
}

export default ({ Effect, Schema, invoke, html, ui }) => {
  const Panel = Schema.Struct({
    kind: Schema.String,
    params: Schema.Record(Schema.String, Schema.Json),
  })
  const Message = ui.UiSchema.TaggedEnum({
    WebGlMissing: {},
    OpenPanel: { kind: Schema.String, params: Schema.Record(Schema.String, Schema.Json) },
  })
  const OfficeElement = html.Html.customElement({
    tag: 'meat-factory-office',
    events: { 'open-panel': Panel },
  })

  const Office = ui.Mount.make('MeatFactoryOffice', { args: {} }, root =>
    Effect.gen(function* () {
      const canvas = root.querySelector('canvas')
      const gl = canvas === null ? null : canvas.getContext('webgl', { antialias: true })
      if (gl === null) return Message.WebGlMissing()
      const opened = yield* Effect.acquireRelease(
        Effect.promise(() => openOffice(gl, root, root.querySelector('[data-meat-factory-name]'))),
        ({ close }) => Effect.sync(close),
      )
      while (true) {
        const { operation, input, wait } = opened.question()
        yield* Effect.sleep(wait)
        const reply = yield* invoke(operation, input).pipe(
          Effect.map(value => JSON.stringify(value)),
          Effect.orElseSucceed(() => ''),
        )
        opened.answer(reply)
      }
    }),
  )

  const events = ui.UiSchema.TaggedEnum({
    OpenPanel: { kind: Schema.String, params: Schema.Record(Schema.String, Schema.Json) },
  })
  const component = html.Html.component({
    name: 'MeatFactory',
    model: Schema.Struct({ webGl: Schema.Boolean }),
    message: Message,
    events,
  }).make({
    init: () => ({ webGl: true }),
    update: {
      WebGlMissing: $ => $.set({ webGl: false }),
      OpenPanel: ($, { kind, params }) => $.emit(events.OpenPanel({ kind, params })),
    },
    view: (h, { webGl }) =>
      webGl
        ? OfficeElement(h)
            .style({ display: 'block', width: '100%', height: '100%', position: 'relative', overflow: 'hidden' })
            .on('open-panel', ({ kind, params }) => Message.OpenPanel({ kind, params }))
            .onMount(Office({}))
            .children(
              h.canvas
                .attr('role', 'img')
                .attr('aria-label', 'An office where working agents are people at their desks, pinned agents stay at their own desk in glass offices against the far wall, also when idle, and idle agents who are not pinned rest in the open break area; a person visits the one they wrote to, or meets in a room when they wrote to several; hover over a person to see their thread name, click to open it; a click on the whiteboard, when it is shown, opens the Board; drag to move over the plan, zoom with the wheel or a pinch, and double-click to see the whole office again')
                .style({ display: 'block', width: '100%', height: '100%' }),
              h.div
                .attr('data-meat-factory-name', '')
                .attr('aria-hidden', 'true')
                .style({
                  position: 'absolute',
                  left: '0',
                  top: '0',
                  display: 'none',
                  maxWidth: 'min(320px, calc(100% - 16px))',
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  font: '13px var(--notre-font-sans, system-ui, sans-serif)',
                  lineHeight: '1.35',
                  padding: '2px 6px',
                  border: '1px solid var(--notre-color-border, var(--notre-color-fg))',
                  borderRadius: '4px',
                  background: 'var(--notre-color-bg)',
                  color: 'var(--notre-color-fg)',
                  pointerEvents: 'none',
                  boxSizing: 'border-box',
                  userSelect: 'none',
                }),
            )
        : h.p
            .attr('role', 'alert')
            .style({ margin: '0', padding: '24px', color: 'var(--notre-color-fg)' })
            .children('The office needs WebGL, which is off in this browser. In Chrome, turn on graphics acceleration in Settings > System, then relaunch.'),
  })
  return { component, events }
}
