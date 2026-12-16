// Renders reference screenshots of scenes in the desktop app, for judging look changes.
// node scripts/shoot.mjs <out-dir> [index[:lighting[:weather[:roll]]] ...]   e.g. 0 5:18.25 7:studio:rain:45
import { mkdirSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { _electron as electron } from '@playwright/test';

const [outDir = 'test-results/shots', ...specs] = process.argv.slice(2);
mkdirSync(outDir, { recursive: true });
const shots = (specs.length ? specs : ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9']).map(spec => {
  const [index, lighting = 'studio', weather = 'clear', roll = '0'] = spec.split(':');
  return { index: Number(index), lighting: lighting === 'studio' ? 'studio' : Number(lighting), weather, roll: Number(roll), spec };
});

for (const shot of shots) {
  const profile = mkdtempSync(path.join(tmpdir(), 'hawking-shot-'));
  const app = await electron.launch({ args: ['.', `--user-data-dir=${profile}`] });
  const page = await app.firstWindow();
  await page.evaluate(settings => {
    localStorage.setItem('hawking-world:settings', JSON.stringify({ version: 1, settings }));
    location.reload();
  }, { landmarkIndex: shot.index, lighting: shot.lighting, weather: shot.weather });
  await page.waitForSelector('.app-footer .status-dot.online', { timeout: 90_000 });
  if (shot.roll) await page.keyboard.press('h');
  await page.keyboard.press('c'); // photo mode hides the interface
  await page.waitForTimeout(2500);
  await page.mouse.move(5, 5);
  const name = `${String(shot.index + 1).padStart(2, '0')}-${shot.spec.replace(/[:.]/g, '_')}.png`;
  await page.locator('.photo-bar').evaluate(element => { element.style.display = 'none'; });
  await page.locator('.photo-guides').evaluate(element => { element.style.display = 'none'; }).catch(() => {});
  await page.screenshot({ path: path.join(outDir, name) });
  console.log(name);
  await app.close();
}
