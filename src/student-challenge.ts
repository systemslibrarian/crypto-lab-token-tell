import { mountStudentWorkspace, type StudentExercise } from 'crypto-lab-hidden-bit/experiments';

import { withReading } from './reading.ts';
import { createTokenChallenge } from './token-challenge.ts';

export const STARTER = `def adversary(oracle) -> int:
    sample = oracle.sample()
    score = sample["score"]
    threshold = sample["threshold"]
    # TODO: classify the score as unmarked (0) or marked (1).
    _ = (score, threshold)
    return 0
`;

export const SOLUTION = `def adversary(oracle) -> int:
    sample = oracle.sample()
    return 1 if sample["score"] >= sample["threshold"] else 0
`;

const jsShapeOnly = `async function attack(oracle) {
  const sample = await oracle.sample();
  void sample;
  return 0;
}`;

const exercises: StudentExercise<0 | 1>[] = [{
  id: 'no-edit-score',
  label: 'No-edit detector score',
  description: 'Classify one pinned 320-token score as unmarked or SynthID-Text watermarked under the lab’s configured key.',
  inputHint: 'Every trial samples a fair class and then uniformly selects one of forty-eight pinned scores from that class. The no-edit preset, detector configuration and threshold stay public and fixed.',
  apiHint: 'sample() takes no argument and may be called once. It returns score, threshold, scored_positions, token_count and edit_preset. Return exactly 0 for unmarked or 1 for marked.',
  metric: {
    kind: 'distinguishing',
    explanation: 'Success is the fraction of correct class guesses; signed distinguishing advantage is twice that rate minus one. Over the complete paired corpus, the threshold rule succeeds eleven times in twelve and a constant guess succeeds one half.',
  },
  card: withReading('challenge', {
    construction: 'The existing DeepMind-reference mean g-value scorer over the lab’s pinned 320-token unmarked and watermarked corpora',
    game: 'Distinguish a uniformly sampled no-edit marked score from an unmarked score under a fair hidden class.',
    budget: 'One sample() call. Arguments, repeated calls, wrong answers and post-close calls fail closed.',
    predict: 'The public threshold rule is correct on eighty-eight of the ninety-six pinned samples: success eleven twelfths and signed advantage five sixths. A constant control is exactly one half.',
  }),
  starter: jsShapeOnly,
  python: {
    starter: STARTER,
    apiHint: 'def adversary(oracle) -> int calls sample() at most once and returns exact integer 0 or 1.',
  },
  worked: {
    source: jsShapeOnly,
    pythonSource: SOLUTION,
    title: 'Compare the configured mean score with its public threshold',
    prediction: 'Exact complete-corpus success eleven twelfths; signed advantage five sixths. Independent random runs fluctuate around that rate.',
    explanation: 'The threshold accepts forty-one marked scores and rejects forty-seven unmarked scores in the fixed paired corpus. This is evidence only for this key, corpus, implementation and no-edit preset.',
  },
  createGame: () => createTokenChallenge(),
}];

let mounted: { dispose(): void } | null = null;

export function mountTokenChallenge(panel: HTMLElement): { dispose(): void } {
  mounted?.dispose();
  panel.replaceChildren();
  const section = document.createElement('section');
  section.id = 'challenge';
  section.className = 'student-workspace';
  section.setAttribute('aria-label', 'Challenge');
  panel.append(section);
  mounted = mountStudentWorkspace(section, {
    exercises,
    kind: 'Distinguish',
    level: 'Intermediate',
    heading: 'Challenge',
    kicker: 'STUDENT-WRITTEN PYTHON',
    goal: 'Write a score classifier, run it on fresh hidden classes, and measure its distinguishing advantage.',
    intro: 'A watermark detector answers a narrow classification question under one known configuration. Your program sees the lab’s detector score for either an unmarked or a watermarked pinned passage and must decide which class produced it. The experiment measures how well that rule separates these two toy populations; it does not authenticate a vendor watermark or decide whether arbitrary text was written by AI.',
    rules: 'Every trial samples a fair class and one uniform pinned score from that class. The existing mean g-value scorer recomputes the score before returning it. The no-edit preset is the only scenario in this Challenge. Invalid calls, wrong return types, exceptions and timeouts fail closed.',
    worlds: [
      { label: 'b = 0', title: 'Unmarked corpus', description: 'One score is selected uniformly from forty-eight pinned unmarked 320-token passages.' },
      { label: 'b = 1', title: 'Watermarked corpus', description: 'One score is selected uniformly from forty-eight pinned passages generated with the configured watermark.' },
    ],
    runtimeHint: 'The browser uses the lab’s existing scorer and pinned corpus. Python runs in a dedicated worker with an external deadline.',
    traceHint: 'The trace records the public construction, preset, lengths and call count. It never stores the hidden class or selected corpus index.',
    languages: ['python'],
    defaultTrials: 96,
    maxTrials: 960,
    pythonKit: { href: 'token-tell-python-kit.zip', label: 'Download the Python kit' },
    exportFilename: 'token-tell-score-distinguishing-experiment.json',
  });
  return mounted;
}
