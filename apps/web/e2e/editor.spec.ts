import { fileURLToPath } from 'node:url';
import { expect, test as base, type Page } from '@playwright/test';

// 20 seconds, 25 frames per second, a keyframe every 4 seconds, see fixtures/README.md.
const VIDEO = fileURLToPath(new URL('../../../fixtures/frames.webm', import.meta.url));
const DURATION = 20;

/** Every test fails if the page throws or logs an error. */
const test = base.extend<{ page: Page }>({
  page: async ({ page }, use) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('console', (message) => {
      if (message.type() === 'error') errors.push(message.text());
    });
    await use(page);
    expect(errors).toEqual([]);
  },
});

const button = (page: Page, name: string | RegExp) =>
  page.getByRole('button', { name, exact: true });
const from = (page: Page) => page.getByRole('textbox', { name: 'Start' });
const to = (page: Page) => page.getByRole('textbox', { name: 'End' });
const playhead = (page: Page) => page.getByTestId('playhead');
const cutButton = (page: Page) => button(page, /^Trim \d/);

/** Short test clips are ready before the progress bar appears. This gives us time to look at it. */
const makeEncoderSlow = (page: Page) =>
  page.addInitScript(() => {
    const { value: flush } = Object.getOwnPropertyDescriptor(VideoEncoder.prototype, 'flush')!;
    VideoEncoder.prototype.flush = async function slowFlush() {
      await new Promise((resolve) => setTimeout(resolve, 1500));
      await Reflect.apply(flush, this, []);
    };
  });

async function open(page: Page, address = '/') {
  await page.goto(address);
  await page.getByLabel('Video file').setInputFiles(VIDEO);
  await expect(page.getByRole('heading', { name: 'frames.webm' })).toBeVisible();
}

async function setClip(page: Page, start: string, end: string) {
  await to(page).fill(end);
  await to(page).press('Enter');
  await from(page).fill(start);
  await from(page).press('Enter');
}

async function expectClip(page: Page, start: string, end: string) {
  await expect(from(page)).toHaveValue(start);
  await expect(to(page)).toHaveValue(end);
}

/** Turns a time into a point on the timeline. */
async function pointAt(page: Page) {
  const box = await page.getByTestId('timeline').boundingBox();
  if (!box) throw new Error('The timeline is not visible');
  return (time: number) => ({ x: box.x + (time / DURATION) * box.width, y: box.y + 30 });
}

async function drag(page: Page, fromTime: number, toTime: number) {
  const point = await pointAt(page);
  const start = point(fromTime);
  const end = point(toTime);
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(end.x, end.y, { steps: 8 });
  await page.mouse.up();
}

test('opens a video and takes all of it', async ({ page }) => {
  await open(page);
  await expectClip(page, '0:00.00', '0:20.00');
  await expect(cutButton(page)).toHaveText('Trim 0:20.00');
});

test('refuses a file that is not a video and keeps the open one', async ({ page }) => {
  const notes = { name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('notes') };
  const broken = { name: 'broken.mp4', mimeType: 'video/mp4', buffer: Buffer.from('not a video') };
  await page.goto('/');
  await page.getByLabel('Video file').setInputFiles(notes);
  await expect(page.getByRole('alert')).toContainText('Could not open “notes.txt”');
  await expect(page.getByRole('heading', { name: 'Open a video' })).toBeVisible();

  await page.getByLabel('Video file').setInputFiles(VIDEO);
  await expect(page.getByRole('alert')).toBeHidden();
  await page.getByLabel('Video file').setInputFiles(broken);
  await expect(page.getByRole('alert')).toContainText('broken.mp4');
  await button(page, 'Close').click();
  await expect(page.getByRole('heading', { name: 'frames.webm' })).toBeVisible();
});

test('marks can be typed, dragged and undone', async ({ page }) => {
  await open(page);
  await setClip(page, '5', '0:10,4');
  await expectClip(page, '0:05.00', '0:10.40');

  await from(page).fill('nonsense');
  await from(page).press('Enter');
  await expectClip(page, '0:05.00', '0:10.40');

  await page.getByRole('slider', { name: 'Clip start' }).press('ArrowRight');
  await expectClip(page, '0:05.04', '0:10.40');
  await page.keyboard.press('ControlOrMeta+z');
  await expectClip(page, '0:05.00', '0:10.40');
});

test('dragging the clip moves it whole, a plain click only seeks', async ({ page }) => {
  await open(page);
  await setClip(page, '5', '10');

  await drag(page, 7, 40);
  await expectClip(page, '0:15.00', '0:20.00');
  await expect(playhead(page)).toHaveText('0:15.00');

  await page.keyboard.press('ControlOrMeta+z');
  await expectClip(page, '0:05.00', '0:10.00');

  const { x, y } = (await pointAt(page))(8);
  await page.mouse.click(x, y);
  await expectClip(page, '0:05.00', '0:10.00');
  await expect(playhead(page)).toHaveText(/^0:0(7\.9|8\.0)/);
});

