/**
 * Act IX — public detection.
 *
 * Every act above this one runs a detector that needs the watermarking key, and Act VII
 * says what follows: whoever can detect can also forge. This act builds the alternative
 * the literature proposes — Fairoze, Garg, Jha, Mahloujifar, Mahmoody and Wang, IACR
 * Communications in Cryptology 1(4), 2025 — at toy scale, and measures it with the same
 * instruments: a false-positive trial, two forgers, and Act IV's own edits.
 *
 * Every verdict on this panel comes from running the scheme in src/watermark/public/:
 * rejection sampling plants the bits, WebCrypto Ed25519 signs and verifies, and the
 * detector is handed a Verifier built from the public key's 32 bytes and nothing else.
 */

import texts from '../data/pinned/texts.json';
import { defaultConstruction, tokenizer, watermarkParams } from '../lab-config.ts';
import { REPEATS, STRENGTHS, deleteTokens, replaceTokens, truncate } from '../watermark/edits.ts';
import { freshKeys } from '../watermark/public/ed25519.ts';
import type { FreshKeys } from '../watermark/public/ed25519.ts';
import {
  MAX_ATTEMPTS, MESSAGE_TOKENS, SIGNATURE_BITS, WINDOW_TOKENS, detect, embed, plainSample,
  toyModel, watermark,
} from '../watermark/public/scheme.ts';
import type { Detection, Generation, ToyModel } from '../watermark/public/scheme.ts';
import { keyHolderSpoof } from '../watermark/public/spoof.ts';
import { scoreTokens } from '../watermark/score.ts';
import { armableReset, resetButton, runGuarded } from './busy.ts';
import {
  actHeader, button, clear, consequence, disclosure, el, fixed, integer, liveRegion, nextFrame,
  panel, provenanceTag, readout, reasoning, scroller, verdict,
} from './dom.ts';
import { thresholdForLength } from './score-card.ts';

const GPT2_EOS = 50256;

/** Unwatermarked texts in the false-positive trial. */
const NULL_TEXTS = 64;

/** Random 512-bit payloads the public-key forger plants. */
const RANDOM_FORGERIES = 8;

/** Length of the key holder's spoof, in tokens after the prompt. */
const SPOOF_TOKENS = 200;

/** " This sentence was written by a person." — appended by the fixture button. */
const HUMAN_SENTENCE = ' This sentence was written by a person.';

const hex = (bytes: Uint8Array): string =>
  Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');

const randomBytes = (n: number): Uint8Array => crypto.getRandomValues(new Uint8Array(n));

/** What one press of Detect established, kept so the checks can be re-read. */
interface Session {
  readonly keys: FreshKeys;
  readonly r: Uint8Array;
  readonly model: ToyModel;
  readonly generation: Generation;
  readonly text: string;
  readonly tokens: number[];
}

export function renderAct9(root: HTMLElement): Promise<void> {
  clear(root);
  root.append(...actHeader(
    'act-9',
    'Act IX',
    'Public detection',
    'Every detector above needs the key that made the mark, so anyone able to detect can ' +
    'also forge. Here a signature is hidden in the word choices instead: anyone holding the ' +
    'public key can check it, and holding it is not enough to forge one.',
  ));

  // One keypair and one generation per render. Everything below reads this session; a
  // global reset re-renders and therefore makes a fresh key.
  let session: Session | null = null;
  const sessionReady: ((s: Session) => void)[] = [];
  const whenReady = (fn: (s: Session) => void): void => {
    if (session) fn(session);
    else sessionReady.push(fn);
  };

  root.append(renderFrame());
  const detectPanel = renderDetectPanel((s) => {
    session = s;
    for (const fn of sessionReady.splice(0)) fn(s);
  });
  root.append(detectPanel.node);
  root.append(renderForgers(whenReady));
  root.append(renderFalsePositives(whenReady));
  root.append(renderRobustness(whenReady));
  root.append(renderGuarantees());
  // Resolves once the key exists, the bits are planted and the text has been detected
  // once, or once the failure notice is up.
  return detectPanel.ready;
}

