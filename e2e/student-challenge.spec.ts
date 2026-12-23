import { expect, test, type Page } from '@playwright/test';

// Network-failure coverage must see first-use runtime fetches rather than a service-worker
// cache populated by an earlier serial case. Offline behavior has its own dedicated suite.
test.use({ serviceWorkers: 'block' });

const SOLUTION = `def adversary(oracle) -> int:
    sample = oracle.sample()
    return 1 if sample["score"] >= sample["threshold"] else 0
`;

async function enter(page: Page): Promise<void> {
  await page.goto('./#challenge');
  await expect(page.getByRole('button', { name: 'Full lab', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#challenge')).toBeVisible();
  await expect(page.locator('#student-code')).toBeVisible();
}

async function settleNavigation(page: Page): Promise<void> {
  await page.evaluate(() => new Promise<void>((resolve) => {
    let previousY = Number.NaN;
    let stableFrames = 0;
    const sample = (): void => {
      const y = window.scrollY;
      stableFrames = Number.isNaN(previousY) || Math.abs(y - previousY) < 0.5 ? stableFrames + 1 : 0;
      previousY = y;
      if (stableFrames >= 6) resolve();
      else requestAnimationFrame(sample);
    };
    sample();
  }));
}

async function runBatch(page: Page, trials: number): Promise<number> {
  await page.locator('#student-trials').fill(String(trials));
  await page.locator('#student-run').click();
  await expect(page.locator('#student-state')).toHaveAttribute('data-state', 'complete', { timeout: 180_000 });
  await expect(page.locator('#student-completed')).toHaveText(String(trials));
  return Number(await page.locator('#student-wins').textContent());
}

test.describe('Python Challenge', () => {
  test.describe.configure({ mode: 'serial' });
  test.setTimeout(300_000);

  test('standard identity, order, release pins, lazy runtime and legacy links remain exact', async ({ page }) => {
    const pythonRequests: string[] = [];
    page.on('request', (request) => { if (request.url().includes('/pyodide/')) pythonRequests.push(request.url()); });
    await page.goto('./');
    await expect(page.locator('.cl-hero + .challenge-callout a')).toHaveText('🎯 Challenge — write your own attack in Python and measure it →');
    await page.locator('.challenge-callout a').click();
    await expect(page.getByRole('button', { name: 'Full lab', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('#challenge h2')).toHaveText('Challenge');
    await expect(page.locator('.challenge-kind')).toHaveText('Distinguish');
    await expect(page.locator('.challenge-level')).toHaveText('Intermediate');
    await expect(page.locator('#challenge')).toHaveAttribute('data-language', 'python');
    await expect(page.locator('#challenge')).toHaveAttribute('data-runner-release', '2026.12.10.1');
    await expect(page.locator('#challenge')).toHaveAttribute('data-pyodide-version', '314.0.8');
    await expect(page.locator('input[name="student-language"]')).toHaveCount(0);
    expect(await page.locator('[data-challenge-part]').evaluateAll((nodes) => nodes.map((node) => (node as HTMLElement).dataset.challengePart))).toEqual(['title', 'goal', 'intro', 'reference', 'editor', 'execution', 'results', 'solution', 'share', 'kit']);
    await expect(page.locator('#student-python-kit a')).toHaveAttribute('href', 'token-tell-python-kit.zip');
    for (const anchor of ['student-adversary', 'attack-challenge', 'challenge']) {
      await page.goto(`#${anchor}`);
      await expect(page).toHaveURL(/#challenge$/);
      await expect(page.getByRole('button', { name: 'Full lab', exact: true })).toHaveAttribute('aria-pressed', 'true');
      await expect(page.locator('#student-code')).toBeVisible();
      await expect(page.locator('#challenge h2')).toBeInViewport();
    }
    expect(pythonRequests).toEqual([]);
  });

  test('Demo Challenge navigation settles on the canonical anchor', async ({ page }) => {
    for (const route of ['click', 'challenge', 'student-adversary', 'attack-challenge']) {
      await test.step(route, async () => {
        await page.goto('./?mode=demo');
        if (route === 'click') await page.locator('.challenge-callout a').click();
        else await page.evaluate((anchor) => { window.location.hash = anchor; }, route);
        await expect(page.getByRole('button', { name: 'Full lab', exact: true })).toHaveAttribute('aria-pressed', 'true');
        await expect(page).toHaveURL(/\?mode=lab#challenge$/);
        await expect(page.locator('#challenge h2')).toBeInViewport();
        await settleNavigation(page);
        await expect(page).toHaveURL(/\?mode=lab#challenge$/);
      });
    }
  });

  test('threshold program measures near eleven twelfths while the constant control stays near one half', async ({ page }) => {
    await enter(page);
    await page.locator('#student-code').fill(SOLUTION);
    const known = await runBatch(page, 240);
    expect(known).toBeGreaterThanOrEqual(195);
    expect(known).toBeLessThanOrEqual(236);
    await page.locator('#student-code').fill('def adversary(oracle) -> int:\n    oracle.sample()\n    return 0\n');
    const baseline = await runBatch(page, 240);
    expect(baseline).toBeGreaterThanOrEqual(90);
    expect(baseline).toBeLessThanOrEqual(150);
  });

  test('edits retire results, no-op events preserve them, reruns are fresh, and duplicates are ignored', async ({ page }) => {
    await enter(page);
    await page.locator('#student-code').fill('def adversary(oracle) -> int:\n    return 0\n');
    await page.locator('#student-trials').fill('12');
    await page.locator('#student-run').click();
    const first = await page.locator('#student-state').getAttribute('data-run-id');
    await page.locator('#student-run').dispatchEvent('click');
    await expect(page.locator('#student-state')).toHaveAttribute('data-state', 'complete', { timeout: 180_000 });
    await expect(page.locator('#student-batches-attempted')).toHaveText('1');
    await page.locator('#student-code').dispatchEvent('input');
    await page.locator('#student-trials').dispatchEvent('input');
    await expect(page.locator('#student-state')).toHaveAttribute('data-run-id', first!);
    await page.locator('#student-run').click();
    await expect(page.locator('#student-state')).toHaveAttribute('data-state', 'complete', { timeout: 180_000 });
    const second = await page.locator('#student-state').getAttribute('data-run-id');
    expect(second).not.toBe(first);
    await page.locator('#student-code').fill('def adversary(oracle) -> int:\n    return 1\n');
    await expect(page.locator('#student-state')).toHaveAttribute('data-state', 'retired');
    await expect(page.locator('#student-state')).toContainText('Run again');
  });

  test('fail-closed errors identify wrong types, oracle refusal, exception, timeout and oversized sharing', async ({ page }) => {
    await enter(page);
    for (const [source, message] of [
      ['def adversary(oracle) -> int:\n    return "0"\n', 'number 0 or 1'],
      ['def adversary(oracle) -> int:\n    oracle.sample("wrong")\n    return 0\n', 'sample takes no argument'],
      ["def adversary(oracle) -> int:\n    raise ValueError('student boom')\n", 'student boom'],
    ] as const) {
      await page.locator('#student-code').fill(source);
      await page.locator('#student-run').click();
      await expect(page.locator('#student-state')).toHaveAttribute('data-state', 'error', { timeout: 180_000 });
      await expect(page.locator('#student-state')).toContainText(message);
    }
    await page.locator('#student-code').fill('def adversary(oracle) -> int:\n    while True:\n        pass\n');
    await page.locator('#student-run').click();
    await expect(page.locator('#student-state')).toHaveAttribute('data-state', 'error', { timeout: 180_000 });
    await expect(page.locator('#student-state')).toContainText('time limit');
    await page.locator('#student-code').fill('def adversary(oracle) -> int:\n    return 0\n');
    await runBatch(page, 10);
    await page.locator('#student-code').fill(`# ${'x'.repeat(9000)}\ndef adversary(oracle) -> int:\n    return 0\n`);
    await page.locator('#student-share').click();
    await expect(page.locator('#student-share-status')).toContainText('too long to share as a link');
  });

  test('sample() shows only four public fields, None counts as no argument, and a second call stops the run', async ({ page }) => {
    await enter(page);
    // The page's runner turns True/False into 1/0; the kit's run_game.py does the same.
    await page.locator('#student-code').fill('def adversary(oracle) -> int:\n    s = oracle.sample(None)\n    print(sorted(s))\n    return s["score"] >= s["threshold"]\n');
    await runBatch(page, 10);
    await expect(page.locator('#student-output')).toHaveText("['edit_preset', 'score', 'threshold', 'token_count']");
    for (const [source, message] of [
      ['def adversary(oracle) -> int:\n    s = oracle.sample()\n    return 1 if s["scored_positions"] < 176 else 0\n', "KeyError: 'scored_positions'"],
      ['def adversary(oracle) -> int:\n    s = oracle.sample()\n    try:\n        oracle.sample()\n    except Exception:\n        pass\n    return 1 if s["score"] >= s["threshold"] else 0\n', 'sample may be called once'],
    ] as const) {
      await page.locator('#student-code').fill(source);
      await page.locator('#student-run').click();
      await expect(page.locator('#student-state')).toHaveAttribute('data-state', 'error', { timeout: 180_000 });
      await expect(page.locator('#student-state')).toContainText(message);
      await expect(page.locator('#student-completed')).toHaveText('0');
    }
  });

  test('runtime-load failure names the cause, links the kit, and recovers', async ({ page }) => {
    await page.route('**/pyodide/**', (route) => route.fulfill({ status: 404, body: 'gone' }));
    await enter(page);
    await page.locator('#student-code').fill('def adversary(oracle) -> int:\n    return 0\n');
    await page.locator('#student-run').click();
    await expect(page.locator('#student-state')).toHaveAttribute('data-state', 'error', { timeout: 60_000 });
    await expect(page.locator('#student-state')).toContainText('Python could not be loaded');
    await expect(page.locator('#student-python-fallback a')).toHaveAttribute('href', 'token-tell-python-kit.zip');
    await page.unroute('**/pyodide/**');
    await runBatch(page, 10);
  });

  test('Share my solution puts only code in the fragment and never auto-runs it', async ({ page, context }) => {
    await enter(page);
    const source = 'def adversary(oracle) -> int:\n    return 1  # shared\n';
    await page.locator('#student-code').fill(source);
    await page.locator('#student-share').click();
    const link = await page.locator('#student-share-link').inputValue();
    const url = new URL(link);
    expect([...url.searchParams]).toEqual([['mode', 'lab']]);
    expect(url.hash.startsWith('#share=')).toBe(true);
    const second = await context.newPage();
    const requests: string[] = [];
    second.on('request', (request) => requests.push(request.url()));
    await second.goto(link);
    await expect(second.getByRole('button', { name: 'Full lab', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await expect(second.locator('#student-code')).toHaveValue(source);
    await expect(second.locator('#student-share-status')).toContainText('It has not been run');
    await expect(second.locator('#student-attempted')).toHaveText('0');
    expect(requests.some((request) => request.includes('/pyodide/'))).toBe(false);
  });
});
