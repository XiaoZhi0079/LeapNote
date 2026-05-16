import { describe, expect, test } from 'vitest';
import { parseWindowRoute } from './routeWindow';

describe('parseWindowRoute', () => {
  test('routes detached cards', () => {
    expect(parseWindowRoute('?window=detached-card&cardId=card_1')).toEqual({
      kind: 'detached-card',
      cardId: 'card_1'
    });
  });
});