function renderFrame(): HTMLElement {
  return panel('The symmetric problem, and the public answer', [
    el('p', {}, [
      'SynthID-Text’s detector recomputes the g-values, and computing them takes the ' +
      'watermarking key. The key that lets you detect is the key that lets you choose words ' +
      'the detector will accept, so detection can only be handed to people trusted to mark.',
    ]),
    el('p', {}, [
      'Fairoze, Garg, Jha, Mahloujifar, Mahmoody and Wang replace the keyed statistic with a ' +
      'digital signature. The model samples a short run of tokens — the message — signs a ' +
      'hash of it, masks the signature with a second hash, and then plants the masked bits ' +
      'one at a time: it keeps sampling the next token until that token’s hash equals the ' +
      'bit it needs. The detector reads the message, recomputes the bits from the tokens ' +
      'that follow, unmasks them and checks the signature with the public key.',
    ]),
    el('p', { class: 'note' }, [
      `This build is toy-scale: Ed25519 gives ${integer(SIGNATURE_BITS)} bits, one token ` +
      `carries one bit, and the message is ${integer(MESSAGE_TOKENS)} tokens, so one mark ` +
      `occupies ${integer(WINDOW_TOKENS)} tokens. The "model" draws every token ` +
      'independently from one pinned GPT-2 next-token distribution, so the text is word ' +
      'salad. What is real is the cryptography: the signing, the planting and the checking.',
    ]),
    reasoning([
      el('ul', {}, [
        el('li', { text: 'The paper implements BLS signatures; this build uses Ed25519 ' +
          '(RFC 8032) through WebCrypto, 512 bits.' }),
        el('li', { text: 'No error-correcting code: Encode is the identity and γ = 0. A bit ' +
          `that ${integer(MAX_ATTEMPTS)} draws cannot reach stops the generation instead of ` +
          'being planted wrong.' }),
        el('li', { text: 'One token per bit and one bit per block, with the message length ' +
          'kept separate from the block length, as the paper’s Figure 1 draws it.' }),
        el('li', { text: 'The blocks are read where Algorithm 4 writes them, directly after ' +
          'the message; Algorithm 6 as printed starts one token later.' }),
        el('li', { text: 'A stationary toy distribution stands in for the language model, ' +
          'so the min-entropy per block is that of one token, far below what the paper’s ' +
          'distortion-freeness argument assumes. The measured imbalance is printed below.' }),
      ]),
    ], 'What this build changes from the paper'),
  ], provenanceTag('paper', 'Fairoze et al. 2025, Algorithms 2–6'));
}

function decodeWindow(model: ToyModel, tokens: readonly number[]): string {
  const text = new Map(model.ids.map((id, i) => [id, model.texts[i]]));
  return tokens.map((t) => text.get(t) ?? tokenizer().decode([t])).join('');
}

