import { expect, type Page, test, type WebSocketRoute } from '@playwright/test';

// The stream of the backend is played by a stub, so that late, missing and oddly rounded frames can be sent on purpose.

const frame = (timestamp: number) => JSON.stringify({
  type: 'simulation_frame',
  schema_version: 1,
  timestamp,
  profile: 'runway_takeoff_accel_200',
  uav_state: { position: [25 * timestamp, 0, 200], attitude: [0, 0, 0], airspeed: 25, flight_mode: 'altitude_hold' },
  reference_state: { autopilot: 'fixed_matlab_autopilot', target_altitude: 200 },
});

/** The page connects once the scenery is there, which takes long without a graphics card. */
const FIRST = { timeout: 40_000 };

/** Connect the page to a stub; `onCommand` gets the name of each command the page sends. */
async function openWithStub(page: Page, onCommand: (command: string, socket: WebSocketRoute) => void) {
  await page.routeWebSocket(/\/ws\/uav-digital-twin$/, (socket) => {
    socket.onMessage(message => onCommand((JSON.parse(String(message)) as { command: string }).command, socket));
  });
  await page.goto('/', { waitUntil: 'domcontentloaded' });
}

/** Times of the telemetry that the page holds, oldest first. */
const historyTimes = (page: Page) => page.evaluate(async () => {
  const modulePath = new URL('/src/state/simulationStore.ts', window.location.origin).toString();
  const { useSimulationStore } = await import(/* @vite-ignore */ modulePath);
  return (useSimulationStore.getState().telemetry.history as { time: number }[]).map(point => point.time);
});

test.describe('live stream', () => {
  for (const [action, button] of [['reset', 'Reset'], ['profile change', /^Fight mode/]] as const) {
    test(`keeps running when a frame of the old flight arrives after a ${action}`, async ({ page }) => {
      test.slow();
      await openWithStub(page, (command, socket) => {
        if (command === 'start') for (let k = 400; k <= 420; k += 1) socket.send(frame(k / 10));
        if (command === 'reset') {
          socket.send(frame(42.1));
          for (let k = 1; k <= 30; k += 1) socket.send(frame(k / 10));
        }
      });
      // The first flight; the page also sends a reset of its own while it starts.
      await expect.poll(async () => (await historyTimes(page)).at(-1), FIRST).toBeGreaterThan(1);
      if (action === 'profile change') await page.getByRole('button', { name: 'Operator' }).click();
      if (action === 'profile change') await page.getByRole('button', { name: /^Route/ }).click();
      await page.getByRole('button', { name: button }).click();
      await expect.poll(async () => (await historyTimes(page)).at(-1)).toBeCloseTo(3, 5);
      const times = await historyTimes(page);
      expect(times[0]).toBeCloseTo(0.1, 5);
      expect(times).toHaveLength(30);
      await expect(page.getByText('3.00 s')).toBeVisible();
    });
  }

  test('keeps every frame of a 10 Hz stream whose times are rounded', async ({ page }) => {
    await openWithStub(page, (command, socket) => {
      if (command !== 'start') return;
      // The backend adds up steps of 0.01 s, so neighbouring frames lie a little more or less than 0.1 s apart.
      let time = 0;
      for (let step = 1; step <= 600; step += 1) {
        time += 0.01;
        if (step % 10 === 0) socket.send(frame(time));
      }
    });
    await expect.poll(async () => (await historyTimes(page)).at(-1), FIRST).toBeCloseTo(6, 5);
    expect(await historyTimes(page)).toHaveLength(60);
  });

  test('says that it waits when no frame arrives, and recovers by itself', async ({ page }) => {
    let stream: WebSocketRoute | undefined;
    await openWithStub(page, (command, socket) => {
      if (command !== 'start') return;
      stream = socket;
      socket.send(frame(0.1));
    });
    const waiting = page.getByText('Waiting for the simulator');
    await expect.poll(async () => (await historyTimes(page)).length, FIRST).toBe(1);
    await expect(waiting).toBeVisible();
    stream?.send(frame(0.2));
    await expect(waiting).toBeHidden();
    await expect.poll(async () => (await historyTimes(page)).length).toBe(2);
  });

  test('does not report a stall for the time in a background tab', async ({ page }) => {
    await openWithStub(page, (command, socket) => { if (command === 'start') socket.send(frame(0.1)); });
    await expect.poll(async () => (await historyTimes(page)).length, FIRST).toBe(1);
    const setHidden = (hidden: boolean) => page.evaluate((value) => {
      Object.defineProperty(document, 'hidden', { value, configurable: true });
      document.dispatchEvent(new Event('visibilitychange'));
    }, hidden);
    const waiting = page.getByText('Waiting for the simulator');
    await setHidden(true);
    await page.waitForTimeout(4500);
    await expect(waiting).toBeHidden();
    await setHidden(false);
    await page.waitForTimeout(1000);
    await expect(waiting).toBeHidden();
  });

  test('does not stop the backend when the page is reloaded', async ({ page }) => {
    const stops: string[] = [];
    await page.addInitScript(() => {
      navigator.sendBeacon = (url) => { sessionStorage.setItem('beacon', String(url)); return true; };
    });
    page.on('request', (request) => { if (request.url().endsWith('/api/backend/stop')) stops.push(request.url()); });
    await openWithStub(page, () => undefined);
    await expect(page.getByText('UAV flight console')).toBeVisible();
    await page.reload({ waitUntil: 'domcontentloaded' });
    expect(await page.evaluate(() => sessionStorage.getItem('beacon'))).toBeNull();
    expect(stops).toEqual([]);
  });

  test('shows the land although telemetry keeps changing the page while it loads', async ({ page }) => {
    test.slow();
    await openWithStub(page, () => undefined);
    await page.evaluate(async () => {
      const modulePath = new URL('/src/state/simulationStore.ts', window.location.origin).toString();
      const { useSimulationStore } = await import(/* @vite-ignore */ modulePath);
      let time = 0;
      window.setInterval(() => {
        time += 0.1;
        useSimulationStore.getState().setTime(time);
        useSimulationStore.getState().addTelemetry({ forwardPosition: 25 * time, eastPosition: 0, altitude: 60, airspeed: 25, rollAngle: 0, pitchAngle: 0, yawAngle: 0, throttle: 0.2, controlEffort: 0 });
      }, 100);
    });
    // The 3D view begins after the connection, so its loading sign is not there from the start.
    await expect.poll(() => page.evaluate(async () => {
      const modulePath = new URL('/src/components/scene/world/files.ts', window.location.origin).toString();
      const { useWorldStatus } = await import(/* @vite-ignore */ modulePath);
      return useWorldStatus.getState().ready as string[];
    }), { timeout: 60_000 }).toContain('land');
    await expect(page.getByRole('status', { name: 'Loading the scenery' })).toBeHidden();
  });
});
