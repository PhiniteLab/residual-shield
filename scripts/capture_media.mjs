// Capture the pictures of the README from the browser demo and from the live views.
//
//   node scripts/capture_media.mjs [--only hero,demo,cinematic] [--window] [--backend ws://127.0.0.1:8000/ws/uav-digital-twin]
//
// Run `npm ci` in the app folder (`web/`) first; the pictures go to `assets/` beside `scripts/`. The demo pictures
// need no simulator: the script steps the page's clock itself, so that a slow machine only takes longer. The pictures of
// the live views, `cinematic` and `operator`, need a running simulator server and a graphics chip. `--window` opens a
// real browser window, which gives access to that chip where a headless browser draws in software. The animation also
// needs ffmpeg with libwebp.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const appFolder = path.join(repositoryRoot, 'web');
const { values: options } = parseArgs({
  options: {
    web: { type: 'string', default: existsSync(appFolder) ? appFolder : repositoryRoot },
    out: { type: 'string', default: path.join(repositoryRoot, 'assets') },
    only: { type: 'string' },
    port: { type: 'string', default: '3118' },
    window: { type: 'boolean', default: false },
    backend: { type: 'string', default: 'ws://127.0.0.1:8000/ws/uav-digital-twin' },
  },
});
const webRoot = path.resolve(options.web);
const outDir = path.resolve(options.out);
const webRequire = createRequire(path.join(webRoot, 'package.json'));
const { chromium } = webRequire('@playwright/test');

const HIDE_CONTROLS = '[data-capture="controls"], nav { display: none !important }';

/** Pictures of the demo: viewport, pixel density, moment of the flight, and styles for this picture only. */
const STILLS = {
  'hero.jpg': { width: 1280, height: 560, scale: 2, time: 58, css: HIDE_CONTROLS },
  'social-preview.jpg': {
    width: 1280, height: 640, scale: 1, time: 58,
    css: `${HIDE_CONTROLS} [aria-label="Map"] { display: none } h1 { font-size: 76px !important; margin: 20px 0 0 24px }
      h1 + p { display: none }
      .sky-shade { background: radial-gradient(64rem 24rem at 0 0, rgb(10 24 58 / 0.85), rgb(10 24 58 / 0.55) 45%, transparent) }
      h1::after { content: 'Small UAV, three controllers, one route'; display: block; margin-top: 16px; font-size: 29px; font-weight: 400 }`,
  },
};

/** Pictures of the live views: they fly the figure eight in the crosswind, as a user would, up to this moment. */
const LIVE_STILLS = {
  'cinematic.jpg': { width: 1600, height: 1000, scale: 1.25, view: 'Cinematic', time: 60 },
  'operator.jpg': { width: 1600, height: 1000, scale: 1.25, view: 'Operator', time: 60 },
};

/** The animation starts with the take-off, then jumps to the lake and along the route. */
const ANIMATION = {
  file: 'demo.webp', width: 1280, height: 720, outputWidth: 960, framesPerSecond: 20, largestBytes: 8e6,
  shots: [
    { seconds: 4.5 },
    { seconds: 3.5, seek: 55 },
    { seconds: 2.5, seek: 79 },
  ],
};

/** Give the page a clock that only moves through `step`; every step renders one animation frame. */
function controlClock() {
  let now = 0;
  let nextId = 1;
  let waiting = new Map();
  performance.now = () => now;
  window.requestAnimationFrame = (callback) => { waiting.set(nextId, callback); return nextId++; };
  window.cancelAnimationFrame = id => waiting.delete(id);
  window.step = (milliseconds) => {
    now += milliseconds;
    const due = waiting;
    waiting = new Map();
    due.forEach(callback => callback(now));
  };
}

async function openDemo(browser, url, { width, height, scale = 1 }) {
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: scale });
  page.on('pageerror', (error) => { throw error; });
  await page.addInitScript(controlClock);
  await page.goto(url);
  const step = async (count, milliseconds) => {
    for (let index = 0; index < count; index += 1) {
      await page.evaluate(duration => window.step(duration), milliseconds);
      // Let React and the network have their turn between two frames.
      await page.waitForTimeout(5);
    }
  };
  // The flight waits for the scenery, and the scenery for animation frames.
  const loading = page.getByRole('status', { name: 'Loading the scenery' });
  do {
    await step(1, 20);
    await page.waitForTimeout(50);
  } while (await loading.count() > 0);
  // The remaining tiles follow during the flight.
  for (let index = 0; index < 60; index += 1) {
    await step(1, 20);
    await page.waitForTimeout(300);
  }
  await page.evaluate(() => document.fonts.ready);
  return {
    page,
    step,
    press: name => page.getByRole('button', { name, exact: true }).dispatchEvent('click'),
    seek: async (time) => {
      const slider = page.getByLabel('Time in the flight');
      await slider.fill(String(time));
      // No focus ring in the picture.
      await slider.blur();
    },
  };
}

