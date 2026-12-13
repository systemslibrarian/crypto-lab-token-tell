import { expect, test } from '@playwright/test';

test('stripping reports no local manifest and no assertion result, not no provenance', async ({ page }) => {
  await page.goto('./?mode=demo');
  const act = page.locator('#act-5');
  await expect(act.locator('.verdict')).toContainText('Verification passed');
  await act.getByRole('button', { name: 'Strip the manifest' }).click();
  await expect(act.locator('.verdict')).toContainText('No manifest');
  await expect(act.locator('.verdict')).toContainText('no attached local manifest');
  await expect(act.locator('.verdict')).not.toContainText('no provenance');
  const assertionValue = act.getByText('Assertion hashes match', { exact: true })
    .locator('xpath=following-sibling::dd[1]');
  await expect(assertionValue).toHaveText('n/a');
});

test('an edit during asynchronous signing can never inherit the old passing result', async ({ page }) => {
  await page.addInitScript(() => {
    const subtle = globalThis.crypto?.subtle;
    if (!subtle) return;
    const original = subtle.sign.bind(subtle) as unknown as (...args: unknown[]) => Promise<ArrayBuffer>;
    Object.defineProperty(subtle, 'sign', {
      configurable: true,
      value: (...args: unknown[]) => new Promise((resolve, reject) => {
        window.setTimeout(() => void original(...args).then(resolve, reject), 1000);
      }),
    });
  });
  await page.goto('./?mode=demo');
  await expect(page.locator('#sign-asset')).toBeDisabled();
  await expect(page.locator('#lie-asset')).toBeDisabled();
  await page.locator('#sign-asset').evaluate((node: HTMLTextAreaElement) => {
    node.value = 'changed while the signature promise was pending';
    node.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await page.locator('#lie-asset').evaluate((node: HTMLTextAreaElement) => {
    node.value = 'changed while the signed claim was pending';
    node.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await expect(page.locator('#act-5 [data-retired="true"]')).toContainText('changed while signing', { timeout: 10_000 });
  await expect(page.locator('#act-6 [data-retired="true"]')).toContainText('changed while signing', { timeout: 10_000 });
  await expect(page.locator('#act-5 .verdict')).toHaveCount(0);
  await expect(page.locator('#act-6 .verdict')).toHaveCount(0);
  await expect(page.locator('#sign-asset')).toBeEnabled();
  await expect(page.locator('#lie-asset')).toBeEnabled();
});
