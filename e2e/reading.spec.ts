import { expect, test } from '@playwright/test';

const expected = [
  ['doi:10.1038/s41586-024-08025-4', 'https://doi.org/10.1038/s41586-024-08025-4'],
  ['doi:10.48550/arXiv.2603.03410', 'https://doi.org/10.48550/arXiv.2603.03410'],
  ['Official source (no DOI)', 'https://eprint.iacr.org/2023/763'],
  ['doi:10.48550/arXiv.2306.04634', 'https://doi.org/10.48550/arXiv.2306.04634'],
  ['doi:10.1109/trustcom66490.2025.00109', 'https://doi.org/10.1109/trustcom66490.2025.00109'],
  ['doi:10.48550/arXiv.2402.19361', 'https://doi.org/10.48550/arXiv.2402.19361'],
  ['Official source (no DOI)', 'https://eprint.iacr.org/2026/804'],
  ['doi:10.6028/NIST.FIPS.186-5', 'https://doi.org/10.6028/NIST.FIPS.186-5'],
  ['doi:10.62056/ahmpdkp10', 'https://doi.org/10.62056/ahmpdkp10'],
  ['doi:10.17487/RFC8032', 'https://doi.org/10.17487/RFC8032'],
] as const;

for (const mode of ['demo', 'lab'] as const) {
  test(`Further reading is visible on initial ${mode} load outside main in pinned order`, async ({ page }) => {
    await page.goto(`./?mode=${mode}`);
    const section = page.locator('#further-reading');
    await expect(section).toBeVisible();
    await expect(section.getByRole('heading', { name: 'Further reading' })).toBeVisible();
    await expect(page.locator('main #further-reading')).toHaveCount(0);
    await expect(section.locator('ul > li')).toHaveCount(expected.length);
    const links = section.locator('a');
    await expect(links).toHaveCount(expected.length);
    for (let index = 0; index < expected.length; index += 1) {
      await expect(links.nth(index)).toHaveText(expected[index]![0]);
      await expect(links.nth(index)).toHaveAttribute('href', expected[index]![1]);
    }
  });
}
