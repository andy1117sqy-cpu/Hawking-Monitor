import { mkdtempSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { _electron as electron, expect, test, type Page } from '@playwright/test';

// Set HAWKING_EXE to test a packaged build; otherwise the unpacked app runs from dist/.
const packaged = process.env.HAWKING_EXE;
const shots = path.resolve('test-results', 'screens');

async function waitForScene(page: Page, timeout = 90_000) {
  await expect(page.locator('.app-footer .status-dot.online')).toBeVisible({ timeout });
  await expect(page.locator('.loading-overlay')).toHaveCount(0);
}

test('HawkingWorld end to end', async () => {
  const profile = mkdtempSync(path.join(tmpdir(), 'hawking-e2e-'));
  const app = await electron.launch(packaged
    ? { executablePath: packaged, args: [`--user-data-dir=${profile}`] }
    : { args: ['.', `--user-data-dir=${profile}`] });
  const page = await app.firstWindow();
  await page.setViewportSize({ width: 1440, height: 900 }).catch(() => {});

  // Every bundled landmark loads to a rendered, ready state.
  await waitForScene(page);
  const names: string[] = [];
  for (let i = 0; i < 10; i++) {
    names.push(await page.locator('.landmark-card h2').innerText());
    await page.screenshot({ path: path.join(shots, `scene-${String(i + 1).padStart(2, '0')}.png`) });
    if (i < 9) {
      await page.keyboard.press('ArrowRight');
      await waitForScene(page);
    }
  }
  expect(new Set(names).size).toBe(10);
  await page.keyboard.press('ArrowRight');
  await waitForScene(page);
  await expect(page.locator('.landmark-card h2')).toHaveText('Leaning Tower of Pisa');

  // Hawking and normal views.
  await page.keyboard.press('h');
  await expect(page.getByTestId('roll-value')).toHaveText('+45.0°');
  await page.keyboard.press('n');
  await expect(page.getByTestId('roll-value')).toHaveText('0.0°');

  // Pisa straightening reports a verified alignment.
  await page.keyboard.press('p');
  await expect(page.locator('.alignment-note')).toHaveAttribute('data-verified', 'true', { timeout: 20_000 });
  await page.screenshot({ path: path.join(shots, 'pisa-straight.png') });
  await page.keyboard.press('r');

  // Walk mode: enter, walk forward, and leave.
  await page.waitForTimeout(1000);
  await page.keyboard.press('g');
  await expect(page.getByTestId('walk-route')).not.toHaveText('Finding the path…', { timeout: 20_000 });
  const marker = page.locator('.walk-map g');
  const before = await marker.getAttribute('transform');
  await page.keyboard.down('w');
  await page.waitForTimeout(2500);
  await page.keyboard.up('w');
  await page.waitForTimeout(400);
  expect(await marker.getAttribute('transform')).not.toBe(before);
  await page.keyboard.press('h');
  await page.waitForTimeout(800);
  await page.screenshot({ path: path.join(shots, 'walk-hawking.png') });
  await page.keyboard.press('n');
  await page.keyboard.press('g');
  await expect(page.locator('.walk-hud')).toHaveCount(0);

  // Weather cycles through every preset and back to clear.
  const chip = page.locator('.atmosphere-chip');
  const seen: string[] = [];
  for (let i = 0; i < 6; i++) {
    await page.keyboard.press('e');
    await page.waitForTimeout(700);
    seen.push(await chip.innerText());
    await page.screenshot({ path: path.join(shots, `weather-${i + 1}.png`) });
  }
  expect(seen.map(label => label.split('·')[1].trim())).toEqual(['OVERCAST', 'FOG', 'RAIN', 'SNOW', 'STORM', 'CLEAR']);

  // Photo mode saves real PNGs, single and side by side, through the main-process save dialog.
  const single = path.join(profile, 'single.png'), split = path.join(profile, 'split.png');
  const stubSave = (file: string) => app.evaluate(({ dialog }, target) => {
    dialog.showSaveDialog = (async () => ({ canceled: false, filePath: target })) as typeof dialog.showSaveDialog;
  }, file);
  await stubSave(single);
  await page.keyboard.press('c');
  await expect(page.locator('.photo-bar')).toBeVisible();
  await expect(page.locator('.topbar')).toBeHidden();
  await page.keyboard.press('Enter');
  await expect(page.locator('.toast')).toContainText('single.png', { timeout: 20_000 });
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Toggle split-screen comparison' }).click();
  await page.keyboard.press('h');
  await expect(page.getByTestId('companion-viewer')).toBeVisible();
  await expect(page.locator('.comparison-status')).toHaveCount(0, { timeout: 60_000 });
  await page.waitForTimeout(1000);
  await stubSave(split);
  await page.keyboard.press('c');
  await page.keyboard.press('Enter');
  await expect(page.locator('.toast')).toContainText('split.png', { timeout: 20_000 });
  await expect(page.locator('.toast')).not.toContainText('only your perspective');
  await page.screenshot({ path: path.join(shots, 'comparison.png') });
  for (const file of [single, split]) {
    expect(existsSync(file), file).toBe(true);
    expect(readFileSync(file).subarray(1, 4).toString()).toBe('PNG');
  }
  const width = (file: string) => readFileSync(file).readUInt32BE(16);
  expect(width(split)).toBeGreaterThan(width(single) * 0.9);

  await app.close();
  const log = readFileSync(path.join(profile, 'logs', 'startup.log'), 'utf8');
  expect(log).toContain('"event":"ready"');
  expect(log).toContain('"scenes":10');
  expect(log).toContain('"event":"photo-saved"');
  expect(log).not.toContain('renderer-error');
});
