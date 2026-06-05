import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';

const readProjectFile = (path: string) => readFileSync(join(process.cwd(), path), 'utf8');
const readCssBlock = (css: string, selector: string) => {
  const escapedSelector = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = css.match(new RegExp(`${escapedSelector}\\s*\\{([\\s\\S]*?)\\}`));
  expect(match).not.toBeNull();
  return match?.[1] ?? '';
};

describe('rounded Tauri window surface', () => {
  test('uses transparent undecorated windows with an edge-to-edge rounded web shell', () => {
    const tauriConfig = JSON.parse(readProjectFile('src-tauri/tauri.conf.json')) as {
      app: { windows: Array<Record<string, unknown>> };
    };
    const mainWindow = tauriConfig.app.windows[0];
    const capabilities = JSON.parse(readProjectFile('src-tauri/capabilities/default.json')) as {
      windows: string[];
      permissions: string[];
    };
    const nativeWindows = readProjectFile('src-tauri/src/windows.rs');
    const nativeCommands = readProjectFile('src-tauri/src/commands.rs');
    const windowBridge = readProjectFile('src/app/windowBridge.ts');
    const baseCss = readProjectFile('src/styles/base.css');
    const tokensCss = readProjectFile('src/styles/tokens.css');
    const consoleCss = readProjectFile('src/styles/console.css');
    const detachedCardCss = readProjectFile('src/styles/detached-card.css');
    const boardCss = readProjectFile('src/styles/board.css');

    expect(mainWindow).toMatchObject({
      label: 'main',
      width: 320,
      height: 460,
      decorations: false,
      transparent: true,
      shadow: false,
      visible: true
    });
    expect(nativeWindows).toMatch(/kind == "board"\s*\{\s*800\.0\s*\}/);
    expect(nativeWindows).toContain('DETACHED_CARD_WIDTH: f64 = 292.0');
    expect(nativeWindows).toContain('DETACHED_CARD_HEIGHT: f64 = 54.0');
    expect(nativeWindows).toMatch(/kind == "board"\s*\{\s*600\.0\s*\}/);
    expect(nativeWindows).toContain('set_size');
    expect(nativeWindows).toContain('set_resizable(false)');
    expect(nativeWindows).toMatch(
      /if visible\s*\{\s*window\.show\(\)\.map_err\(\|error\| error\.to_string\(\)\)\?;\s*window\.set_focus\(\)\.map_err\(\|error\| error\.to_string\(\)\)\?;\s*\}/
    );
    expect(nativeWindows).toContain('fn should_build_window_hidden(kind: &str, visible: bool) -> bool');
    expect(nativeWindows).toContain('kind == "detached-card" || kind == "board" || !visible');
    expect(nativeWindows).toContain('let build_hidden = should_build_window_hidden(kind, visible);');
    expect(nativeWindows).toContain('if build_hidden {');
    expect(nativeWindows).toContain('builder = builder.visible(false);');
    expect(nativeWindows).not.toMatch(/thread::spawn[\s\S]*move_window_physical_position_fast\(&window/);
    expect(nativeWindows).not.toMatch(/thread::spawn[\s\S]*window\.set_always_on_top/);
    expect(nativeWindows).toContain('DETACHED_CARD_NATIVE_DRAG_FRAME_MS: u64 = 8');
    expect(nativeWindows).toContain('DETACHED_CARD_DRAG_EVENT_INTERVAL_MS: u64 = 48');
    expect(nativeWindows).toContain('.decorations(false)');
    expect(nativeWindows).toContain('.transparent(true)');
    expect(nativeWindows).toContain('set_shadow(false)');
    expect(capabilities.permissions).toContain('core:window:allow-start-dragging');
    expect(windowBridge).toContain("@tauri-apps/api/window");
    expect(windowBridge).toContain('getCurrentWindow().startDragging()');
    expect(nativeCommands).toContain('show_console_window');
    expect(nativeCommands).toContain('show_current_window');
    expect(nativeCommands).toContain('window.label() == "main"');
    expect(nativeCommands).toContain('window.hide()');

    expect(baseCss).toContain('background: transparent');
    expect(baseCss).toContain('position: fixed');
    expect(baseCss).toContain('inset: 0');
    expect(tokensCss).toContain('--window-radius: 23px');
    expect(baseCss).toContain('border-radius: var(--window-radius)');
    expect(baseCss).toContain('height: 36px');
    expect(consoleCss).toContain('height: calc(100% - 36px)');
    expect(consoleCss).toContain('height: 34px');
    expect(consoleCss).toContain('min-height: 54px');
    expect(consoleCss).toContain('animation: console-view-swap 190ms ease both');
    expect(readCssBlock(consoleCss, '.trash-view')).toContain('display: flex');
    expect(readCssBlock(consoleCss, '.inline-trash-list')).toContain('overflow: auto');
    expect(readCssBlock(consoleCss, '.trash-card')).toContain('background: rgba(241, 245, 249, 0.52)');
    expect(readCssBlock(consoleCss, '.trash-bulk-actions')).toContain('grid-template-columns: 1fr 1fr');
    expect(consoleCss).not.toContain('.trash-dialog');
    expect(readCssBlock(consoleCss, '.console-body')).toContain('min-height: 0');
    expect(readCssBlock(consoleCss, '.card-list')).toContain('overflow-y: auto');
    expect(readCssBlock(consoleCss, '.console-card-actions')).toContain('position: absolute');
    expect(readCssBlock(consoleCss, '.console-card-actions')).toContain('align-items: center');
    expect(readCssBlock(consoleCss, '.console-card-actions button')).toContain('display: flex');
    expect(readCssBlock(consoleCss, '.console-card-actions button')).toContain('align-items: center');
    expect(readCssBlock(consoleCss, '.console-card-actions button')).toContain('justify-content: center');
    expect(readCssBlock(consoleCss, '.card-color-palette')).toContain('z-index: 80');
    expect(readCssBlock(consoleCss, '.card-color-palette .card-color-swatch')).toContain(
      'background: var(--swatch-color)'
    );
    expect(readCssBlock(consoleCss, '.console-card.is-dragging-origin')).not.toContain('visibility: hidden');
    expect(readCssBlock(consoleCss, '.console-card.is-dragging-origin > *')).toContain('opacity: 0');
    expect(capabilities.windows).toContain('detached-card-*');
    expect(readCssBlock(consoleCss, '.console-card')).toContain('height: 54px');
    expect(readCssBlock(detachedCardCss, '.detached-card-stage')).toContain('background: transparent');
    expect(readCssBlock(detachedCardCss, '.detached-card-stage')).toContain('inset: 0');
    expect(readCssBlock(detachedCardCss, '.detached-card-stage')).toContain('border-radius: 12px');
    expect(readCssBlock(detachedCardCss, '.detached-card')).toContain('width: 100%');
    expect(readCssBlock(detachedCardCss, '.detached-card')).toContain('height: 100%');
    expect(readCssBlock(detachedCardCss, '.detached-card')).toContain('border-radius: 12px');
    expect(readCssBlock(detachedCardCss, '.detached-card')).toContain('border: 0');
    expect(readCssBlock(detachedCardCss, '.detached-card')).toContain('box-shadow: none');
    expect(readCssBlock(detachedCardCss, '.detached-card')).not.toContain('inset 0 0 0 1px');
    expect(readCssBlock(detachedCardCss, '.detached-card .console-card-actions')).toContain('opacity: 1');
    expect(detachedCardCss).not.toContain('.pin-button');
    expect(detachedCardCss).not.toContain('0 18px 34px');
    expect(boardCss).toContain('grid-template-rows: 52px 1fr');
    expect(boardCss).toContain('width: 31px');
    expect(baseCss).not.toContain('calc(100vw -');
    expect(baseCss).not.toContain('box-shadow: 0 24px');
    expect(nativeWindows).toContain('DWMWA_COLOR_NONE');
  });
});