function renderDetectPanel(onSession: (s: Session) => void): { node: HTMLElement; ready: Promise<void> } {
  const model = toyModel();
  const promptText = tokenizer().decode(model.prompt);
  const progress = el('p', { class: 'progress' });
  const generationOut = el('div', { class: 'readout-host' });
  const textarea = el('textarea', {
    id: 'act9-text',
    spellcheck: 'false',
    'aria-describedby': 'act9-text-help',
  }) as HTMLTextAreaElement;
  const results = liveRegion('Public detection result');
  const rawHost = el('div');

  let current: Session | null = null;
  let checkedText: string | null = null;

  const detectButton = button('Detect with the public key', () => { void runDetect(); }, true);
  const appendButton = button('Append a human sentence', () => {
    textarea.value += HUMAN_SENTENCE;
    retire();
  });
  const editButton = button('Change one word inside the window', () => {
    if (!current) return;
    const ids = tokenizer().encode(textarea.value);
    // Deep inside the signature-carrying blocks, wherever the text currently puts them.
    const index = Math.min(ids.length - 1, model.prompt.length + MESSAGE_TOKENS + 200);
    const replacement = model.ids.find((id) => id !== ids[index]) ?? model.ids[0];
    ids[index] = replacement;
    textarea.value = tokenizer().decode(ids);
    retire();
  });
  const controls = [detectButton, appendButton, editButton];
  for (const c of controls) c.disabled = true;

  const retire = (): void => {
    if (checkedText === null || textarea.value === checkedText) return;
    checkedText = null;
    clear(results);
    results.append(el('p', { class: 'note', 'data-retired': 'true' }, [
      'The text changed, so the previous verdict was retired. Detect again to check what is ' +
      'in the box now.',
    ]));
  };
  textarea.addEventListener('input', retire);

  // `startedBy` is left out for a press of Detect or the act's reset, and is `null` when the
  // render-time generation below runs it: no reader action started that one.
  const runDetect = (startedBy?: null): Promise<void> => runGuarded(async () => {
    if (!current) return;
    const tokens = tokenizer().encode(textarea.value);
    const detection = await detect(current.keys.verifier, current.r, tokens);
    checkedText = textarea.value;
    clear(results);
    results.append(...renderDetection(current, tokens, detection));
    clear(rawHost);
    rawHost.append(renderRaw(current, tokens, detection));
  }, {
    controls, region: results, progress, busyText: 'Checking every window with the public key…',
    ...(startedBy === null ? { startedBy } : {}),
  });

  const reset = (): void => {
    if (!current) return;
    textarea.value = current.text;
    void runDetect();
  };

  const generate = (): Promise<void> => runGuarded(async () => {
    const keys = await freshKeys();
    const r = randomBytes(32);
    const generation = await watermark(keys.signer, r, randomBytes(32), model);
    const text = promptText + decodeWindow(model, generation.window);
    const tokens = [...model.prompt, ...generation.window];
    current = { keys, r, model, generation, text, tokens };
    textarea.value = text;
    clear(generationOut);
    generationOut.append(renderGeneration(current));
    for (const c of controls) c.disabled = false;
    onSession(current);
    await runDetect(null);
  }, {
    region: generationOut, progress, busyText: 'Generating a key, signing, and planting 512 bits…',
    // Only ever run when the act is built (on load, and again after a global reset), so no
    // reader action started it, whatever holds focus by the time it begins.
    startedBy: null,
  });

  const ready = nextFrame().then(generate);

  const node = panel('Generate, then detect with the public key only', [
    el('p', {}, [
      'On arrival the page generates a fresh Ed25519 keypair whose private half cannot be ' +
      'exported, samples a 16-token message, signs it and plants the masked signature into ' +
      'the next 512 tokens. The detector below is given the public key and the public seed r ' +
      '— nothing else.',
    ]),
    progress,
    generationOut,
    el('p', { id: 'act9-text-help', class: 'note' }, [
      'Edit the text freely and detect again. Words outside the marked window can be ' +
      'anything; one word changed inside it is enough to make the signature fail.',
    ]),
    el('div', { class: 'controls' }, [
      ...controls,
      resetButton('Reset act', reset),
    ]),
    el('div', { class: 'field' }, [
      el('label', { for: 'act9-text', text: 'Text to check' }),
      textarea,
    ]),
    results,
    rawHost,
    renderLimitation(),
  ], provenanceTag('paper', 'Algorithm 6, public detection'));
  return { node, ready };
}

function renderGeneration(s: Session): HTMLElement {
  const g = s.generation;
  const attempts = g.attempts.reduce((a, b) => a + b, 0);
  const bias = g.massOnOne.reduce((a, m) => a + Math.abs(m - 0.5), 0) / g.massOnOne.length;
  return readout([
    ['Public key (Ed25519, 32 bytes)', hex(s.keys.verifier.publicKey)],
    ['Public seed r', hex(s.r)],
    ['Private key exportable', s.keys.privateKeyExtractable ? 'yes' : 'no'],
    ['Message tokens', integer(g.message.length)],
    ['Signature bits planted', integer(g.codeword.length)],
    ['Tokens in the marked window', integer(g.window.length)],
    ['Model draws used', integer(g.drawsUsed)],
    ['Draws per planted bit (mean)', fixed(attempts / g.codeword.length, 3)],
    ['Mean |P(hash bit = 1) − ½| per block', fixed(bias, 4)],
  ], 'The generation', { stackWhenNarrow: true });
}

interface Check { readonly label: string; readonly pass: boolean; readonly detail: string }

