import { mountStudentWorkspace, type StudentExercise } from 'crypto-lab-hidden-bit/experiments';

import { withReading } from './reading.ts';
import { createTokenChallenge } from './token-challenge.ts';

export const STARTER = `def adversary(oracle) -> int:
    sample = oracle.sample()
    score = sample["score"]
    threshold = sample["threshold"]
    # TODO: return 0 for unmarked or
    # 1 for watermarked.
    return 0
`;

export const SOLUTION = `def adversary(oracle) -> int:
    sample = oracle.sample()
    score = sample["score"]
    threshold = sample["threshold"]
    # Detector rule: a score at or above
    # the threshold means watermarked.
    if score >= threshold:
        return 1
    return 0
`;

const jsShapeOnly = `async function attack(oracle) {
  const sample = await oracle.sample();
  void sample;
  return 0;
}`;

const exercises: StudentExercise<0 | 1>[] = [{
  id: 'no-edit-score',
  label: 'No-edit detector score',
  description: 'Your program gets the detector score of one 320-token passage. Answer 0 if the passage is unmarked, or 1 if it was written with this lab’s watermark key.',
  inputHint: 'In each game the lab flips a fair coin to choose the class, then picks one of the 48 stored passages of that class at random. The key, the passages and the threshold are the same in every game, and no passage was edited.',
  apiHint: 'oracle.sample() takes no argument and works once per game. It returns a dictionary with score, threshold, token_count (320) and edit_preset ("none"). Return 0 (unmarked) or 1 (watermarked).',
  metric: {
    kind: 'distinguishing',
    explanation: 'Success rate is the share of games in which your answer was the right class. Signed advantage is 2 × success rate − 1: 0 is no better than a coin flip, 1 is always right. Over all 96 stored passages the threshold rule is right 88 times (success 11/12, advantage 5/6). Always answering 0 is right exactly half the time.',
  },
  card: withReading('challenge', {
    construction: 'This lab’s detector: the mean g-value score from SynthID-Text, computed on 48 unmarked and 48 watermarked GPT-2 passages of 320 tokens each, stored in the lab.',
    game: 'A fair coin chooses the class. The lab scores one stored passage of that class and gives your program the score and the detector’s threshold. Your program answers 0 (unmarked) or 1 (watermarked).',
    budget: 'One sample() call per game. A second call, an argument, or an answer other than 0 or 1 stops the run with an error.',
    predict: 'The rule “score ≥ threshold” makes some mistakes. Out of the 96 stored passages, how many do you think it gets right? What success rate do you expect for a program that always answers 0?',
  }),
  starter: jsShapeOnly,
  python: {
    starter: STARTER,
    apiHint: 'def adversary(oracle) -> int: call oracle.sample() once, then return 0 (unmarked) or 1 (watermarked).',
  },
  worked: {
    source: jsShapeOnly,
    pythonSource: SOLUTION,
    title: 'Compare the score with the threshold',
    prediction: 'Over all 96 stored passages this rule is right 88 times: success rate 11/12 (about 91.7%) and signed advantage 5/6 (about 0.83). A run of random games lands near these numbers, not exactly on them. Always answering 0 gives success 1/2 and advantage 0.',
    explanation: 'Text written with the key pushes the mean g-value above 0.5, so a high score is evidence for the watermark. The threshold is the highest of the 48 unmarked scores. With “≥” the rule accepts 41 of the 48 watermarked passages. It rejects 47 of the 48 unmarked ones; the one whose score equals the threshold counts as watermarked. Two shortcuts would do better here, but neither is a detector. First, many watermarked passages in this corpus repeat the same few words, so few of their positions are scored. That is why sample() does not show that number. Second, the 96 scores are public, so a program that memorizes them is almost always right. Both shortcuts measure this small corpus, not the watermark. The result holds only for this key, these passages and this detector.',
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
    goal: 'Write a program that reads one detector score and decides whether the passage is unmarked (0) or watermarked (1), then measure how often it is right.',
    intro: 'This lab’s watermark detector turns a passage into one number, the score (the mean g-value from Act II), and compares it with a threshold. In each game your program sees the score of one stored passage and decides which class it came from. The result shows how well a rule separates these 96 stored passages under this lab’s key. It says nothing about other text, other keys or other watermarking products.',
    rules: 'Each game flips a fair coin for the class and picks one stored passage of that class at random. The lab recomputes that passage’s score with its own detector before your program sees it. No passage was edited. A wrong call, a wrong answer type, an error in your program or a time-out stops the run.',
    worlds: [
      { label: 'b = 0', title: 'Unmarked passages', description: 'The score of one of 48 stored GPT-2 passages written without the watermark, chosen at random.' },
      { label: 'b = 1', title: 'Watermarked passages', description: 'The score of one of 48 stored GPT-2 passages written with this lab’s watermark key, chosen at random.' },
    ],
    runtimeHint: 'Your Python runs in a separate sandbox in this browser tab, with a 4-second limit for each game. The lab’s own detector computes every score.',
    traceHint: 'After each game you see your answer, the true class and the one call your program made. The passage that was chosen is not shown.',
    languages: ['python'],
    defaultTrials: 96,
    maxTrials: 960,
    pythonKit: { href: 'token-tell-python-kit.zip', label: 'Download the Python kit' },
    exportFilename: 'token-tell-score-distinguishing-experiment.json',
  });
  return mounted;
}
