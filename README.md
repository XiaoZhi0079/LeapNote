# NoteHelper

Windows desktop app for goal-anchor tracking, floating reminder cards, and event-flow boards.

## Development

Install dependencies:

```bash
npm install
```

Run the web UI:

```bash
npm run dev
```

The dev server uses `http://127.0.0.1:1420` with a strict port so Tauri always loads the same URL.

Run tests:

```bash
npm run test
```

Build the frontend:

```bash
npm run build
```

Run through Tauri:

```bash
npm run tauri dev
```

This is the primary app mode. In Tauri, floating cards and boards open as real desktop windows and data is stored through the Tauri SQL plugin in `sqlite:notehelper.db`.

Browser-only preview is useful for UI checks, but it falls back to browser windows and localStorage.

## Notes

- UI references live in `示例图/`.
- Product scope lives in `docs/superpowers/specs/2026-05-11-notehelper-windows-cloudflare-design.md`.
- Cloudflare sync contracts live in `docs/cloudflare/`.
- In Tauri, data is stored through `@tauri-apps/plugin-sql` in `sqlite:notehelper.db`.
- In browser-only preview, data falls back to localStorage.

## Current Feature Set

- Create, edit, search, trash, restore, and purge expired cards.
- Open floating card and board windows from the console.
- Pin floating cards on top in Tauri.
- Add, edit, drag, delete, and color board nodes.
- Connect nodes, edit/delete/color edges, and set the current node.
- Show a local-rule AI flow summary for the active board.
- Persist app state locally through Tauri SQLite in desktop mode.

## Verification

Last verified commands:

```bash
npm run test
npm run build
cargo check
npm run tauri -- build
```

Release executable:

```text
src-tauri/target/release/notehelper.exe
```