function renderDetection(s: Session, tokens: number[], d: Detection): Node[] {
  const outside = d.verified ? tokens.length - WINDOW_TOKENS : tokens.length;
  const checks: Check[] = [
    {
      label: 'The signature verifies under the public key',
      pass: d.verified,
      detail: d.verified
        ? `Ed25519 Verify accepted the window starting at token ${integer(d.start)}.`
        : `No window of ${integer(WINDOW_TOKENS)} tokens unmasked to a valid signature.`,
    },
    {
      label: 'The detector held only the public key',
      pass: s.keys.verifier.key.type === 'public',
      detail: `The key object handed to the detector is of type "${s.keys.verifier.key.type}".`,
    },
    {
      label: 'The signing key cannot leave the generator',
      pass: !s.keys.privateKeyExtractable,
      detail: 'WebCrypto reports the private key as not extractable.',
    },
  ];
  const result: Node[] = [
    d.verified
      ? verdict('evidence', 'Verified with the public key',
        `Window at tokens ${integer(d.start)}–${integer((d.start ?? 0) + WINDOW_TOKENS - 1)}, ` +
        `found after examining ${integer(d.windowsTried)} windows.`)
      : verdict('none', 'Not verified',
        `${integer(d.windowsTried)} windows examined; none carried a valid signature.`),
    el('ul', { class: 'act9-checks', role: 'list' }, checks.map((c) =>
      el('li', { 'data-enforced': 'true', 'data-pass': String(c.pass) }, [
        verdict(c.pass ? 'evidence' : 'alarm', `${c.label}: ${c.pass ? 'yes' : 'no'}`, c.detail),
      ]))),
    readout([
      ['Tokens in the text', integer(tokens.length)],
      ['Windows examined', integer(d.windowsTried)],
      ['Tokens covered by the signature', integer(d.verified ? WINDOW_TOKENS : 0)],
      ['Tokens the signature says nothing about', integer(outside)],
    ], 'What the verdict covers'),
  ];
  return result;
}

function renderRaw(s: Session, tokens: number[], d: Detection): HTMLElement {
  const raw = {
    scheme: 'Fairoze et al. 2025, toy scale: Ed25519, l_m = 16, one bit per token, gamma = 0',
    publicKeyHex: hex(s.keys.verifier.publicKey),
    rHex: hex(s.r),
    messageTokens: MESSAGE_TOKENS,
    signatureBits: SIGNATURE_BITS,
    windowTokens: WINDOW_TOKENS,
    tokens,
    detection: {
      verified: d.verified,
      start: d.start,
      windowsTried: d.windowsTried,
      recoveredSignatureHex: d.candidate ? hex(d.candidate.recovered) : null,
    },
    generation: {
      messageIds: s.generation.message,
      signatureHex: hex(s.generation.signature),
      drawsUsed: s.generation.drawsUsed,
    },
  };
  return disclosure('Raw values, for re-deriving the verdict elsewhere', () => [
    scroller('Raw values of the public detection', [
      el('pre', { id: 'act9-raw', class: 'mono', text: JSON.stringify(raw, null, 1) }),
    ]),
  ], { eager: true, class: 'raw-data' });
}

/** The scoped negative claim. It never folds: it is what a verified result does not say. */
function renderLimitation(): HTMLElement {
  return el('div', { class: 'act9-limitation' }, [
    el('p', { class: 'act-headline-label', text: 'What a verified result does not say' }),
    el('p', {}, [
      `The signature covers one window of exactly ${integer(WINDOW_TOKENS)} tokens and ` +
      'nothing else. Press Append a human sentence and detect: the text now holds a sentence ' +
      'no model produced, and every check above stays green. Press Change one word inside ' +
      'the window instead and it fails. A public detector proves that these exact tokens ' +
      'came from whoever holds the signing key — or were copied from that output — not who ' +
      'wrote the text around them, and not that any of it is true.',
    ]),
  ]);
}

