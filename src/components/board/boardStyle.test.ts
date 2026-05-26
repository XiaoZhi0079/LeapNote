import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';

const readProjectFile = (path: string) => readFileSync(join(process.cwd(), path), 'utf8');

const readCssBlock = (css: string, selector: string) => {
  const start = css.indexOf(`${selector} {`);
  if (start < 0) return '';
  const end = css.indexOf('\n}', start);
  return end < 0 ? '' : css.slice(start, end);
};

describe('board styles', () => {
  test('keeps arrow handles above cards without letting the svg layer block card drags', () => {
    const boardCss = readProjectFile('src/styles/board.css');

    expect(readCssBlock(boardCss, '.freeform-strokes')).toContain('z-index: 3');
    expect(readCssBlock(boardCss, '.freeform-strokes')).toContain('pointer-events: none');
    expect(readCssBlock(boardCss, '.freeform-strokes.is-select-mode')).not.toContain('pointer-events: auto');
    expect(readCssBlock(boardCss, '.freeform-arrow')).toContain('pointer-events: auto');
    expect(boardCss).toMatch(/\.freeform-note,\s*\.stage-card-block\s*\{[^}]*z-index: 2/s);
  });
});
