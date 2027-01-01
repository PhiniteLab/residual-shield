import { expect, type Page, test } from '@playwright/test';

// The operator view on a stub of the simulator: the page's commands are recorded and the frames are made here.

type Command = { command: string; controller: string; profile: string; effects: Record<string, number>; waypoints?: number[][] };
type Process = { state: string; message?: string; pid?: number | null };

const frame = (time: number, { controller = 'fixed_matlab_autopilot', profile = 'runway_takeoff_accel_200', distance = 0 } = {}) => JSON.stringify({
  type: 'simulation_frame',
  schema_version: 1,
  timestamp: time,
  profile,
  uav_state: { position: [25 * time, distance, 196], attitude: [12, 3, 40], airspeed: 24, mach: 0.07, flight_mode: 'altitude_hold' },
  aero_state: { angle_of_attack_deg: 2, load_factor_nz: 1.1 },
  control_state: { throttle: 0.3, aileron_deflection: { left: 2, right: -2 } },
  reference_state: {
    autopilot: controller, target_altitude: 200, altitude_error: 4, target_airspeed: 25, airspeed_error: 1, target_roll_deg: 14, target_pitch_deg: 2,
    target_heading_deg: 45, reference_position_n: 25 * time, reference_position_e: 0, horizontal_reference_error: distance,
  },
});

/** A square of 400 m whose west side lies on the runway line. */
const ROUTE = [[0, 0, 150], [400, 0, 150], [400, 400, 150], [0, 400, 150]];

/** The page connects once the scenery is there, which takes long without a graphics card. */
const isLive = (page: Page) => expect(page.getByRole('status', { name: 'Simulator: Live' })).toBeVisible({ timeout: 40_000 });

/** Open the page on the stub. Each new flight begins with `seconds` of telemetry at 10 Hz; `distance` is that from the route. */
async function open(page: Page, { seconds = 20, process = { state: 'running' } as Process, connect = true, distance = (_controller: string): number => 2 } = {}) {
  const sent: Command[] = [];
  const requests: string[] = [];
  let connections = 0;
  await page.route('**/api/backend/*', async (route) => {
    const request = new URL(route.request().url()).pathname.split('/').pop() ?? '';
    requests.push(request);
    // Slow enough for a second press to come before the answer.
    if (request === 'stop') await new Promise(resolve => setTimeout(resolve, 1500));
    return process.state === 'absent' ? route.fulfill({ status: 404 }) : route.fulfill({ json: process });
  });
  await page.routeWebSocket(/\/ws\/uav-digital-twin$/, (socket) => {
    if (!connect) {
      void socket.close();
      return;
    }
    connections += 1;
    socket.onMessage((data) => {
      const message = JSON.parse(String(data)) as Command;
      sent.push(message);
      if (message.command === 'configure') return;
      if (message.profile.startsWith('route_')) socket.send(JSON.stringify({ type: 'route', schema_version: 1, profile: message.profile, closed: true, points: message.waypoints ?? ROUTE }));
      for (let step = 1; step <= seconds * 10; step += 1) socket.send(frame(step / 10, { controller: message.controller, profile: message.profile, distance: distance(message.controller) }));
    });
  });
  await page.addInitScript(() => {
    // Software rendering of the 3D view would starve the page that is tested here.
    const nextFrame = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = callback => window.setTimeout(() => nextFrame(callback), 250);
    window.cancelAnimationFrame = handle => window.clearTimeout(handle);
    // A notice is gone after some seconds, which may be before a loaded machine looks for it.
    const seen: string[] = [];
    Object.assign(window, { seenNotices: seen });
    new MutationObserver(() => {
      const text = document.querySelector('.notice')?.textContent;
      if (text && seen.at(-1) !== text) seen.push(text);
    }).observe(document, { childList: true, subtree: true, characterData: true });
  });
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await expect(page.getByText('UAV flight console')).toBeAttached();
  if (connect) await isLive(page);
  return { sent, requests, connections: () => connections };
}

