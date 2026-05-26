import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { freeformNoteHeight, freeformNoteWidth, stageBlockHeight, stageBlockWidth } from './boardElementMetrics';

const readProjectFile = (path: string) => readFileSync(join(process.cwd(), path), 'utf8');

const readCssBlock = (css: string, selector: string) => {
  const escapedSelector = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const matches = [...css.matchAll(new RegExp(`^${escapedSelector} \\{`, 'gm'))];
  const start = matches.at(-1)?.index ?? -1;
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

  test('keeps rendered board element sizes aligned with connector geometry', () => {
    const boardCss = readProjectFile('src/styles/board.css');

    expect(readCssBlock(boardCss, '.stage-card-block')).toContain(`width: ${stageBlockWidth}px`);
    expect(readCssBlock(boardCss, '.stage-card-block')).toContain(`height: ${stageBlockHeight}px`);
    expect(readCssBlock(boardCss, '.freeform-note')).toContain(`width: ${freeformNoteWidth}px`);
    expect(readCssBlock(boardCss, '.freeform-note')).toContain(`height: ${freeformNoteHeight}px`);
  });
});
