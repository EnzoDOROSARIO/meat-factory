# meat-factory

A [NOTREcode](https://github.com/astahmer/notrecode) plugin with one full view: an office where every working agent is a
person walking around, each a random character. An agent that starts a turn walks in, and leaves when the turn ends.
The agents of the threads you pinned are always there, also when idle.

| Path | What it is |
| --- | --- |
| `src/office.blood` | The office, in [Blood](https://github.com/anomalyco/blood): who is in it, where people walk and the triangles to draw |
| `src/presence.blood` | Which agents are in the office: what to ask the server, every 2 seconds, and what its replies mean |
| `src/page.blood` | The WebGL calls, the shaders, and the functions the page calls |
| `web/loader.js` | What a browser only lets JavaScript do: start the WebAssembly, pass its WebGL calls and questions on, decode the textures, and give NOTREcode the view |
| `assets/blocky-characters/` | The 18 characters' textures, from Kenney's [Blocky Characters](https://kenney.nl/assets/blocky-characters) (CC0) |
| `plugin/` | The NOTREcode plugin; `plugin/ui/office.js` is built |
| `scripts/build.ts` | Blood → WebAssembly, put with the textures and `web/loader.js` in one file |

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
