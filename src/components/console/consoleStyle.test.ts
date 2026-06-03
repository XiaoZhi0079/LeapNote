import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';

const readProjectFile = (path: string) => readFileSync(join(process.cwd(), path), 'utf8');

const readCssBlock = (css: string, selector: string) => {
  const normalizedCss = css.replace(/\r\n?/g, '\n');
  const escapedSelector = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const matches = [...normalizedCss.matchAll(new RegExp(`^${escapedSelector} \\{`, 'gm'))];
  const start = matches.at(-1)?.index ?? -1;
  if (start < 0) return '';
  const end = normalizedCss.indexOf('\n}', start);
  return end < 0 ? '' : normalizedCss.slice(start, end);
};

describe('console styles', () => {
  test('reads multiline selector blocks with CRLF line endings', () => {
    const css = '.first,\r\n.second {\r\n  pointer-events: auto;\r\n}\r\n';

    expect(readCssBlock(css, '.first,\n.second')).toContain('pointer-events: auto');
  });

  test('lets card text use the action button space until the actions are visible', () => {
    const consoleCss = readProjectFile('src/styles/console.css');

    expect(readCssBlock(consoleCss, '.console-card')).toContain('grid-template-columns: 10px minmax(0, 1fr)');
    expect(readCssBlock(consoleCss, '.console-card-actions-hitbox')).toContain('position: absolute');
    expect(readCssBlock(consoleCss, '.console-card-actions-hitbox')).toContain('right: 6px');
    expect(readCssBlock(consoleCss, '.console-card-actions')).toContain('position: absolute');
    expect(readCssBlock(consoleCss, '.console-card-actions')).toContain('pointer-events: none');
    expect(readCssBlock(consoleCss, '.console-card-actions')).not.toContain('background:');
    expect(readCssBlock(consoleCss, '.console-card-actions')).not.toContain('backdrop-filter');
    expect(readCssBlock(consoleCss, '.console-card-actions button')).not.toContain('background:');
    expect(readCssBlock(consoleCss, '.console-card-actions-hitbox:hover .console-card-actions,\n.console-card-actions-hitbox:focus-within .console-card-actions')).toContain('pointer-events: auto');
    expect(readCssBlock(consoleCss, '.console-card:has(.console-card-actions-hitbox:hover) .console-card-text,\n.console-card:has(.console-card-actions-hitbox:focus-within) .console-card-text')).toContain('padding-right: 108px');
  });
});
