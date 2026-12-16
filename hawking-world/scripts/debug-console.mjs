// Launches the desktop app and prints the renderer console, for diagnosing startup problems.
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { _electron as electron } from '@playwright/test';

const app = await electron.launch({ args: ['.', `--user-data-dir=${mkdtempSync(path.join(tmpdir(), 'hawking-debug-'))}`] });
const page = await app.firstWindow();
page.on('console', message => console.log(`[${message.type()}] ${message.text()}`));
page.on('pageerror', error => console.log(`[pageerror] ${error.stack ?? error.message}`));
await page.waitForTimeout(8000);
console.log('root children:', await page.evaluate(() => document.getElementById('root')?.childElementCount));
await app.close().catch(() => {});
