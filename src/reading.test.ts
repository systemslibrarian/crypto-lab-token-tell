import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import { READING_DATA, readingSectionMarkup, withReading } from './reading.ts';

const expected = [
  '10.1038/s41586-024-08025-4',
  undefined,
  '10.48550/arXiv.2306.04634',
  undefined,
  '10.6028/NIST.FIPS.186-5',
] as const;

describe('Further reading data', () => {
  it('pins the five selected catalog sources and registry check date', () => {
    expect(Object.values(READING_DATA.papers).map((paper) => 'doi' in paper ? paper.doi : undefined)).toEqual(expected);
    expect(Object.values(READING_DATA.papers).map((paper) => paper.library)).toEqual([
      'CL18617', 'CL9590', 'ARX-2306.04634v4', 'CL178', 'CL11487',
    ]);
    expect(Object.values(READING_DATA.papers).every((paper) => paper.checkedUtc === '2026-12-12')).toBe(true);
    const markup = readingSectionMarkup();
    for (const doi of expected) {
      if (doi === undefined) continue;
      expect(markup).toContain(`href="https://doi.org/${doi}"`);
      expect(markup).toContain(`>doi:${doi}</a>`);
    }
    expect(markup).toContain('href="https://eprint.iacr.org/2023/763"');
    expect(markup).toContain('href="https://eprint.iacr.org/2026/804"');
  });

  it('names only real exhibit ids and keeps Challenge notes free of decimal fractions', () => {
    const index = readFileSync('index.html', 'utf8');
    for (const id of Object.keys(READING_DATA.exhibits).filter((id) => id !== 'challenge')) {
      expect(index).toContain(`id="${id}"`);
    }
    expect(index).toContain('id="challenge-panel"');
    const card = withReading('challenge', { construction: 'c', game: 'g', budget: 'b', predict: 'p' });
    expect(card.notes?.join(' ')).not.toMatch(/\b\d+\.\d+\b/);
  });

  it('keeps README source links synchronized', () => {
    const readme = readFileSync('README.md', 'utf8');
    for (const paper of Object.values(READING_DATA.papers)) {
      if ('doi' in paper) expect(readme).toContain(`doi:${paper.doi}`);
      else expect(readme).toContain(paper.url);
    }
  });
});
