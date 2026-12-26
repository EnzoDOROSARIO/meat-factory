# meat-factory

A [NOTREcode](https://github.com/astahmer/notrecode) plugin with one full view: an office where every agent is a person, each a
random character. Everyone has a desk: who works sits at it, who is idle walks around. Drag the plan to move over
it, zoom with the wheel, a two-finger scroll or a trackpad pinch in Chrome, and double-click to see the whole office again.

- The office is one open space, without walls between the projects.
- A thread leads an island of desks in the open space when it has a direct subagent in the office, or when it has no
  parent in the office. A thread that leads no island sits at its direct parent's. A thread that had subagents keeps its
  own island while it stays in the office, unless it gets pinned. The rug under an island has the project's colour, in
  one of two shades so that neighbours differ, and a sign above it says the project's name. Every island has an aisle on
  its left and on its right; islands of one project stand near each other when there is space.
- A pinned thread sits in its own office behind glass walls, without a sign. Its direct subagents that lead no island of
  their own share an island in the open space when they are of the same project.

Who works sits at their desk and who rests walks around. A thread works while its agent works, and while a thread
below it, at any depth, works or waits; a subagent counts as working while it waits, and the threads above it work too.
When neither it nor anything below it works any more, a thread that had something below it works on for 15 rounds
(about 30 seconds), then the usual rules apply. A thread rests when it does not work and is either pinned or an idle
thread the thread list shows under "Earlier" that is not done, snoozed or archived. Done, snoozed or archived threads
are not in the office, unless they are pinned, work, or are held by the delay. NOTREcode counts a thread as done when
nothing was written in it for a while (6 hours, unless you changed that). The open space grows with its islands, and
offices come and go with the pinned threads, for up to 256 people.

| Path | What it is |
| --- | --- |
| `src/office.blood` | The people, in [Blood](https://github.com/anomalyco/blood): who has which desk, who walks where, and how they look doing it |
| `src/plan.blood` | The floor plan: the open space with its islands, the offices, and where one can walk |
| `src/furniture.blood` | The walls, the desks, the signs and the other furniture |
| `src/model.blood` | Reads Kenney's furniture models (`.glb`) |
| `src/geometry.blood` | Points, light, the camera's eye and matrix, and the floor point under a place of the view |
| `src/view.blood` | The chosen view: zooming, dragging and automatic framing of the whole office |
| `src/presence.blood` | Which agents are in the office: what to ask the server, every 2 seconds, and what its replies mean |
| `src/page.blood` | The WebGL calls, the shaders, and the functions the page calls |
| `web/loader.js` | What a browser only lets JavaScript do: start the WebAssembly, pass its WebGL calls, questions and pointer and wheel events on, hand over the textures and models, and give NOTREcode the view |
| `assets/blocky-characters/` | The 18 characters' textures, from Kenney's [Blocky Characters](https://kenney.nl/assets/blocky-characters) (CC0) |
| `assets/furniture-kit/` | The furniture the office uses, from Kenney's [Furniture Kit](https://kenney.nl/assets/furniture-kit) 2.0 (CC0), copied from [RetroQUEST](https://github.com/RetroDECK/RetroQUEST/tree/dfa19a5602a31f64bd890d15279a61f43b127328/assets/kenney_furniture-kit) |
| `plugin/` | The NOTREcode plugin; `plugin/ui/office.js` is built |
| `scripts/build.ts` | Blood → WebAssembly, put with the textures, the models and `web/loader.js` in one file |

The page has to allow WebAssembly: NOTREcode's `script-src` needs `'wasm-unsafe-eval'` (`plugins/web-app/src/route.ts`).
Without it the view shows an error instead of the office.

## Build

Needs Blood, Node 24 and a linker for WebAssembly: `wasm-ld`, or a Rust toolchain, whose `rust-lld` the build uses.

```sh
node scripts/build.ts
blood test
```

## Use

Add the `plugin` folder to NOTREcode's plugin directories, next to the ones already there:

```sh
notre config get plugins.directories
notre config set plugins.directories '["/path/to/meat-factory/plugin"]'
```

Then press ⌘K and open "Meat factory". It needs WebGL: in a browser without it, the view says so instead of
showing the office.
