import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';

const readProjectFile = (path: string) => readFileSync(join(process.cwd(), path), 'utf8');

describe('app build branding', () => {
  const legacyPascalName = ['Note', 'Helper'].join('');
  const legacyLowerName = ['note', 'helper'].join('');

  test('uses LeapNote for build artifacts while keeping the Yueqian window title', () => {
    const tauriConfig = JSON.parse(readProjectFile('src-tauri/tauri.conf.json')) as {
      productName: string;
      identifier: string;
      bundle: { active: boolean };
      app: { windows: Array<{ title?: string }> };
    };
    const packageJson = JSON.parse(readProjectFile('package.json')) as { name: string };
    const cargoToml = readProjectFile('src-tauri/Cargo.toml');
    const cargoMain = readProjectFile('src-tauri/src/main.rs');
    const traySource = readProjectFile('src-tauri/src/tray.rs');
    const viteConfig = readProjectFile('vite.config.ts');

    expect(tauriConfig.productName).toBe('LeapNote');
    expect(tauriConfig.identifier).toBe('com.leapnote.desktop');
    expect(tauriConfig.bundle.active).toBe(true);
    expect(tauriConfig.app.windows[0].title).toBe('跃签');
    expect(packageJson.name).toBe('leapnote');
    expect(cargoToml).toContain('name = "leapnote"');
    expect(cargoToml).toContain('name = "leapnote_lib"');
    expect(cargoToml).toContain('name = "LeapNote"');
    expect(cargoToml).toContain('path = "src/main.rs"');
    expect(cargoMain).toContain('leapnote_lib::run()');
    expect(traySource).not.toContain(legacyPascalName);
    expect(viteConfig).toContain("base: './'");
  });

  test('defines a GitHub release workflow that builds downloadable Windows artifacts', () => {
    const workflowPath = '.github/workflows/release.yml';
    const workflow = readProjectFile(workflowPath);

    expect(workflow).toContain('windows-latest');
    expect(workflow).toContain('npm ci');
    expect(workflow).toContain('npm test');
    expect(workflow).toContain('npm run build');
    expect(workflow).toContain('workflow_dispatch:');
    expect(workflow).toContain('tauri-apps/tauri-action@v0');
    expect(workflow).toContain('tagName: ${{ github.event.inputs.release_tag || github.ref_name }}');
  });

  test('uses LeapNote naming for persisted data and native events', () => {
    const sqliteRepository = readProjectFile('src/domain/tauriSqliteRepository.ts');
    const browserRepository = readProjectFile('src/domain/localSqliteRepository.ts');
    const windowBridge = readProjectFile('src/app/windowBridge.ts');
    const traySource = readProjectFile('src-tauri/src/tray.rs');

    expect(sqliteRepository).toContain("const dbUrl = 'sqlite:leapnote.db'");
    expect(sqliteRepository).not.toContain(`${legacyLowerName}.db`);
    expect(browserRepository).toContain("const stateKey = 'leapnote.state'");
    expect(browserRepository).not.toContain(`${legacyLowerName}.state`);
    expect(windowBridge).toContain("'leapnote:detached-card-drag-move'");
    expect(windowBridge).not.toContain(`${legacyLowerName}:`);
    expect(traySource).toContain('"leapnote:app-before-exit"');
    expect(traySource).not.toContain(`${legacyLowerName}:`);
  });
});
