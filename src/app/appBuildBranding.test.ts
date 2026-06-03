import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';

const readProjectFile = (path: string) => readFileSync(join(process.cwd(), path), 'utf8');

describe('app build branding', () => {
  test('uses Leapnote for build artifacts while keeping the Yueqian window title', () => {
    const tauriConfig = JSON.parse(readProjectFile('src-tauri/tauri.conf.json')) as {
      productName: string;
      identifier: string;
      app: { windows: Array<{ title?: string }> };
    };
    const packageJson = JSON.parse(readProjectFile('package.json')) as { name: string };
    const cargoToml = readProjectFile('src-tauri/Cargo.toml');
    const cargoMain = readProjectFile('src-tauri/src/main.rs');
    const traySource = readProjectFile('src-tauri/src/tray.rs');
    const viteConfig = readProjectFile('vite.config.ts');

    expect(tauriConfig.productName).toBe('Leapnote');
    expect(tauriConfig.identifier).toBe('com.leapnote.desktop');
    expect(tauriConfig.app.windows[0].title).toBe('跃签');
    expect(packageJson.name).toBe('leapnote');
    expect(cargoToml).toContain('name = "leapnote"');
    expect(cargoToml).toContain('name = "leapnote_lib"');
    expect(cargoToml).toContain('name = "Leapnote"');
    expect(cargoToml).toContain('path = "src/main.rs"');
    expect(cargoMain).toContain('leapnote_lib::run()');
    expect(traySource).not.toContain('NoteHelper');
    expect(viteConfig).toContain("base: './'");
  });
});