const operatorView = (page: Page) => page.getByRole('button', { name: 'Operator' }).click();
/** The notice that was shown last. */
const lastNotice = (page: Page) => expect.poll(() => page.evaluate(() => (window as unknown as { seenNotices: string[] }).seenNotices.at(-1)));
const pressed = (page: Page, name: string | RegExp) => expect(page.getByRole('button', { name })).toHaveAttribute('aria-pressed', 'true');

/** Elements whose own text is wider than their box. */
const clippedTexts = (page: Page) => page.evaluate(() => [...document.querySelectorAll<HTMLElement>('body *')]
  .filter(element => !element.closest('svg, dialog:not([open]), .sr-only') && element.clientWidth > 0)
  .filter(element => [...element.childNodes].some(node => node.nodeType === Node.TEXT_NODE && node.textContent?.trim()))
  .filter(element => element.scrollWidth > element.clientWidth + 1 && getComputedStyle(element).display !== 'inline')
  .map(element => `${element.textContent?.slice(0, 50)} (${element.scrollWidth} > ${element.clientWidth})`));

test.describe('operator view', () => {
  test.beforeEach(() => { test.slow(); });

  test('is one of two views, chosen by name or with V', async ({ page }) => {
    await open(page);
    const charts = page.getByRole('region', { name: 'Charts' });
    await pressed(page, 'Cinematic');
    await expect(charts).toHaveCount(0);
    await page.evaluate(() => document.querySelector('canvas')?.setAttribute('data-same', 'yes'));

    await operatorView(page);
    await pressed(page, 'Operator');
    await expect(charts).toBeVisible();
    await expect(page.getByRole('img', { name: /^Primary flight display: Airspeed 24/ })).toBeVisible();
    // A second click on the same side changes nothing, and the 3D view is not built anew.
    await operatorView(page);
    await expect(charts).toBeVisible();
    await expect(page.locator('canvas[data-same]')).toHaveCount(1);

    await page.keyboard.press('v');
    await pressed(page, 'Cinematic');
    await expect(charts).toHaveCount(0);
  });

  test('sends every choice to the simulator and confirms it in words', async ({ page }) => {
    const { sent } = await open(page);
    await operatorView(page);
    const choices: [RegExp, Partial<Command>, string | RegExp][] = [
      [/^Headwind/, { command: 'configure', effects: { steady_wind_n: -4 } as never }, 'Headwind: 4 m/s from N'],
      [/^Tailwind/, { command: 'configure', effects: { steady_wind_n: 2 } as never }, 'Tailwind: 2 m/s from S'],
      [/^Crosswind/, { command: 'configure', effects: { steady_wind_e: 4 } as never }, 'Crosswind: 4 m/s from W'],
      [/^Turbulence/, { command: 'configure', effects: { turbulence_std: 0.22 } as never }, 'Turbulence: random gusts'],
      [/^Gust/, { command: 'configure', effects: { gust_body_w: -0.2 } as never }, 'Gust: 0.2 m/s upward'],
      [/^Calm/, { command: 'configure', effects: { steady_wind_n: 0, steady_wind_e: 0, turbulence_std: 0 } as never }, 'Calm: no wind'],
      [/^Q-learning/, { command: 'configure', controller: 'online_q_learning' }, /^Q-learning takes over at 20 s/],
      [/^SHARQ-HJB/, { command: 'configure', controller: 'sharq_hjb' }, /^SHARQ-HJB takes over at 20 s/],
      [/^Fixed autopilot/, { command: 'configure', controller: 'fixed_matlab_autopilot' }, /^Fixed autopilot takes over at 20 s/],
    ];
    for (const [name, command, notice] of choices) {
      const before = sent.length;
      await page.getByRole('button', { name }).click();
      await lastNotice(page).toMatch(notice);
      await pressed(page, name);
      await expect.poll(() => sent.length).toBeGreaterThan(before);
      expect(sent[before]).toMatchObject(command);
    }
  });

  test('offers every route with a picture, and shows the one that is flown', async ({ page }) => {
    const { sent } = await open(page);
    await operatorView(page);
    const gallery = page.getByRole('dialog', { name: 'Choose a route' });
    const map = page.getByRole('region', { name: 'Map' }).locator('polyline').first();
    for (const [name, profile] of [
      ['Circle', 'route_circle'], ['Figure eight', 'route_figure_eight'], ['Racetrack', 'route_racetrack'], ['Square', 'route_square'], ['Survey lines', 'route_survey'],
      ['Spiral', 'route_spiral'], ['Fight mode', 'fight_mode'], ['Classic circle', 'runway_takeoff_accel_200'],
    ]) {
      const before = sent.length;
      await page.getByRole('button', { name: /^Route:/ }).click();
      await expect(gallery.getByRole('button', { name: new RegExp(`^${name}`) }).locator('svg path').first()).toBeVisible();
      await gallery.getByRole('button', { name: new RegExp(`^${name}`) }).click();
      await expect(gallery).toBeHidden();
      await lastNotice(page).toBe(`${name}: new flight from the runway`);
      await expect(page.getByRole('button', { name: `Route: ${name}. Change` })).toBeVisible();
      await expect.poll(() => sent.length).toBe(before + 1);
      expect(sent[before]).toMatchObject({ command: 'reset', profile });
      expect(sent[before].waypoints).toBeUndefined();
      // North is up, and the closed route ends where it begins.
      if (profile.startsWith('route_')) await expect(map).toHaveAttribute('points', '0.0,0.0 0.0,-400.0 400.0,-400.0 400.0,0.0 0.0,0.0');
      else await expect(map).not.toHaveAttribute('points', '0.0,0.0 0.0,-400.0 400.0,-400.0 400.0,0.0 0.0,0.0');
    }
  });

  test('flies a drawn route, and keeps the drawing', async ({ page }) => {
    const { sent } = await open(page);
    await operatorView(page);
    await page.getByRole('button', { name: /^Route:/ }).click();
    await page.getByRole('button', { name: /^Draw your own/ }).click();
    const map = page.locator('.route-map');
    const box = (await map.boundingBox())!;
    // Metres to pixels: the map spans 4000 m from west to east and 4500 m from south to north.
    const pixel = (north: number, east: number) => ({ x: box.x + (east + 2000) / 4000 * box.width, y: box.y + (4000 - north) / 4500 * box.height });
    const near = (place: number[] | undefined, north: number, east: number) => {
      expect(Math.abs((place?.[0] ?? NaN) - north)).toBeLessThanOrEqual(12);
      expect(Math.abs((place?.[1] ?? NaN) - east)).toBeLessThanOrEqual(12);
    };
    const fly = page.getByRole('button', { name: 'Fly it' });
    await expect(fly).toBeDisabled();
    for (const [north, east] of [[1000, 0], [2000, 0], [2000, 1000]]) {
      const { x, y } = pixel(north, east);
      await page.mouse.click(x, y);
    }
    const dots = page.locator('.route-point');
    await expect(dots).toHaveCount(3);
    // Drag the third point; then put a fourth on the line between the first two.
    const [from, to, between] = [pixel(2000, 1000), pixel(1500, 1200), pixel(1500, 0)];
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(to.x, to.y, { steps: 4 });
    await page.mouse.up();
    await page.mouse.click(between.x, between.y);
    await expect(dots).toHaveCount(4);
    // A point can be added and removed without the mouse, and moved with the arrow keys.
    await page.getByRole('button', { name: 'Add point' }).click();
    await dots.nth(4).focus();
    await page.keyboard.press('Delete');
    await dots.nth(0).focus();
    await page.keyboard.press('ArrowRight');
    await page.getByLabel('Height').fill('150');

    const before = sent.length;
    await fly.click();
    await lastNotice(page).toBe('Your own route: new flight from the runway');
    await expect.poll(() => sent.length).toBe(before + 1);
    expect(sent[before]).toMatchObject({ command: 'reset', profile: 'route_custom' });
    const { waypoints } = sent[before];
    expect(waypoints).toHaveLength(4);
    for (const [index, [north, east]] of [[1000, 50], [1500, 0], [2000, 0], [1500, 1200]].entries()) near(waypoints?.[index], north, east);
    expect(waypoints?.map(point => point[2])).toEqual([150, 150, 150, 150]);

    // The drawing is there after a reload, and a changed one flies again although the profile stays the same.
    await page.reload({ waitUntil: 'domcontentloaded' });
    await isLive(page);
    await operatorView(page);
    for (let flight = 0; flight < 2; flight += 1) {
      const count = sent.length;
      await page.getByRole('button', { name: /^Route:/ }).click();
      await page.getByRole('button', { name: /^Draw your own/ }).click();
      await expect(dots).toHaveCount(4 + flight);
      await page.getByRole('button', { name: 'Add point' }).click();
      await fly.click();
      await expect.poll(() => sent.slice(count).filter(message => message.command === 'reset').at(-1)?.waypoints?.length).toBe(5 + flight);
    }

    // Clearing and the upper limit.
    await page.getByRole('button', { name: /^Route:/ }).click();
    await page.getByRole('button', { name: /^Draw your own/ }).click();
    await page.getByRole('button', { name: 'Clear the map' }).click();
    await expect(dots).toHaveCount(0);
    await expect(fly).toBeDisabled();
    for (let index = 0; index < 24; index += 1) await page.getByRole('button', { name: 'Add point' }).click();
    await expect(page.getByText(/^24 points are the most/)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Add point' })).toBeDisabled();
  });

  test('changes route, controller and wind from the cinematic view', async ({ page }) => {
    const { sent } = await open(page);
    await page.getByRole('button', { name: 'Controller: Fixed autopilot' }).click();
    await page.getByRole('button', { name: /^Q-learning/ }).click();
    await expect.poll(() => sent.at(-1)).toMatchObject({ controller: 'online_q_learning' });
    await page.keyboard.press('Escape');
    await expect(page.locator('.chooser-panel')).toHaveCount(0);
    await page.getByRole('button', { name: 'Wind: Calm' }).click();
    await page.getByRole('button', { name: /^Crosswind/ }).click();
    await expect.poll(() => sent.at(-1)).toMatchObject({ controller: 'online_q_learning', effects: { steady_wind_e: 4 } });
    await page.getByRole('button', { name: 'Route: Classic circle' }).click();
    await page.getByRole('button', { name: /^Square/ }).click();
    await expect.poll(() => sent.at(-1)).toMatchObject({ command: 'reset', profile: 'route_square', controller: 'online_q_learning', effects: { steady_wind_e: 4 } });
    await expect(page.getByRole('button', { name: 'Route: Square' })).toBeVisible();
  });

  test('puts the controllers side by side at the same flight time', async ({ page }) => {
    await open(page, { distance: controller => (controller === 'online_q_learning' ? 7 : 3) });
    await operatorView(page);
    await expect(page.getByRole('button', { name: /^Fixed autopilot/ })).toContainText('3.0 m');
    await expect(page.getByRole('button', { name: /^Q-learning/ })).toContainText('not flown');
    await page.keyboard.press('2');
    await page.keyboard.press('r');
    await expect(page.getByRole('button', { name: /^Q-learning/ })).toContainText('7.0 m');
    await expect(page.getByRole('button', { name: /^Fixed autopilot/ })).toContainText('3.0 m');
    // The list tells how long an earlier flight lasted once the current one is longer.
    await page.evaluate(async () => {
      const { useSimulationStore } = await import(/* @vite-ignore */ new URL('/src/state/simulationStore.ts', window.location.origin).toString());
      const store = useSimulationStore.getState();
      store.setTime(25);
      store.addTelemetry({ ...store.latestTelemetry });
    });
    await expect(page.getByRole('button', { name: /^Fixed autopilot/ })).toContainText('flew 20 s');
    // Another wind makes the earlier flights incomparable.
    await page.getByRole('button', { name: /^Crosswind/ }).click();
    await expect(page.getByRole('button', { name: /^Fixed autopilot/ })).toContainText('not flown');
  });

  test('obeys the keys, but not while the user types', async ({ page }) => {
    const { sent, requests, connections } = await open(page);
    await operatorView(page);
    for (const [key, name] of [['2', /^Q-learning/], ['3', /^SHARQ-HJB/], ['1', /^Fixed autopilot/]] as const) {
      await page.keyboard.press(key);
      await pressed(page, name);
    }
    const before = sent.length;
    await page.keyboard.press('r');
    await expect.poll(() => sent[before]?.command).toBe('reset');
    await expect(page.getByText('20.00 s')).toBeVisible();

    // The button that was clicked last does not catch the space bar.
    await page.keyboard.press('Space');
    await expect(page.getByText('Stopped at 20.0 s')).toBeVisible();
    await expect(page.getByRole('status', { name: 'Simulator: Stopped' })).toBeVisible();
    const connected = connections();
    await page.keyboard.press('Space');
    await expect(page.getByRole('status', { name: 'Simulator: Live' })).toBeVisible();
    expect(connections()).toBeGreaterThan(connected);
    await expect.poll(() => requests.filter(request => request !== 'status')).toEqual(['stop', 'start']);

    // A button reached with the keyboard keeps the space bar for itself.
    await page.getByRole('button', { name: /^Headwind/ }).focus();
    await page.keyboard.press('Space');
    await pressed(page, /^Headwind/);
    await expect(page.getByRole('status', { name: 'Simulator: Stopped' })).toHaveCount(0);

    await page.evaluate(() => document.body.append(Object.assign(document.createElement('input'), { id: 'typing' })));
    await page.locator('#typing').focus();
    await page.keyboard.type('3v r');
    await expect(page.locator('#typing')).toHaveValue('3v r');
    await pressed(page, /^Fixed autopilot/);
    await pressed(page, 'Operator');
    await page.evaluate(() => document.querySelector('#typing')?.remove());

    await page.keyboard.press('?');
    const help = page.getByRole('dialog', { name: 'Keyboard' });
    await expect(help).toContainText('Start or stop');
    await page.keyboard.press('2');
    await page.keyboard.press('Escape');
    await expect(help).toBeHidden();
    await pressed(page, /^Fixed autopilot/);
  });

  for (const [name, process, title, label] of [
    ['is not running', { state: 'stopped' }, 'The simulator is not running', 'Not running'],
    ['failed', { state: 'error', message: 'Backend exited (1)' }, 'The simulator ended with an error', 'Error'],
    ['cannot be started from the page', { state: 'absent' }, 'No simulator found', 'Not found'],
    ['is starting', { state: 'starting' }, 'Connecting to the simulator', 'Connecting'],
  ] as [string, Process, string, string][]) {
    test(`says so when the simulator ${name}`, async ({ page }) => {
      const { requests } = await open(page, { process, connect: false });
      await expect(page.getByText(title)).toBeVisible({ timeout: 40_000 });
      await expect(page.getByRole('status', { name: `Simulator: ${label}` })).toBeVisible();
      await operatorView(page);
      await expect(page.getByText(title)).toBeVisible();
      await expect(page.getByText(/Awaiting backend telemetry/)).toBeVisible();
      if (label === 'Not running') {
        await page.getByRole('button', { name: 'Start the simulator' }).click();
        await expect.poll(() => requests).toContain('start');
      }
    });
  }

  for (const [width, height] of [[390, 844], [1024, 768], [1440, 810], [1920, 1080]]) {
    test(`fits ${width} x ${height} without cut text`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await open(page);
      for (const view of ['Cinematic', 'Operator']) {
        await page.getByRole('button', { name: view }).click();
        await expect(page.getByText('Straight leg', { exact: true })).toBeVisible();
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
        expect(await clippedTexts(page)).toEqual([]);
      }
      for (const group of ['Attitude, power', 'Errors, load', 'Tracking']) {
        await page.getByRole('button', { name: group }).click();
        await expect(page.getByRole('figure')).toHaveCount(4);
        expect(await clippedTexts(page)).toEqual([]);
      }
      if (width >= 1440) {
        // What matters is on one screen.
        const parts = [page.getByRole('img', { name: /^Primary flight display/ }), page.getByRole('region', { name: 'Map' }), page.getByRole('region', { name: 'Charts' }), ...await page.locator('.choice').all()];
        expect(parts).toHaveLength(13);
        for (const part of parts) await expect(part).toBeInViewport({ ratio: 0.99 });
        expect(await page.locator('main').evaluate(main => main.scrollHeight - main.clientHeight)).toBeLessThanOrEqual(0);
      }
      for (const view of ['gallery', 'editor']) {
        if (view === 'gallery') await page.getByRole('button', { name: /^Route:/ }).click();
        else await page.getByRole('button', { name: /^Draw your own/ }).click();
        const dialog = page.locator('dialog[open]');
        await expect(dialog).toBeInViewport({ ratio: 1 });
        expect(await dialog.evaluate(element => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(0);
        expect(await clippedTexts(page)).toEqual([]);
      }
      await page.keyboard.press('Escape');
      for (const tab of ['Telemetry', 'System']) {
        await page.getByRole('button', { name: tab }).click();
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
        expect(await clippedTexts(page)).toEqual([]);
      }
      await expect(page.getByText('Backend Diagnostics')).toBeVisible();
    });
  }

  test('measures the distance to the route, and marks the axes at round values', async ({ page }) => {
    await open(page);
    const result = await page.evaluate(async () => {
      const load = (path: string) => import(/* @vite-ignore */ new URL(path, window.location.origin).toString());
      const { routeMeter } = await load('/src/components/operator/controllerTraces.ts');
      const { roundTicks } = await load('/src/components/operator/signals.ts');
      const point = (flightMode: string, north: number, east: number, referenceNorth: number, referenceEast: number, error: number, trajectoryProfile = 'runway_takeoff_accel_200') => ({
        flightMode, trajectoryProfile, forwardPosition: north, eastPosition: east, referenceForwardPosition: referenceNorth, referenceEastPosition: referenceEast, horizontalReferenceError: error,
      });
      const measure = routeMeter();
      return {
        // In the climb the reference point follows the aircraft; the runway line lies at east = 0.
        climb: measure(point('climb', 700, -12, 699, -12, 1)),
        leg: [750, 800, 900].map(north => measure(point('altitude_hold', north, 4, north, 0, 4))),
        // A later climb, as on the spiral, is part of the route.
        climbAgain: measure(point('climb', 1210, -6, 910, 0, 300.06)),
        // At the end of the leg the point waits while the aircraft flies on, 300 m ahead and 5 m beside the line.
        waiting: measure(point('altitude_hold', 1200, -5, 900, 0, 300.04)),
        fight: routeMeter()(point('climb', 0, 3, 40, 30, 48.3, 'fight_mode')),
        ticks: [roundTicks(0, 200.4, 20), roundTicks(0, 92, 5), roundTicks(199.9, 200.1, 20), roundTicks(-3, 41, 20), roundTicks(0, 0, 5)],
      };
    });
    expect(result.climb).toBe(12);
    // The line of the leg is known from its second point on.
    expect(result.leg.slice(1)).toEqual([4, 4]);
    expect(result.waiting).toBeCloseTo(5, 6);
    expect(result.climbAgain).toBeCloseTo(6, 6);
    expect(result.fight).toBe(48.3);
    expect(result.ticks).toEqual([[0, 100, 200], [0, 50, 100], [190, 200, 210], [-20, 0, 20, 40], [0, 2, 4, 6]]);
  });
});
