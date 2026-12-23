import {
  renderReadingSection,
  withReadingNotes,
  type ReadingData,
  type StudentExerciseCard,
} from 'crypto-lab-hidden-bit/experiments';

/** Relevant sections were read before these notes were written. Registry metadata was
 * checked against Crossref, with DataCite fallback where applicable, on 12 December 2026. */
export const READING_DATA = {
  papers: {
    synthid: {
      doi: '10.1038/s41586-024-08025-4',
      cite: 'Sumanth Dathathri, Abigail See, Sumedh Ghaisas, Po-Sen Huang, Rob McAdam, Johannes Welbl, Vandana Bachani, Alex Kaskasoli, Robert Stanforth, Tatiana Matejovicova, Jamie Hayes, Nidhi Vyas, Majd Al Merey, Jonah Brown-Cohen, Rudy Bunel, Borja Balle, Taylan Cemgil, Zahra Ahmed, Kitty Stacpoole, Ilia Shumailov, Ciprian Baetu, Sven Gowal, Demis Hassabis, Pushmeet Kohli, “Scalable watermarking for identifying large language model outputs,” Nature, 634(8035), 2024, pp. 818–823',
      short: 'Dathathri et al. (2024)', library: 'CL18617', checkedUtc: '2026-12-12',
    },
    undetectable: {
      url: 'https://eprint.iacr.org/2023/763',
      cite: 'Miranda Christ, Sam Gunn, Or Zamir, “Undetectable Watermarks for Language Models,” Cryptology ePrint Archive, Report 2023/763, 2023',
      short: 'Christ, Gunn and Zamir (2023)', library: 'CL9590', checkedUtc: '2026-12-12',
    },
    reliability: {
      doi: '10.48550/arXiv.2306.04634',
      cite: 'John Kirchenbauer, Jonas Geiping, Yuxin Wen, Manli Shu, Khalid Saifullah, Kezhi Kong, Kasun Fernando, Aniruddha Saha, Micah Goldblum, Tom Goldstein, “On the Reliability of Watermarks for Large Language Models,” arXiv, 2023',
      short: 'Kirchenbauer et al. (2023)', library: 'ARX-2306.04634v4', checkedUtc: '2026-12-12',
    },
    c2pa: {
      url: 'https://eprint.iacr.org/2026/804',
      cite: 'Enis Golaszewski, Neal Krawetz, Alan T. Sherman, Edward Zieglar, Sai K. Matukumalli, Roberto Yus, Carson L. Kegley, Michael Barthel, William Bowman, Bharg Barot, Kaur Kullman, “Verifying Provenance of Digital Media: Security Analysis of C2PA and its Implementation,” Cryptology ePrint Archive, Report 2026/804, 2026',
      short: 'Golaszewski et al. (2026)', library: 'CL178', checkedUtc: '2026-12-12',
    },
    dss: {
      doi: '10.6028/NIST.FIPS.186-5',
      cite: 'National Institute of Standards and Technology (US), “Digital Signature Standard (DSS),” FIPS 186-5, 2023',
      short: 'FIPS 186-5 (2023)', library: 'CL11487', checkedUtc: '2026-12-12',
    },
  },
  exhibits: {
    'hero-experiment': [
      { paper: 'synthid', why: 'The detector and tournament-sampling sections define the keyed g-value evidence reproduced by the opening experiment.' },
      { paper: 'reliability', why: 'The threat-model and removal sections explain why detector reliability depends on the watermark, attack and evaluation setting.' },
    ],
    'act-1': [{ paper: 'synthid', why: 'The methods and supplementary construction describe the tournament choice and its distortion boundary.' }],
    'act-2': [{ paper: 'synthid', why: 'The scoring section defines the mean g-value statistic and its unwatermarked expectation.' }],
    'act-3': [{ paper: 'undetectable', why: 'The definitions distinguish computational undetectability from the empirical detector score shown by the lab.' }],
    'act-4': [{ paper: 'reliability', why: 'The attack evaluation identifies edits and paraphrasing as explicit robustness questions rather than universal guarantees.' }],
    'act-5': [
      { paper: 'dss', why: 'Sections 6 and 6.4 specify ECDSA signature generation and verification.' },
      { paper: 'c2pa', why: 'The system analysis separates a valid signed claim from the trust and binding questions a verifier still has to answer.' },
    ],
    'act-6': [{ paper: 'c2pa', why: 'The attack analysis shows why signature validity alone does not establish that every signed assertion is true.' }],
    'act-7': [
      { paper: 'synthid', why: 'The paper scopes its detector to the configured watermark and evaluates identification rather than general authorship.' },
      { paper: 'c2pa', why: 'The provenance analysis supplies the contrasting signed-claim model and its implementation limits.' },
    ],
    'act-8': [{ paper: 'reliability', why: 'The reliability study motivates measuring false-positive and true-positive behavior over populations rather than one score.' }],
    reference: [
      { paper: 'synthid', why: 'The primary construction and evaluation are the source for the lab’s terminology and pinned implementation comparison.' },
      { paper: 'dss', why: 'The governing standard is the source for the P-256 ECDSA comparison.' },
    ],
    challenge: [
      { paper: 'synthid', why: 'It describes the mean g-value score that this lab’s detector computes and that your program receives.' },
      { paper: 'reliability', why: 'It shows that detection depends on the edits made to a text and on how much text is checked. That is why this result holds only for these unedited stored passages.' },
    ],
  },
  labels: {
    'hero-experiment': 'Opening experiment', 'act-1': 'Act I — The hidden choice',
    'act-2': 'Act II — Find the signal', 'act-3': 'Act III — Entropy',
    'act-4': 'Act IV — Attack it', 'act-5': 'Act V — Sign it',
    'act-6': 'Act VI — Sign a lie', 'act-7': 'Act VII — What each proves',
    'act-8': 'Act VIII — Measure a population', reference: 'Reference', challenge: 'Challenge',
  },
} as const satisfies ReadingData;

export function withReading(id: string, card: StudentExerciseCard): StudentExerciseCard {
  return withReadingNotes(READING_DATA, id, card);
}

export function readingSectionMarkup(): string {
  return renderReadingSection(READING_DATA);
}
