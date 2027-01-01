import { expect, test } from '@playwright/test';

// These tests drive the built demo under the path of the project's website, without any backend.
test.describe('recorded demo', () => {
  test('opens with the take-off and plays without a backend', async ({ page }) => {
    const sockets: string[] = [];
    const failed: string[] = [];
    page.on('websocket', socket => sockets.push(socket.url()));
    page.on('response', (response) => { if (!response.ok()) failed.push(`${response.status()} ${response.url()}`); });
    page.on('request', (request) => { if (new URL(request.url()).hostname !== '127.0.0.1') failed.push(`outside request ${request.url()}`); });
    await page.goto('./', { waitUntil: 'domcontentloaded' });

    const time = page.getByLabel('Time in the flight');
    await expect(page.getByRole('button', { name: 'Take-off', exact: true })).toHaveAttribute('aria-current', 'step');
    await expect.poll(async () => Number(await time.inputValue())).toBeGreaterThan(0.3);
    await page.getByRole('button', { name: 'Pause' }).click();
    await expect(page.getByRole('button', { name: 'Play' })).toBeVisible();
    await expect(page.getByText('Recorded simulation', { exact: true })).toBeVisible();
    expect(sockets).toEqual([]);
    expect(failed).toEqual([]);
  });

  test('keeps the time when the controller or the air changes, and restarts on the runway', async ({ page }) => {
    test.slow();
    await page.goto('./', { waitUntil: 'domcontentloaded' });
    const time = page.getByLabel('Time in the flight');
    await expect.poll(async () => Number(await time.inputValue())).toBeGreaterThan(0);
    await page.getByRole('button', { name: 'Pause' }).click();
    await time.fill('60');
    await expect(page.getByRole('button', { name: 'Route', exact: true })).toHaveAttribute('aria-current', 'step');

    for (const name of [/^Q-learning/, /^SHARQ-HJB/, /^Calm/, /^Fixed autopilot/]) {
      await page.locator('label', { hasText: name }).click();
      await expect(page.getByRole('radio', { name })).toBeChecked();
      await expect(time).toHaveValue('60');
    }
    await page.getByRole('button', { name: 'Restart from take-off' }).click();
    await expect.poll(async () => Number(await time.inputValue())).toBeLessThan(10);
    await expect(page.getByRole('button', { name: 'Take-off', exact: true })).toHaveAttribute('aria-current', 'step');
    // The clock of the new flight runs from there.
    const restarted = Number(await time.inputValue());
    await expect.poll(async () => Number(await time.inputValue())).toBeGreaterThan(restarted + 0.5);
    expect(Number(await time.inputValue())).toBeLessThan(60);
  });

  test('loads a route when it is chosen, and starts it on the runway', async ({ page }) => {
    test.slow();
    const files: string[] = [];
    page.on('request', (request) => { if (request.url().includes('/demo/route_') || request.url().includes('/demo/runway_')) files.push(request.url().split('/').pop() ?? ''); });
    await page.goto('./', { waitUntil: 'domcontentloaded' });
    const time = page.getByLabel('Time in the flight');
    await expect.poll(async () => Number(await time.inputValue())).toBeGreaterThan(0);
    expect(files).toEqual(['route_figure_eight.crosswind.json']);
    await page.getByRole('button', { name: 'Pause' }).click();
    await time.fill('60');
    await page.getByRole('button', { name: /^Route: Figure eight/ }).click();
    await page.getByRole('button', { name: /^Classic circle/ }).click();
    await expect(page.getByRole('button', { name: /^Route: Classic circle/ })).toBeVisible();
    await expect.poll(async () => Number(await time.inputValue())).toBeLessThan(1);
    await expect(page.locator('label', { hasText: 'Uncorrected' })).toBeVisible();
    expect(files).toEqual(['route_figure_eight.crosswind.json', 'runway_takeoff_accel_200.crosswind.json']);
  });

  test('fits a phone', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('./', { waitUntil: 'domcontentloaded' });
    for (const name of [/^Fixed autopilot/, /^Q-learning/, /^SHARQ-HJB/]) await expect(page.locator('label', { hasText: name })).toBeInViewport({ ratio: 1 });
    // At least half of the height belongs to the picture.
    const panel = await page.locator('[data-capture="controls"]').boundingBox();
    expect(panel?.height).toBeLessThanOrEqual(422);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  });

  test('waits on the runway until the scenery is there', async ({ page }) => {
    test.slow();
    let release = () => {};
    const held = new Promise<void>((resolve) => { release = resolve; });
    await page.route('**/world/world.json', async (route) => { await held; await route.continue(); });
    await page.goto('./', { waitUntil: 'domcontentloaded' });
    const loading = page.getByRole('status', { name: 'Loading the scenery' });
    const time = page.getByLabel('Time in the flight');
    await expect(loading).toBeVisible();
    await page.waitForTimeout(4000);
    // The first sample of a recording belongs to 0.2 s.
    expect(Number(await time.inputValue())).toBeLessThanOrEqual(0.2);
    release();
    await expect(loading).toBeHidden({ timeout: 60_000 });
    await expect.poll(async () => Number(await time.inputValue())).toBeGreaterThan(0.3);
  });

  test('flies over plain ground when the scenery does not load', async ({ page }) => {
    test.slow();
    await page.route('**/world/world.json', route => route.fulfill({ status: 500 }));
    await page.goto('./', { waitUntil: 'domcontentloaded' });
    await expect.poll(async () => Number(await page.getByLabel('Time in the flight').inputValue()), { timeout: 60_000 }).toBeGreaterThan(0.3);
    await expect(page.getByText('Part of the scenery did not load.')).toBeVisible();
  });
});
