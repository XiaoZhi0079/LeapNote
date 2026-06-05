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
  test('keeps arrow lines below cards while hand drawn strokes remain above them', () => {
    const boardCss = readProjectFile('src/styles/board.css');

    expect(readCssBlock(boardCss, '.freeform-arrow-layer')).toContain('z-index: 1');
    expect(readCssBlock(boardCss, '.freeform-arrow-layer')).toContain('pointer-events: none');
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
    expect(readCssBlock(boardCss, '.freeform-note')).toContain(`min-height: ${freeformNoteHeight}px`);
    expect(readCssBlock(boardCss, '.freeform-note')).not.toMatch(
      new RegExp(`\\n\\s*height:\\s*${freeformNoteHeight}px;`)
    );
  });

  test('lets sticky notes grow with text instead of scrolling inside the note', () => {
    const boardCss = readProjectFile('src/styles/board.css');

    expect(readCssBlock(boardCss, '.freeform-note')).toContain('height: auto');
    expect(readCssBlock(boardCss, '.note-text-editor')).toContain('overflow: visible');
  });

  test('sizes the current-stage summary card to its content until it reaches the board limit', () => {
    const boardCss = readProjectFile('src/styles/board.css');
    const summaryCardCss = readCssBlock(boardCss, '.board-summary-card');

    expect(summaryCardCss).toContain('width: fit-content');
    expect(summaryCardCss).toContain('max-width: min(280px, calc(100% - 36px))');
    expect(summaryCardCss).not.toMatch(/\n\s*width:\s*min\(380px,\s*calc\(100% - 36px\)\);/);
  });

  test('keeps long current-stage text inside the summary card', () => {
    const boardCss = readProjectFile('src/styles/board.css');

    expect(readCssBlock(boardCss, '.summary-meta')).toContain('white-space: nowrap');
    expect(readCssBlock(boardCss, '.summary-meta span')).toContain('overflow: hidden');
    expect(readCssBlock(boardCss, '.summary-meta span')).toContain('text-overflow: ellipsis');
  });

  test('places annotation tools at the lower-left corner of the board', () => {
    const boardCss = readProjectFile('src/styles/board.css');
    const sideToolbarCss = readCssBlock(boardCss, '.board-side-toolbar');

    expect(sideToolbarCss).toContain('bottom: 18px');
    expect(sideToolbarCss).toContain('left: 18px');
    expect(sideToolbarCss).not.toMatch(/\n\s*top:\s*158px;/);
  });

  test('uses annotation and minimap cursors that match their interaction mode', () => {
    const boardCss = readProjectFile('src/styles/board.css');

    expect(readCssBlock(boardCss, '.freeform-canvas')).toContain('touch-action: none');
    expect(readCssBlock(boardCss, '.freeform-canvas.tool-draw')).toContain('cursor: var(--board-pen-cursor)');
    expect(readCssBlock(boardCss, '.minimap-preview')).toContain('cursor: grab');
    expect(readCssBlock(boardCss, '.minimap-preview')).not.toContain('cursor: crosshair');
  });
});