function renderForgers(whenReady: (fn: (s: Session) => void) => void): HTMLElement {
  const output = liveRegion('Forgery attempts');
  const progress = el('p', { class: 'progress' });
  const runButton = button('Run both forgers', () => { void start(); });
  runButton.disabled = true;
  whenReady(() => { runButton.disabled = false; });
  let ready: Session | null = null;
  whenReady((s) => { ready = s; });

  const run = async (): Promise<void> => {
    const s = ready;
    if (!s) return;
    clear(output);
    progress.textContent = 'Forging…';
    // The symmetric forger: the lab's own keys, the lab's own detector, no model.
    const spoof = keyHolderSpoof(s.model.prompt, s.model.ids, SPOOF_TOKENS, watermarkParams,
      defaultConstruction);
    const spoofScore = scoreTokens(spoof, watermarkParams, defaultConstruction, GPT2_EOS);
    const cutoff = thresholdForLength(spoof.length);
    const spoofDetected = spoofScore.score !== null && cutoff.value !== null &&
      spoofScore.score >= cutoff.value;
    await nextFrame();

    // The public forger: (pk, r) and the genuine text, nothing else.
    const attempts: { what: string; verified: boolean }[] = [];
    for (let i = 0; i < RANDOM_FORGERIES; i++) {
      const forged = embed(s.r, s.generation.message, randomBytes(64), randomBytes(32), s.model);
      attempts.push({
        what: `Random 512-bit payload ${i + 1}, planted behind the genuine message`,
        verified: (await detect(s.keys.verifier, s.r, forged)).verified,
      });
    }
    const message = [...s.generation.message];
    message[0] = s.model.ids.find((id) => id !== message[0]) ?? message[0];
    const moved = embed(s.r, message, s.generation.signature, randomBytes(32), s.model);
    attempts.push({
      what: 'The genuine signature, read off the page and planted behind a message one word different',
      verified: (await detect(s.keys.verifier, s.r, moved)).verified,
    });
    const copied = [...plainSample(randomBytes(32), 24, s.model), ...s.generation.window];
    const copy = await detect(s.keys.verifier, s.r, copied);
    const forgeries = attempts.filter((a) => a.verified).length;
    progress.textContent = 'Done.';

    output.append(
      el('div', { class: 'act9-forgers' }, [
        el('div', { class: 'act9-forger', 'data-forger': 'symmetric' }, [
          el('h3', { text: 'A SynthID key holder' }),
          spoofDetected
            ? verdict('alarm', 'Accepted as watermarked',
              'The keyed detector scored text no model produced above its own threshold.')
            : verdict('none', 'Not accepted',
              'This spoof did not clear the threshold.'),
          readout([
            ['Mean g-score of the spoof', fixed(spoofScore.score)],
            ['Threshold at target FPR 1%', fixed(cutoff.value ?? Number.NaN)],
            ['Scored positions', integer(spoofScore.scoredPositions)],
            ['Language-model draws', '0'],
          ], 'The key holder’s spoof'),
          el('p', { class: 'note' }, [
            `Each of the ${integer(SPOOF_TOKENS)} words is, of the ${integer(s.model.ids.length)} ` +
            'words the toy model can say, the one whose g-values under the lab’s published keys ' +
            'sum highest at that position. Nothing was sampled.',
          ]),
        ]),
        el('div', { class: 'act9-forger', 'data-forger': 'public' }, [
          el('h3', { text: 'A public-key holder' }),
          forgeries === 0
            ? verdict('evidence', `0 of ${integer(attempts.length)} forgeries verified`,
              'Planting bits is public; planting bits that unmask to a valid signature is not.')
            : verdict('alarm', `${integer(forgeries)} of ${integer(attempts.length)} forgeries verified`,
              'A forgery verified. That would be an Ed25519 forgery.'),
          scroller('Public-key forgery attempts', [
            el('table', { class: 'act9-forgery-table' }, [
              el('thead', {}, [el('tr', {}, [
                el('th', { text: 'Attempt' }), el('th', { text: 'Verified' }),
              ])]),
              el('tbody', {}, attempts.map((a) => el('tr', {}, [
                el('td', { text: a.what }), el('td', { text: a.verified ? 'yes' : 'no' }),
              ]))),
            ]),
          ]),
          el('p', { class: 'note', 'data-copy-verified': String(copy.verified) }, [
            `Copying the genuine window verbatim behind 24 other words ${copy.verified
              ? 'verified' : 'did not verify'}. The soundness definition excludes exactly ` +
            'this: a forgery only counts if it shares no message-length run of tokens with ' +
            'text the key holder produced.',
          ]),
        ]),
      ]),
      consequence('Gave each forger everything its detector needs',
        `the key holder’s text ${spoofDetected ? 'was accepted' : 'was refused'}; ` +
        `${integer(forgeries)} of ${integer(attempts.length)} public-key forgeries verified.`),
    );
  };

  const resetControl = armableReset('Reset the forgers',
    'Nothing has been forged yet. Press Run both forgers first; this then clears what they made.',
    () => { clear(output); progress.textContent = ''; });
  const start = (): Promise<void> => runGuarded(run, {
    controls: [runButton, resetControl.node],
    region: output,
    onError: () => { progress.textContent = ''; },
    onSettled: () => { if (output.childElementCount > 0) resetControl.arm(); },
  });

  return panel('Who can forge', [
    el('p', {}, [
      'Each forger is given everything its detector needs and asked for text the detector ' +
      'accepts but the model never produced. For SynthID-Text that is the watermarking key. ' +
      'For the public scheme it is the public key, r, and the genuine watermarked text.',
    ]),
    el('div', { class: 'controls' }, [runButton, resetControl.node]),
    resetControl.note,
    progress,
    output,
  ], provenanceTag('paper', 'soundness, Definition 2.9'));
}

