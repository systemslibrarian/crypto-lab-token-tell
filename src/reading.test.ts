import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import { EXHIBIT_NOTES, READING_LIST, withReading } from './reading.ts';

const expected = [
  '10.1038/s41586-024-08025-4',
  '10.48550/arXiv.2603.03410',
  null,
  '10.48550/arXiv.2306.04634',
  '10.1109/trustcom66490.2025.00109',
  '10.48550/arXiv.2402.19361',
  null,
  '10.6028/NIST.FIPS.186-5',
  '10.62056/ahmpdkp10',
  '10.17487/RFC8032',
] as const;

/** The exhibits the list names, with the element id of each on the page. */
const EXHIBIT_IDS: Readonly<Record<string, string>> = {
  'Opening experiment': 'hero-experiment',
  'Act I — The hidden choice': 'act-1',
  'Act II — Find the signal': 'act-2',
  'Act III — Entropy': 'act-3',
  'Act IV — Attack it': 'act-4',
  'Act V — Sign it': 'act-5',
  'Act VI — Sign a lie': 'act-6',
  'Act VII — What each proves': 'act-7',
  'Act VIII — Measure a population': 'act-8',
  'Act IX — Public detection': 'act-9',
  Reference: 'reference',
  Challenge: 'challenge-panel',
};

const index = readFileSync('index.html', 'utf8');

describe('Further reading data', () => {
  it('pins the ten selected catalog sources and their registry check dates', () => {
    expect(READING_LIST.map((record) => record.doi)).toEqual(expected);
    expect(READING_LIST.map((record) => record.catalogId)).toEqual([
      'CL18617', 'ARX-2603.03410v2', 'CL9590', 'ARX-2306.04634v4', 'ARX-2508.20228v2', 'ARX-2402.19361v2', 'CL178', 'CL11487', 'CL8616', null,
    ]);
    expect(READING_LIST.map((record) => record.checkedUtc)).toEqual([
      '2026-12-12', '2026-12-23', '2026-12-12', '2026-12-12', '2026-12-23', '2026-12-23', '2026-12-12', '2026-12-12', '2027-01-01', '2027-01-01',
    ]);
    const markup = index.slice(
      index.indexOf('<!-- BEGIN GENERATED FURTHER READING -->'),
      index.indexOf('<!-- END GENERATED FURTHER READING -->'),
    );
    for (const doi of expected) {
      if (doi === null) continue;
      expect(markup).toContain(`href="https://doi.org/${doi}"`);
      expect(markup).toContain(`>doi:${doi}</a>`);
    }
    expect(markup).toContain('href="https://eprint.iacr.org/2023/763"');
    expect(markup).toContain('href="https://eprint.iacr.org/2026/804"');
  });

  it('names only real exhibit ids and keeps Challenge notes free of decimal fractions', () => {
    const named = new Set<string>();
    for (const record of READING_LIST) {
      for (const label of record.label.split(', ')) {
        named.add(label);
        expect(record.note).toContain(`${label}: `);
        expect(index).toContain(`id="${EXHIBIT_IDS[label]}"`);
      }
    }
    expect([...named].sort()).toEqual(Object.keys(EXHIBIT_IDS).sort());
    for (const entry of EXHIBIT_NOTES.challenge) {
      // The card's sentence is the one that closes that source's Further reading note.
      const record = READING_LIST.find((item) => item.doi === entry.paper);
      expect(record?.note.endsWith(`Challenge: ${entry.why}`)).toBe(true);
    }
    const card = withReading('challenge', { construction: 'c', game: 'g', budget: 'b', predict: 'p' });
    expect(card.notes).toHaveLength(2);
    expect(card.notes?.join(' ')).not.toMatch(/\b\d+\.\d+\b/);
  });

  it('keeps README source links synchronized', () => {
    const readme = readFileSync('README.md', 'utf8');
    for (const record of READING_LIST) {
      if (record.doi) expect(readme).toContain(`doi:${record.doi}`);
      else expect(readme).toContain(record.officialSource);
    }
  });
});
