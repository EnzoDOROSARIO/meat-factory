# meat-factory

A [NOTREcode](https://github.com/astahmer/notrecode) plugin where every agent is a little person in a 3D office.

![The whole office: desks, glass offices, break area and meeting rooms](docs/images/office.webp)

## What you see

### Teams at their desks

Agents of the same project sit together at a group of desks. The sign above a group shows its project's name; a group without a project has no sign. Agents who are working sit at their desk.

![Agents of four projects at their desks, each group under its project sign](docs/images/teams.webp)

### Agents who write to each other

When an agent writes to one other, the sender walks to the other's side; agents who share a group of desks stay at theirs. A bubble with three dots shows above each while they talk.

![An agent walking to a colleague and both talking with three-dot bubbles](docs/images/visit.webp)

### Meetings

When an agent writes to several recipients, they meet in a meeting room.

![Agents talking around the table in a meeting room](docs/images/meeting.webp)

### Break area

Idle agents who are not pinned rest in the break area.

![Idle agents resting on sofas and armchairs in the break area](docs/images/break-area.webp)

### Pinned threads

Pinned threads have their own glass office and stay there when idle.

![Pinned threads in their glass offices against the far wall](docs/images/pinned.webp)

### Whiteboard (optional)

NOTREcode's Board in miniature on the wall by the door: one post-it for each card, one column and one colour for each state. It follows the Board by itself, and a full column ends in a pile. No text of a card is shown.

When an agent changes a card, its character walks to the whiteboard, shows the three dots for a moment while the post-its change, and goes back to what it was doing; changes made close together make one visit. A change made by a person in the page, or with the `notre` command in a shell, gives no visit.

![An agent in front of the whiteboard with three dots above its head](docs/images/whiteboard.webp)

Turn it on in **Settings > Plugins > Meat factory > Whiteboard**. It is off by default and needs the Board plugin.

A click on the whiteboard opens NOTREcode's Board in a new tab next to the office; when the Board is already open, that tab comes forward instead.

### Moving around

People come in and leave by the door. Hover over a person to see the title of their thread, and click them or tap them with a finger to open their thread as a tab next to the office. Drag to move over the office, zoom with the wheel, a two-finger scroll or a trackpad pinch in Chrome, and double-click to see the whole office again.

## Install

Requirements:

- NOTREcode from its `main` branch, 26 December 2026 or later. The released versions up to now (0.0.3, 0.1.0) cannot show the office: their page does not allow WebAssembly. To run NOTREcode from source, follow [Work from a checkout](https://github.com/astahmer/NOTREcode/blob/main/CONTRIBUTING.md#work-from-a-checkout); when you do, run the commands on this page from that checkout with `node apps/cli/src/main.ts` in place of `notre`.
- [Blood](https://github.com/anomalyco/blood), tested with 0.0.30.
- Node 24 or newer.
- A WebAssembly linker: `wasm-ld` (for example `brew install lld` on macOS) or [Rust](https://rust-lang.org/tools/install/) 1.84 or newer, whose default toolchain includes `rust-lld`.

1. Get and build:

```sh
git clone https://github.com/EnzoDOROSARIO/meat-factory.git
node meat-factory/scripts/build.ts
```

Keep the clone where it is: NOTREcode loads the plugin from it.

2. Add the folder. Check the list:

```sh
notre config get plugins.directories
```

When nothing is set, it prints `plugins.directories = []`. In that case, run:

```sh
notre config set plugins.directories '["/path/to/meat-factory/plugin"]'
```

If the list already has a folder, keep it and add the new one, for example:

```sh
notre config set plugins.directories '["/folder/already/there", "/path/to/meat-factory/plugin"]'
```

Replace `/path/to/meat-factory/plugin` with the full path to the clone's `plugin` folder.

3. Open the office. Open the NOTREcode web UI, press ⌘K (Ctrl+K on Windows and Linux), type `Meat factory` and press Enter. The office needs WebGL: in a browser without it, the view says so instead of showing the office.

### Update

```sh
git -C meat-factory pull
node meat-factory/scripts/build.ts
```

Reload the NOTREcode page and open Meat factory again. No server restart is needed.

### Remove

Check the list:

```sh
notre config get plugins.directories
```

If Meat factory was the only folder, run:

```sh
notre config set plugins.directories '[]'
```

If there are other folders, keep them, for example:

```sh
notre config set plugins.directories '["/folder/already/there"]'
```

Then the clone can be deleted. Meat factory disappears from ⌘K while NOTREcode is running; close its tab if it is open.

## What it reads

While the office is open, it asks your NOTREcode server which agents work, which are idle or pinned, which project they belong to, and who wrote to whom and when. It also reads the id and title of each thread it shows: they stay in the page's memory only, the title appears when you hover over that person, and clicking opens the thread in NOTREcode. The server's answer about messages also contains their text; the plugin does not use it, show it or keep it. The names of your projects and the titles of threads are the text shown in the office. With the whiteboard on, the server also counts the cards of your Board by state and sends those counts; for each recent Board change made by an agent or an MCP client, it sends the thread id, a change number and the time, but no card title, id or text. While the whiteboard is on, the server keeps those visits in memory for one minute, at most 100. The choice of the whiteboard option is stored in NOTREcode's data folder on your machine. Nothing is sent anywhere else.

## Limits

- It needs WebGL, which nearly every browser has; without it the view says so
- At most 256 people are shown
- Changes show after a few seconds, because it asks the server about every 2 seconds
- An idle subagent leaves by the door 15 minutes after its last activity; threads that are done, archived or idle for hours are not in the office, unless they are pinned

Characters: [Kenney's Blocky Characters](https://kenney.nl/assets/blocky-characters) (CC0). Furniture: [Kenney's Furniture Kit 2.0](https://kenney.nl/assets/furniture-kit) (CC0).

To work on the plugin, see [docs/development.md](docs/development.md).