function renderFalsePositives(whenReady: (fn: (s: Session) => void) => void): HTMLElement {
  const output = liveRegion('False-positive trial');
  const progress = el('p', { class: 'progress' });
  const runButton = button(`Check ${NULL_TEXTS} unwatermarked texts`, () => { void start(); });
  runButton.disabled = true;
  let ready: Session | null = null;
  whenReady((s) => { ready = s; runButton.disabled = false; });

  const run = async (): Promise<void> => {
    const s = ready;
    if (!s) return;
    clear(output);
    progress.textContent = 'Checking unwatermarked texts…';
    let positives = 0;
    let windows = 0;
    for (let i = 0; i < NULL_TEXTS; i++) {
      const tokens = [...s.model.prompt, ...plainSample(randomBytes(32), WINDOW_TOKENS, s.model)];
      const d = await detect(s.keys.verifier, s.r, tokens);
      windows += d.windowsTried;
      if (d.verified) positives += 1;
      if (i % 8 === 7) {
        progress.textContent = `Checked ${i + 1} of ${NULL_TEXTS} texts…`;
        await nextFrame();
      }
    }
    progress.textContent = 'Done.';
    output.append(
      readout([
        ['Unwatermarked texts, same toy model', integer(NULL_TEXTS)],
        ['Windows examined', integer(windows)],
        ['Texts the public detector accepted', integer(positives)],
      ], 'Public false positives', { stackWhenNarrow: true }),
      el('p', { class: 'note' }, [
        `Measured: ${integer(positives)} of ${integer(NULL_TEXTS)}. There is no threshold to ` +
        'set here. Every window unmasks to a 512-bit string, and for unwatermarked text that ' +
        'string is pseudorandom, so accepting it would mean it happened to be a valid Ed25519 ' +
        'signature on a message the key holder never signed. The bound on the false-positive ' +
        'rate is the bound on forging the signature, not a tuned tail. The keyed detector in ' +
        'Act II instead accepts about 1% of unwatermarked text by design: its threshold is ' +
        'placed for a 1% target false-positive rate on a null corpus.',
      ]),
    );
  };

  const resetControl = armableReset('Reset the trial',
    'Nothing has been checked yet. Press the check first; this then clears the count.',
    () => { clear(output); progress.textContent = ''; });
  const start = (): Promise<void> => runGuarded(run, {
    controls: [runButton, resetControl.node],
    region: output,
    onError: () => { progress.textContent = ''; },
    onSettled: () => { if (output.childElementCount > 0) resetControl.arm(); },
  });

  return panel('False positives', [
    el('p', {}, [
      'Fresh texts from the same toy model, with no watermarking, each checked under this ' +
      'page’s public key at every window position.',
    ]),
    el('div', { class: 'controls' }, [runButton, resetControl.node]),
    resetControl.note,
    progress,
    output,
  ], provenanceTag('demo', 'toy model, measured on this page’s key'));
}

