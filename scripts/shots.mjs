// Screenshots of every department by day and by night, into shots/.
//
//   npm run build && npm run shots              all departments, day and night
//   npm run shots -- docks boxes                only these departments
//   SHOTS_TIME=night npm run shots -- docks     only night
//   SHOTS_LOOK=real npm run shots               the realistic day look
//   SHOTS_QUALITY=high npm run shots            at another render quality
//   SHOTS_EXTRA='&sun=9' npm run shots          more address parameters (here: the sun at 9:00)
//   SHOTS_TAG=sun9 npm run shots                added to the file names
//   SHOTS_PORT=4190 npm run shots               another port (several runs side by side)
//   SHOTS_EVAL='sortsim.scene.bakeLightNow()'   run this in the page after the wait, then wait
//                                               SHOTS_WAIT2 ms (default 1500) more
//
// Serves dist/ with `vite preview`, renders with headless Chromium (software
// GL works, just slowly) and waits a few seconds per shot so the hall fills.
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright';

const PORT = Number(process.env.SHOTS_PORT ?? 4179);
const WAIT_MS = Number(process.env.SHOTS_WAIT ?? 7000);
const only = process.argv.slice(2);
const times = process.env.SHOTS_TIME ? [process.env.SHOTS_TIME] : ['day', 'night'];
const look = process.env.SHOTS_LOOK ? `&look=${process.env.SHOTS_LOOK}` : '';
const quality = process.env.SHOTS_QUALITY ? `&quality=${process.env.SHOTS_QUALITY}` : '';
const extra = process.env.SHOTS_EXTRA ?? '';
const tag = process.env.SHOTS_TAG ? `-${process.env.SHOTS_TAG}` : '';

mkdirSync('shots', { recursive: true });
// (In a process group of its own: killing npx alone leaves vite serving the port, and the next
// run would quietly take its pictures from that old server.)
const server = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort'], { stdio: 'ignore', detached: true });
await new Promise((r) => setTimeout(r, 2500));

const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  page.on('pageerror', (e) => console.error('page error:', e.message, e.stack?.split('\n')[1] ?? ''));
  page.on('console', (m) => { if (m.type() === 'error' || m.text().startsWith('light probes')) console.error(m.text().slice(0, 400)); });
  const base = `http://localhost:${PORT}/`;
  await page.goto(`${base}?ui=0`);
  await page.waitForFunction(() => 'sortsim' in window);
  const depts = await page.evaluate(() => window.sortsim.scene.departments());
  for (const d of depts) {
    if (only.length && !only.includes(d.id)) continue;
    for (const time of times) {
      await page.goto(`${base}?ui=0&dynres=0&time=${time}${look}${quality}${extra}&dept=${encodeURIComponent(d.id)}`);
      // (The loading screen stays up until the hall has been drawn once.)
      await page.waitForFunction(() => !document.getElementById('loading'), null, { timeout: 180000 });
      await page.waitForTimeout(WAIT_MS);
      if (process.env.SHOTS_EVAL) {
        const r = await page.evaluate(process.env.SHOTS_EVAL);
        if (r !== undefined) console.log(JSON.stringify(r));
        await page.waitForTimeout(Number(process.env.SHOTS_WAIT2 ?? 1500));
      }
      const file = `shots/${d.id.replace(/\W+/g, '-')}-${time}${look ? '-' + process.env.SHOTS_LOOK : ''}${tag}.png`;
      await page.screenshot({ path: file });
      console.log(file);
    }
  }
} finally {
  await browser.close();
  process.kill(-server.pid);
}
