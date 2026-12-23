import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import { SOLUTION, STARTER } from './student-challenge.ts';

describe('Token Tell Challenge programs', () => {
  it('shows the same starter and worked solution on the page and in the kit, in lines that fit a phone', () => {
    expect(readFileSync('python/starters/detector.py', 'utf8')).toBe(STARTER);
    expect(readFileSync('python/solutions/threshold_detector.py', 'utf8')).toBe(SOLUTION);
    for (const line of `${STARTER}${SOLUTION}`.split('\n')) expect(line.length).toBeLessThanOrEqual(40);
    expect(STARTER).toContain('# TODO');
    // The starter must not give the comparison away: no < or > after the signature line.
    expect(STARTER.split('\n').slice(1).join('\n')).not.toMatch(/[<>]/);
  });
});
