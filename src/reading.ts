import {
  withReadingNotes,
  type ReadingData,
  type ReadingPaper,
  type StudentExerciseCard,
} from 'crypto-lab-hidden-bit/experiments';
import readingList from './reading.json';

/** One record of src/reading.json, the page's Further reading list. That list is written into
 * index.html and README.md by scripts/reading-sync.mjs (npm run reading:write). Relevant
 * sections were read before its notes were written. */
export interface ReadingRecord {
  readonly label: string;
  readonly citation: string;
  readonly doi: string | null;
  readonly catalogId: string | null;
  readonly checkedUtc: string;
  readonly officialSource?: string;
  readonly linkLabel?: string;
  readonly noDoiReason?: string;
  readonly note: string;
}

export const READING_LIST: readonly ReadingRecord[] = readingList;

/** The Challenge card also points at two sources from inside its own panel: the Further
 * reading entries with these keys, under the short names the card's links show. */
const SYNTHID = '10.1038/s41586-024-08025-4';
const RELIABILITY = '10.48550/arXiv.2306.04634';
const SHORT_NAMES: Readonly<Record<string, string>> = {
  [SYNTHID]: 'Dathathri et al. (2024)',
  [RELIABILITY]: 'Kirchenbauer et al. (2023)',
};

function paperFromList(key: string): ReadingPaper {
  const record = READING_LIST.find((entry) => (entry.doi ?? entry.officialSource) === key);
  if (!record) throw new Error(`The Challenge cites ${key}, which is not in src/reading.json.`);
  return {
    ...(record.doi ? { doi: record.doi } : { url: record.officialSource }),
    cite: record.citation.replace(/\.$/, ''),
    short: SHORT_NAMES[key]!,
    library: record.catalogId ?? key,
    checkedUtc: record.checkedUtc,
  };
}

/** The Further reading entries the Challenge card cites, with the card's own sentence. The
 * same sentences close those entries' notes in src/reading.json. */
export const EXHIBIT_NOTES = {
  challenge: [
    { paper: SYNTHID, why: 'It describes the mean g-value score that this lab’s detector computes and that your program receives.' },
    { paper: RELIABILITY, why: 'It shows that detection depends on the edits made to a text and on how much text is checked. That is why this result holds only for these unedited stored passages.' },
  ],
} as const;

const CARD_READING: ReadingData = {
  papers: Object.fromEntries(Object.keys(SHORT_NAMES).map((key) => [key, paperFromList(key)])),
  exhibits: EXHIBIT_NOTES,
  labels: {},
};

export function withReading(id: keyof typeof EXHIBIT_NOTES, card: StudentExerciseCard): StudentExerciseCard {
  return withReadingNotes(CARD_READING, id, card);
}