async function captureStill(browser, url, name, still) {
  const demo = await openDemo(browser, url, still);
  await demo.press('Pause');
  await demo.seek(still.time);
  if (still.css) await demo.page.addStyleTag({ content: still.css });
  // Time for the camera to settle, and for the charts to load.
  await demo.step(30, 100);
  await demo.page.waitForTimeout(1500);
  await demo.step(3, 400);
  await demo.page.screenshot({ path: path.join(outDir, name), type: 'jpeg', quality: 88 });
  await demo.page.close();
}

async function captureAnimation(browser, url) {
  const { width, height, outputWidth, framesPerSecond, largestBytes, shots, file } = ANIMATION;
  const frames = mkdtempSync(path.join(tmpdir(), 'residual-shield-frames-'));
  try {
    const demo = await openDemo(browser, url, { width, height });
    await demo.press('Restart from take-off');
    let frame = 0;
    for (const shot of shots) {
      if (shot.seek) {
        await demo.seek(shot.seek);
        // The camera swings to its new place before the picture goes on.
        await demo.press('Pause');
        await demo.step(20, 100);
        await demo.press('Play');
      }
      for (let index = 0; index < shot.seconds * framesPerSecond; index += 1) {
        await demo.step(1, 1000 / framesPerSecond);
        await demo.page.screenshot({ path: path.join(frames, `${String(frame).padStart(4, '0')}.png`) });
        frame += 1;
      }
    }
    const output = path.join(outDir, file);
    // `libwebp` stores whole frames; `libwebp_anim` keeps old blocks where little changes, which shows in the sky.
    for (const quality of [64, 58, 53, 49, 45, 40]) {
      execFileSync('ffmpeg', [
        '-y', '-loglevel', 'error', '-framerate', String(framesPerSecond), '-i', path.join(frames, '%04d.png'),
        '-vf', `scale=${outputWidth}:-1:flags=lanczos`, '-c:v', 'libwebp', '-preset', 'photo', '-quality', String(quality), '-compression_level', '6', '-loop', '0', '-map_metadata', '-1', output,
      ]);
      if (statSync(output).size < largestBytes) break;
    }
  } finally {
    rmSync(frames, { recursive: true, force: true });
  }
}

/** Fly the live view in real time up to the moment of the picture. */
async function captureLive(browser, url, name, { width, height, scale, view, time }) {
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: scale });
  page.on('pageerror', (error) => { throw error; });
  await page.goto(url);
  await page.getByRole('button', { name: view, exact: true }).click();
  // The page joins a running simulator by itself. The wind first: a new route restarts the flight on the runway.
  if (view === 'Cinematic') await page.getByRole('button', { name: /^Wind: / }).click();
  await page.getByRole('button', { name: /^Crosswind/ }).click();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: /^Route: / }).click();
  await page.getByRole('dialog').getByRole('button', { name: /^Figure eight/ }).click();
  const readTime = async () => Number.parseFloat(await page.getByTitle('Flight time').innerText());
  // The clock of the new flight, not that of the one before.
  while (!(await readTime() < 10)) await page.waitForTimeout(200);
  await page.getByRole('status', { name: 'Loading the scenery' }).waitFor({ state: 'hidden', timeout: 60_000 });
  while (await readTime() < time) await page.waitForTimeout(100);
  await page.screenshot({ path: path.join(outDir, name), type: 'jpeg', quality: 88 });
  await page.close();
}

/** Start the app with Vite, as the demo or as the live app, and hand its address to `work`. */
async function withApp(demo, work) {
  process.env.VITE_DEMO = String(demo);
  const server = await createServer({ root: webRoot, server: { port: Number(options.port), strictPort: true, host: '127.0.0.1', open: false } });
  await server.listen();
  try {
    await work(`${server.resolvedUrls.local[0]}?quality=high`);
  } finally {
    await server.close();
  }
}

const wanted = options.only?.split(',');
const select = pictures => Object.entries(pictures).filter(([name]) => !wanted || wanted.some(part => name.startsWith(part)));
const [stills, animations, liveStills] = [STILLS, { [ANIMATION.file]: ANIMATION }, LIVE_STILLS].map(select);

process.env.DISABLE_HMR = 'true';
process.env.VITE_BACKEND_WS_URL = options.backend;
// The Vite configuration reads paths relative to the app folder.
process.chdir(webRoot);
const { createServer } = await import(pathToFileURL(webRequire.resolve('vite')).href);
mkdirSync(outDir, { recursive: true });
const browser = await chromium.launch(options.window ? { headless: false, args: ['--ignore-gpu-blocklist', '--use-angle=gl'] } : {});
try {
  if (stills.length + animations.length > 0) {
    await withApp(true, async (url) => {
      for (const [name, still] of stills) {
        await captureStill(browser, url, name, still);
        console.log(`wrote ${name}`);
      }
      for (const [name] of animations) {
        await captureAnimation(browser, url);
        console.log(`wrote ${name}`);
      }
    });
  }
  if (liveStills.length > 0) {
    await withApp(false, async (url) => {
      for (const [name, still] of liveStills) {
        await captureLive(browser, url, name, still);
        console.log(`wrote ${name}`);
      }
    });
  }
} finally {
  await browser.close();
}
process.exit(0);