test('Fast stops only at keyframes and gives the wanted marks back', async ({ page }) => {
  await open(page);
  await setClip(page, '4,6', '11');
  await button(page, 'Fast').click();
  await expectClip(page, '0:04.00', '0:12.00');
  await expect(page.getByTestId('keyframe')).toHaveCount(5);
  await expect(page.getByTestId('wanted-mark')).toHaveCount(2);
  await expect(page.getByText('start 0.6 sec earlier, end 1.0 sec later')).toBeVisible();

  const { x, y } = (await pointAt(page))(17);
  await page.mouse.click(x, y);
  await expect(playhead(page)).toHaveText('0:16.00');

  // One mode is always on.
  await button(page, 'Fast').click();
  await expect(button(page, 'Fast')).toHaveAttribute('aria-pressed', 'true');

  await button(page, 'Restore').click();
  await expect(button(page, 'Precise')).toHaveAttribute('aria-pressed', 'true');
  await expectClip(page, '0:04.60', '0:11.00');

  await button(page, 'Fast').click();
  await drag(page, 6, 11);
  await expectClip(page, '0:08.00', '0:16.00');
});

test('plays the video and the chosen clip', async ({ page }) => {
  await open(page);
  await setClip(page, '5', '6');
  await button(page, 'Play the clip').click();
  await expect(button(page, 'Pause')).toBeVisible();
  // Stops by itself at the end of the clip.
  await expect(playhead(page)).toHaveText('0:06.00');
  await expect(button(page, 'Play the clip')).toBeVisible();

  await page.keyboard.press('Space');
  await expect(playhead(page)).toHaveText(/^0:06\.[1-9]/);
  await page.keyboard.press('Space');
  await expect(button(page, 'Play')).toBeVisible();
});

test('shows progress, can be cancelled, and goes back to the marks', async ({ page }) => {
  await makeEncoderSlow(page);
  await open(page);
  await setClip(page, '5', '10');
  await cutButton(page).click();
  await expect(page.getByRole('progressbar')).toBeVisible();
  await button(page, 'Cancel').click();
  await expectClip(page, '0:05.00', '0:10.00');

  await cutButton(page).click();
  await expect(page.getByText('Clip ready, 0:05.00')).toBeVisible();
  // The result is a separate file: its time starts from zero.
  await expect(playhead(page)).toHaveText('0:00.00');
  await page.keyboard.press('Space');
  await expect(playhead(page)).toHaveText(/^0:00\.[1-9]/);
  await button(page, 'Back to marks').click();
  await expectClip(page, '0:05.00', '0:10.00');
  await expect(playhead(page)).toHaveText('0:05.00');
});

test('says why a browser without an encoder cannot trim precisely', async ({ page }) => {
  await page.addInitScript(() => {
    VideoEncoder.isConfigSupported = async (config) => ({ config, supported: false });
  });
  await open(page);
  await setClip(page, '5', '10');
  await cutButton(page).click();
  await expect(page.getByRole('alert')).toContainText('This browser cannot re-encode this file');
  await button(page, 'Back to marks').click();
  await expectClip(page, '0:05.00', '0:10.00');
});

test('a failure in Fast offers Precise and keeps the marks', async ({ page }) => {
  await open(page);
  await setClip(page, '4', '8');
  await button(page, 'Fast').click();
  // The disk stops answering, as if the file was moved. Then it comes back.
  const restore = await page.evaluateHandle(() => {
    const methods = ['slice', 'stream', 'arrayBuffer'] as const;
    const originals = methods.map((name) => Object.getOwnPropertyDescriptor(Blob.prototype, name)!);
    for (const name of methods) {
      Object.defineProperty(Blob.prototype, name, {
        configurable: true,
        value() {
          throw new DOMException('The file could not be read', 'NotReadableError');
        },
      });
    }
    return () => {
      for (const [index, name] of methods.entries()) {
        Object.defineProperty(Blob.prototype, name, originals[index]!);
      }
    };
  });
  await cutButton(page).click();
  await expect(page.getByRole('alert')).toContainText('Could not trim the video');
  await restore.evaluate((run) => run());
  await button(page, 'Trim precisely').click();
  await expect(page.getByText('Clip ready, 0:04.00')).toBeVisible();
});

test('works from the keyboard alone', async ({ page }) => {
  await makeEncoderSlow(page);
  await open(page);
  await setClip(page, '5', '10');
  await page.keyboard.press('Alt+Shift+ArrowRight');
  await expectClip(page, '0:06.00', '0:11.00');

  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Shift+ArrowRight');
  await page.keyboard.press('i');
  await expectClip(page, '0:07.04', '0:11.00');

  // The focus follows the main button through every step.
  await cutButton(page).focus();
  await page.keyboard.press('Enter');
  await expect(button(page, 'Cancel')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(cutButton(page)).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(button(page, 'Download')).toBeFocused();
});

test('is in English until the visitor chooses Russian, and remembers the choice', async ({
  page,
}) => {
  await open(page);
  await expect(page).toHaveTitle('Video editor');
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await setClip(page, '5', '10');

  // Switching keeps the work.
  await button(page, 'Русский').click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'ru');
  await expect(page).toHaveTitle('Видеоредактор');
  await expect(page.getByRole('textbox', { name: 'Начало' })).toHaveValue('0:05,00');
  await expect(button(page, 'Вырезать 0:05,00')).toBeVisible();

  await page.reload();
  await expect(page.getByRole('heading', { name: 'Откройте видео' })).toBeVisible();
  await button(page, 'English').click();
  await expect(page.getByRole('heading', { name: 'Open a video' })).toBeVisible();
});

for (const width of [700, 400]) {
  test(`fits a window ${width} px wide in both languages`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await open(page);
    await button(page, 'Fast').click();
    expect(await sidewaysScroll(page)).toBe(0);
    await button(page, 'Русский').click();
    expect(await sidewaysScroll(page)).toBe(0);
  });
}

const sidewaysScroll = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
