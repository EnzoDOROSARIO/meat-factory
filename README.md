# meat-factory

A [NOTREcode](https://github.com/astahmer/notrecode) plugin with one full view: an office where every agent is a person, each a
random character. Everyone has a desk: who works sits at it, who is idle and not pinned rests in the open break area, and who
is pinned and idle stays at their office desk. People come in and go out through the door onto the porch. When an agent
writes to one other, the sender walks to their side for a short visit, or both stay at their desks when they share an
island; when it writes to several, they meet in a meeting room for a short moment; while they talk, a small bubble with
three dots shows above each of their heads. Only each message's sender, recipients and time are used, never its text.
Drag the plan to move over it, zoom with the wheel, a two-finger scroll or a trackpad pinch in Chrome, and double-click
to see the whole office again.

- The office is one open space, without walls between the projects.
- A thread that is not pinned leads an island of desks in the open space when it has no parent in the office, has
  started subagents (in the office or by the server's count), or has a project of its own that is not its parent's (a
  parent without a project counts as another project); otherwise it sits at its direct parent's, and a thread without a
  project stays with its parent. One that has started subagents keeps its own island while it stays in the office,
  unless it gets pinned. The rug under an island has the project's colour, in one of two shades so that neighbours
  differ, and a sign above it says the project's name when it has one; an island without a project has no sign. Every
  island has an aisle on its left and on its right; islands of one project stand near each other when there is space.
- A pinned thread sits in its own office behind glass walls, without a sign. Its direct subagents that lead no island of
  their own share an island in the open space when they are of the same project.
- The pinned threads' glass offices stand in one row against the far wall, from the far left corner. The break area is
  open floor beside them along the same wall, without walls of its own; it has sofas, armchairs, rugs, small tables,
  counters and a coffee corner, with a place of one's own for everyone who is not pinned. The two meeting rooms stand
  one behind the other in the bottom right corner, room 0 nearest the building's near right corner, sharing one glass
  wall; their doors are both on the left and face the islands, with a passage along the left of the block that joins
  the passage in front of the offices and break area and the passages between the islands. The open space and its
  islands lie below the offices and break area, to the left of the meeting block, with the entrance door on the left
  wall.

Who works sits at their desk, other idle people rest in the open break area, and pinned people stay at their own desk
also when idle. A thread works while its agent works, and while a thread below it, at any depth, works or waits; a
subagent counts as working while it waits, and the threads above it work too, except a lead parked waiting on a timer,
which rests. When neither it nor anything below it works any more, a thread that had something below it works on for
15 rounds (about 30 seconds), then the usual rules apply. A pinned thread rests at its desk. An unpinned top-level
thread rests when it is idle and has not been done, settled, snoozed, archived, emptied or failed. A plain executor,
a subagent whose parent is in the same project and that has no subagents of its own, rests in the break area until
15 minutes after its last activity, then leaves by the door; new activity starts that limit again, and new work takes
it back to its desk on its team's island. A lead, a subagent with a parent in another project or with subagents of its
own, rests in the break area like a top-level thread until the server settles it, and also while it waits on a timer.
Done, settled, snoozed, archived, empty or failed threads are not in the office, unless they are pinned, work, or are
held by the delay. NOTREcode settles a thread when nothing was written in it for a while (6 hours, unless you changed
that). The open space grows with its islands, and offices come and go with the pinned threads, for up to 256 people.

| Path | What it is |
| --- | --- |
| `src/office.blood` | The people, in [Blood](https://github.com/anomalyco/blood): who has which desk, who rests where, how they walk over the ways, and how they look doing it |
| `src/plan.blood` | The floor plan: the open space with its islands, the open break area, the pinned offices against the far wall, the meeting rooms, the walls, and the ways between them |
| `src/furniture.blood` | The walls, the desks, the signs and the other furniture |
| `src/errands.blood` | Visits and meetings: who goes where, and for how long |
| `src/errand_people.blood` | Who walks on an errand, beside whom, and when they arrive |
| `src/talk.blood` | The speech bubbles above people who talk: who has one, their three dots, and how a bubble makes room for a sign |
| `src/meeting.blood` | The meeting rooms: furniture, places, doors and ways |
| `src/mail.blood` | Which messages agents sent, gathered into errands |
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
