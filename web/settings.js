export default api => {
  const Message = api.ui.UiSchema.TaggedEnum({
    Read: { whiteboard: api.Schema.Boolean, boardOn: api.Schema.Boolean, generation: api.Schema.Number },
    Failed: { source: api.Schema.Literals(['read', 'save']), message: api.Schema.String, generation: api.Schema.optionalKey(api.Schema.Number) },
    Refresh: {},
    Toggled: {},
    Saved: { whiteboard: api.Schema.Boolean, boardOn: api.Schema.Boolean },
  })
  const Events = api.ui.UiSchema.TaggedEnum({})
  const Model = api.Schema.Struct({
    loaded: api.Schema.Boolean,
    whiteboard: api.Schema.Boolean,
    boardOn: api.Schema.Boolean,
    busy: api.Schema.Boolean,
    readError: api.Schema.String,
    saveError: api.Schema.String,
    generation: api.Schema.Number,
  })

  const wordsOf = (error, fallback) => {
    if (error !== null && typeof error === 'object') {
      if (typeof error.message === 'string' && error.message !== '') return error.message
      if (error.error !== null && typeof error.error === 'object' && typeof error.error.message === 'string' && error.error.message !== '') {
        return error.error.message
      }
    }
    return fallback
  }

  class Load extends api.ui.Command.Service()('meat-factory-settings/Load', {
    args: { generation: api.Schema.Number },
    success: Message,
    mode: 'switch',
  }) {}
  class Poll extends api.ui.Command.Service()('meat-factory-settings/Poll', { args: {}, success: Message, mode: 'switch' }) {}
  class Save extends api.ui.Command.Service()('meat-factory-settings/Save', {
    args: { whiteboard: api.Schema.Boolean },
    success: Message,
    mode: 'switch',
  }) {}

  Load.layer = Load.toLayer(
    api.Effect.succeed(({ generation }) =>
      api.invoke('meat-factory.options', {}).pipe(
        api.Effect.match({
          onSuccess: value =>
            Message.Read({
              whiteboard: value?.whiteboard === true,
              boardOn: value?.boardOn === true,
              generation,
            }),
          onFailure: error =>
            Message.Failed({
              source: 'read',
              message: wordsOf(error, 'Could not read the whiteboard option.'),
              generation,
            }),
        }),
      ),
    ),
  )
  Poll.layer = Poll.toLayer(
    api.Effect.succeed(() => api.Effect.as(api.Effect.sleep('2 seconds'), Message.Refresh())),
  )
  Save.layer = Save.toLayer(
    api.Effect.succeed(({ whiteboard }) =>
      api.invoke('meat-factory.setOptions', { whiteboard }).pipe(
        api.Effect.match({
          onSuccess: value =>
            Message.Saved({
              whiteboard: value?.whiteboard === true,
              boardOn: value?.boardOn === true,
            }),
          onFailure: error =>
            Message.Failed({
              source: 'save',
              message: wordsOf(error, 'Could not change the whiteboard option.'),
            }),
        }),
      ),
    ),
  )

  const buttonStyle = disabled => ({
    display: 'inline-flex',
    alignItems: 'center',
    gap: 'var(--notre-space-1, 8px)',
    minHeight: '32px',
    padding: '0',
    borderWidth: '0',
    backgroundColor: 'transparent',
    color: 'var(--notre-color-fg-muted)',
    font: 'inherit',
    fontSize: 'var(--notre-text-xs, 12px)',
    cursor: disabled ? 'default' : 'pointer',
    opacity: disabled ? '0.6' : '1',
  })

  const trackStyle = on => ({
    position: 'relative',
    flex: 'none',
    width: '32px',
    height: '18px',
    borderRadius: 'var(--notre-radius-full, 999px)',
    backgroundColor: on ? 'var(--notre-color-control-on)' : 'var(--notre-color-border-strong)',
    transitionProperty: 'background-color',
    transitionDuration: 'var(--notre-duration-fast, 120ms)',
    transitionTimingFunction: 'var(--notre-ease-out, ease)',
  })

  const knobStyle = on => ({
    position: 'absolute',
    top: '2px',
    left: '2px',
    width: '14px',
    height: '14px',
    borderRadius: 'var(--notre-radius-round, 50%)',
    backgroundColor: 'var(--notre-color-bg-raised)',
    boxShadow: 'var(--notre-elevation-control, none)',
    transform: on ? 'translateX(14px)' : 'translateX(0)',
    transitionProperty: 'transform',
    transitionDuration: 'var(--notre-duration-fast, 120ms)',
    transitionTimingFunction: 'var(--notre-ease-out, ease)',
  })

  const errorStyle = {
    margin: '0',
    color: 'var(--notre-color-danger-ink)',
    fontSize: 'var(--notre-text-sm, 13px)',
  }

  const Definition = api.html.Html.component({
    name: 'MeatFactorySettings',
    model: Model,
    message: Message,
    events: Events,
  }).make({
    init: $ =>
      $.set({
        loaded: false,
        whiteboard: false,
        boardOn: false,
        busy: false,
        readError: '',
        saveError: '',
        generation: 0,
      }).run(Load.make({ generation: 0 })),
    update: {
      Read: ($, { whiteboard, boardOn, generation }) =>
        (generation !== $.model.generation
          ? $
          : $.evolve({
              loaded: true,
              whiteboard: $.model.busy ? $.model.whiteboard : whiteboard,
              boardOn: $.model.busy ? $.model.boardOn : boardOn,
              readError: '',
            })
        ).run(Poll.make()),
      Failed: ($, { source, message, generation }) =>
        (source === 'read'
          ? generation !== $.model.generation
            ? $
            : $.evolve({ readError: message })
          : $.evolve({ busy: false, saveError: message })
        ).run(Poll.make()),
      Refresh: $ => $.run(Load.make({ generation: $.model.generation })),
      Toggled: $ => {
        if ($.model.busy || !$.model.loaded || (!$.model.boardOn && !$.model.whiteboard)) return $
        return $.evolve({ busy: true, saveError: '' }).run(Save.make({ whiteboard: !$.model.whiteboard }))
      },
      Saved: ($, { whiteboard, boardOn }) =>
        $.evolve({
          loaded: true,
          whiteboard,
          boardOn,
          busy: false,
          readError: '',
          saveError: '',
          generation: $.model.generation + 1,
        }).run(Poll.make()),
    },
    view: (h, model) => {
      const disabled = !model.loaded || model.busy || (!model.boardOn && !model.whiteboard)
      const note = !model.loaded || model.boardOn
        ? null
        : model.whiteboard
          ? 'Hidden while the Board plugin is off.'
          : 'Turn on the Board plugin to use the whiteboard.'
      return h.div
        .attr('data-meat-factory-settings', '')
        .attr('data-loaded', String(model.loaded))
        .attr('data-whiteboard', String(model.whiteboard))
        .attr('data-board-on', String(model.boardOn))
        .style({ display: 'flex', flexDirection: 'column', gap: 'var(--notre-space-1, 8px)' })
        .children(
          h.div
            .style({
              display: 'grid',
              gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 260px)',
              alignItems: 'center',
              columnGap: 'var(--notre-space-4, 32px)',
              rowGap: 'var(--notre-space-1, 8px)',
              paddingBlock: 'var(--notre-space-2, 16px)',
            })
            .children(
              h.div
                .style({ display: 'flex', flexDirection: 'column', gap: 'var(--notre-space-0-5, 4px)', minWidth: '0' })
                .children(
                  h.label
                    .attr('for', 'meat-factory-whiteboard')
                    .attr('data-meat-factory-label', '')
                    .style({
                      color: 'var(--notre-color-fg)',
                      fontSize: 'var(--notre-text-md, 13px)',
                      fontWeight: 'var(--notre-weight-medium, 500)',
                      overflowWrap: 'anywhere',
                    })
                    .children('Whiteboard'),
                  h.span
                    .attr('data-meat-factory-description', '')
                    .style({
                      maxWidth: '72ch',
                      color: 'var(--notre-color-fg-muted)',
                      fontSize: 'var(--notre-text-sm, 13px)',
                      lineHeight: 'normal',
                    })
                    .children('Shows the Board as a whiteboard with post-its. Agents walk to it when they change a card.'),
                ),
              h.div
                .style({ display: 'flex', alignItems: 'flex-start', justifyContent: 'flex-end', minWidth: '0' })
                .children(
                  h.button
                    .attr('type', 'button')
                    .attr('role', 'switch')
                    .attr('id', 'meat-factory-whiteboard')
                    .attr('aria-checked', String(model.whiteboard))
                    .attr('aria-label', 'Whiteboard')
                    .attr('disabled', disabled ? '' : undefined)
                    .attr('data-meat-factory-switch', '')
                    .style(buttonStyle(disabled))
                    .on('click', Message.Toggled())
                    .children(
                      h.span
                        .attr('aria-hidden', 'true')
                        .style(trackStyle(model.whiteboard))
                        .children(h.span.style(knobStyle(model.whiteboard))),
                      h.span.children(model.whiteboard ? 'On' : 'Off'),
                    ),
                ),
            ),
          ...(note === null
            ? []
            : [
                h.p
                  .attr('data-meat-factory-note', '')
                  .style({
                    margin: '0',
                    maxWidth: '72ch',
                    color: 'var(--notre-color-fg-muted)',
                    fontSize: 'var(--notre-text-sm, 13px)',
                    lineHeight: 'normal',
                  })
                  .children(note),
              ]),
          ...(model.readError === ''
            ? []
            : [
                h.p
                  .attr('role', 'alert')
                  .attr('data-meat-factory-error', 'read')
                  .style(errorStyle)
                  .children(model.readError),
              ]),
          ...(model.saveError === ''
            ? []
            : [
                h.p
                  .attr('role', 'alert')
                  .attr('data-meat-factory-error', 'save')
                  .style(errorStyle)
                  .children(model.saveError),
              ]),
        )
    },
  })

  return {
    component: Definition.pipe(api.ui.Component.provide([Load.layer, Poll.layer, Save.layer])),
    events: Events,
  }
}