interface EditRow {
  readonly attack: string;
  readonly strength: number;
  readonly runs: number;
  readonly keyed: number;
  readonly pub: number;
  readonly expected: number | null;
}

function renderRobustness(whenReady: (fn: (s: Session) => void) => void): HTMLElement {
  const output = liveRegion('Robustness comparison');
  const progress = el('p', { class: 'progress' });
  const runButton = button('Run Act IV’s edits on both detectors', () => { void start(); });
  runButton.disabled = true;
  let ready: Session | null = null;
  whenReady((s) => { ready = s; runButton.disabled = false; });

  const run = async (): Promise<void> => {
    const s = ready;
    if (!s) return;
    clear(output);
    progress.textContent = 'Editing…';
    const keyedText = tokenizer().encode(texts.samples.watermarked.text);
    const keyedDetected = (tokens: number[]): boolean => {
      const result = scoreTokens(tokens, watermarkParams, defaultConstruction, GPT2_EOS);
      const cutoff = thresholdForLength(tokens.length).value;
      return result.score !== null && cutoff !== null && result.score >= cutoff;
    };
    const publicVerified = async (tokens: number[]): Promise<boolean> =>
      (await detect(s.keys.verifier, s.r, tokens)).verified;
    const rows: EditRow[] = [];
    for (const strength of STRENGTHS) {
      rows.push({
        attack: 'truncation', strength, runs: 1,
        keyed: keyedDetected(truncate(keyedText, strength)) ? 1 : 0,
        pub: (await publicVerified(truncate(s.tokens, strength))) ? 1 : 0,
        expected: truncate(s.tokens, strength).length >= s.model.prompt.length + WINDOW_TOKENS ? 1 : 0,
      });
      for (const [attack, edit] of [['deletion', deleteTokens], ['replacement', replaceTokens]] as const) {
        let keyed = 0;
        let pub = 0;
        for (let repeat = 0; repeat < REPEATS; repeat++) {
          if (keyedDetected(edit(keyedText, strength, repeat))) keyed += 1;
          if (await publicVerified(edit(s.tokens, strength, repeat))) pub += 1;
        }
        rows.push({
          attack, strength, runs: REPEATS, keyed, pub,
          // Deletion leaves the window intact only if none of its tokens is deleted.
          expected: attack === 'deletion' ? (1 - strength) ** WINDOW_TOKENS : null,
        });
      }
      progress.textContent = `Edited at ${Math.round(strength * 100)}% …`;
      await nextFrame();
    }
    progress.textContent = 'Done.';
    const first = rows.filter((r) => r.strength === STRENGTHS[0] && r.attack !== 'truncation');
    const keyedFirst = first.reduce((a, r) => a + r.keyed, 0);
    const pubFirst = first.reduce((a, r) => a + r.pub, 0);
    const runsFirst = first.reduce((a, r) => a + r.runs, 0);
    output.append(
      consequence(`Deleted or replaced ${Math.round(STRENGTHS[0] * 100)}% of tokens`,
        `the keyed detector still found its mark in ${integer(keyedFirst)} of ` +
        `${integer(runsFirst)} runs; the public detector verified ${integer(pubFirst)} of ` +
        `${integer(runsFirst)}.`),
      scroller('Edits against both detectors', [
        el('table', { class: 'act9-robustness-table' }, [
          el('thead', {}, [el('tr', {}, [
            el('th', { text: 'Edit' }),
            el('th', { class: 'num', text: 'Strength' }),
            el('th', { class: 'num', text: 'Runs' }),
            el('th', { class: 'num', text: 'Keyed detector above 1% threshold' }),
            el('th', { class: 'num', text: 'Public detector verified' }),
            el('th', { class: 'num', text: 'P(window untouched)' }),
          ])]),
          el('tbody', {}, rows.map((r) => el('tr', { 'data-attack': r.attack }, [
            el('td', { text: r.attack }),
            el('td', { class: 'num', text: `${Math.round(r.strength * 100)}%` }),
            el('td', { class: 'num', text: integer(r.runs) }),
            el('td', { class: 'num', text: integer(r.keyed) }),
            el('td', { class: 'num', text: integer(r.pub) }),
            el('td', {
              class: 'num',
              text: r.expected === null ? 'n/a'
                : r.attack === 'truncation' ? integer(r.expected) : r.expected.toPrecision(3),
            }),
          ]))),
        ]),
      ]),
      el('p', { class: 'note' }, [
        'The keyed column edits Act IV’s pinned SynthID sample; the public column edits the ' +
        'text generated above. Both use Act IV’s edit functions, seeds and strengths. For ' +
        `deletion, the last column is (1 − strength)^${integer(WINDOW_TOKENS)}: the chance ` +
        'that not one token of the marked window is touched. Replacement can redraw the ' +
        'word it replaces, so its chance is slightly higher and is not printed. For ' +
        'truncation it is 1 when a whole window is kept and 0 when it is not.',
      ]),
    );
  };

  const resetControl = armableReset('Reset the edits',
    'Nothing has been edited yet. Press Run Act IV’s edits first; this then clears the table.',
    () => { clear(output); progress.textContent = ''; });
  const start = (): Promise<void> => runGuarded(run, {
    controls: [runButton, resetControl.node],
    region: output,
    onError: () => { progress.textContent = ''; },
    onSettled: () => { if (output.childElementCount > 0) resetControl.arm(); },
  });

  return panel('How many edits break it', [
    el('p', {}, [
      'One. A signature is binary and covers exact tokens, so one changed token inside the ' +
      'window is as fatal as a thousand, and a mark survives only if some whole window ' +
      'survives. The paper’s robustness guarantee says exactly that: detection holds as long ' +
      `as a run of twice the window length is kept intact. The keyed statistic instead ` +
      'degrades with the fraction edited. Below, the same edits against both.',
    ]),
    el('div', { class: 'controls' }, [runButton, resetControl.node]),
    resetControl.note,
    progress,
    output,
  ], provenanceTag('paper', 'robustness, Lemma 3.5'));
}

