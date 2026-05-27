# Yueqian Brand Logo Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Rename the visible desktop app brand to `跃签`, use `Leapnote` for build artifacts, and replace the Windows app icon with the confirmed Leapnote-style logo.

**Architecture:** Keep user-facing UI strings in Chinese as `跃签`, while build/system identifiers use ASCII `Leapnote`/`leapnote`. Storage keys, sync docs, database names, and broad TypeScript/Rust domain symbols remain unchanged to avoid data migration risk.

**Tech Stack:** React 18, TypeScript, Vitest, Vite, Tauri 2, Windows `.ico` app icon.

---

## File Structure

- Modify `src/components/console/ConsoleWindow.test.tsx`: add a focused test for the console window brand title.
- Modify `src/components/console/ConsoleWindow.tsx`: render `跃签` in the main window shell title.
- Modify `index.html`: change the browser document title to `跃签`.
- Modify `src-tauri/tauri.conf.json`: change `productName` to `Leapnote`, identifier to `com.leapnote.desktop`, and keep the main native window title as `跃签`.
- Create `src-tauri/icons/yueqian.svg`: keep an editable vector source for the logo.
- Modify `src-tauri/icons/icon.ico`: regenerate the Windows icon from the confirmed logo.
- Modify `package.json`, `package-lock.json`, `src-tauri/Cargo.toml`, and `src-tauri/Cargo.lock` so package/crate names use `leapnote` and the Cargo release binary uses `Leapnote`.
- No changes to storage keys, database names, Cloudflare docs, or broad internal TypeScript/Rust domain symbols.

### Task 1: Visible Brand Test

**Files:**
- Modify: `src/components/console/ConsoleWindow.test.tsx`

- [ ] **Step 1: Write the failing test**

Add this test inside the existing `describe('ConsoleWindow', () => { ... })` block:

```ts
  test('renders the Yueqian brand in the console window title', async () => {
    await renderConsoleWithState({ cards: [], nodes: [], edges: [], boardScenes: [], stageBlocks: [] });

    expect(screen.getByRole('heading', { name: '跃签' })).toBeInTheDocument();
  });
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test -- src/components/console/ConsoleWindow.test.tsx --runInBand`

Expected: FAIL because the heading is still `NoteHelper`.

- [ ] **Step 3: Write minimal implementation**

Change the console shell title:

```tsx
    <WindowShell title="跃签" className="console-window">
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npm test -- src/components/console/ConsoleWindow.test.tsx --runInBand`

Expected: PASS.

### Task 2: Native and Document Brand

**Files:**
- Modify: `index.html`
- Modify: `src-tauri/tauri.conf.json`

- [ ] **Step 1: Update document title**

Change:

```html
<title>NoteHelper</title>
```

to:

```html
<title>跃签</title>
```

- [ ] **Step 2: Update Tauri product and main window title**

Change:

```json
"productName": "NoteHelper"
```

to:

```json
"productName": "Leapnote"
```

Change:

```json
"identifier": "com.notehelper.desktop"
```

to:

```json
"identifier": "com.leapnote.desktop"
```

Change:

```json
"title": "NoteHelper"
```

to:

```json
"title": "跃签"
```

- [ ] **Step 3: Verify scoped brand references**

Run: `rg -n "NoteHelper" index.html src-tauri/tauri.conf.json src/components/console/ConsoleWindow.tsx`

Expected: no output.

### Task 3: Logo Asset

**Files:**
- Create: `src-tauri/icons/yueqian.svg`
- Modify: `src-tauri/icons/icon.ico`

- [ ] **Step 1: Create editable SVG source**

Create `src-tauri/icons/yueqian.svg` as a 256x256 icon with a rounded square background, a rounded note shape, and an orange upward arrow.

- [ ] **Step 2: Generate ICO**

Use a local script or available imaging library to render PNG sizes `16, 32, 48, 64, 128, 256` and pack them into `src-tauri/icons/icon.ico`.

- [ ] **Step 3: Verify icon file exists and is non-empty**

Run: `Get-ChildItem src-tauri/icons/icon.ico,src-tauri/icons/yueqian.svg | Select-Object Name,Length`

Expected: both files exist; `icon.ico` is larger than 0 bytes.

### Task 4: Verification

**Files:**
- No extra file changes.

- [ ] **Step 1: Run focused test**

Run: `npm test -- src/components/console/ConsoleWindow.test.tsx --runInBand`

Expected: PASS.

- [ ] **Step 2: Run production build**

Run: `npm run build`

Expected: TypeScript and Vite build exit with code 0.

- [ ] **Step 3: Review diff**

Run: `git diff -- index.html src-tauri/tauri.conf.json src-tauri/icons/yueqian.svg src-tauri/icons/icon.ico src/components/console/ConsoleWindow.tsx src/components/console/ConsoleWindow.test.tsx`

Expected: only brand title, config, test, and icon asset changes are present.