function renderGuarantees(): HTMLElement {
  const rows: [string, string, string][] = [
    ['Who can detect',
      'a holder of the watermarking key',
      'anyone holding the public key and r'],
    ['Who can make text the detector accepts',
      'anyone who can detect — it is the same key',
      'only the signing-key holder: any accepted text repeats at least ' +
      `${integer(MESSAGE_TOKENS)} consecutive tokens of its output (soundness, Definition ` +
      '2.9 and Lemma 3.4) — in practice, a copied window'],
    ['False positives on unmarked text',
      'set by a threshold; 1% target here',
      'bounded by the chance of forging Ed25519; no threshold'],
    ['What survives editing',
      'a mean that falls with the fraction edited',
      `nothing, unless a whole ${integer(WINDOW_TOKENS)}-token window survives (Lemma 3.5 ` +
      'asks for twice that, contiguous)'],
  ];
  return panel('What each scheme guarantees', [
    scroller('Guarantees compared', [
      el('table', { class: 'act9-guarantee-table' }, [
        el('thead', {}, [el('tr', {}, [
          el('th', { text: 'Property' }),
          el('th', { text: 'SynthID-Text (Acts I–IV)' }),
          el('th', { text: 'Public detection (this act)' }),
        ])]),
        el('tbody', {}, rows.map(([p, a, b]) => el('tr', {}, [
          el('th', { scope: 'row', text: p }), el('td', { text: a }), el('td', { text: b }),
        ]))),
      ]),
    ]),
    el('p', { class: 'note' }, [
      'The paper proves soundness by reduction to the signature’s unforgeability, modelling ' +
      'the hashes as random oracles, and states distortion-freeness only under an entropy ' +
      'assumption this toy model does not meet. Neither scheme says who wrote a text.',
    ]),
  ], provenanceTag('paper', 'Fairoze et al. 2025, Section 2.4 and Lemmas 3.3–3.5'));
}
