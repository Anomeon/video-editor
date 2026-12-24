import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';

// The table under the buttons: what is in the video and what the clip will be.
const fixture = (name: string) =>
  fileURLToPath(new URL(`../../../fixtures/${name}`, import.meta.url));
const details = (page: Page) => page.getByRole('region', { name: 'What happens to the video' });
const row = (page: Page, name: string) =>
  details(page)
    .getByRole('row')
    .filter({ has: page.getByRole('rowheader', { name }) });
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });

type Engine = 'Browser + server' | 'Rust server only';

async function open(page: Page, name: string, engine: Engine = 'Browser + server') {
  await page.goto('/');
  await page.getByLabel('Video file').setInputFiles(fixture(name));
  await button(page, engine).click();
}

async function setClip(page: Page, start: string, end: string) {
  for (const [name, value] of [
    ['End', end],
    ['Start', start],
  ] as const) {
    await page.getByRole('textbox', { name }).fill(value);
    await page.getByRole('textbox', { name }).press('Enter');
  }
}

/** The first and the last fact in a row. */
const ends = (facts = '') => [facts.split(', ').at(0), facts.split(', ').at(-1)];

const ROWS = ['File', 'Picture', 'Sound'];
const originals = (page: Page) =>
  Promise.all(ROWS.map((name) => row(page, name).getByRole('cell').first().innerText()));
const promises = (page: Page) =>
  Promise.all(ROWS.map((name) => row(page, name).getByTestId('facts').innerText()));

test('says what is copied and what is re-encoded, as the mode and the marks change', async ({
  page,
}) => {
  await open(page, 'frames.webm');
  await setClip(page, '5', '14');
  await expect(details(page)).toContainText('the file is not uploaded');
  await expect(row(page, 'Picture')).toContainText('VP8, 320×180, 25 fps');
  await expect(row(page, 'Picture')).toContainText(/VP9, 320×180, 25 fps\s*All re-encoded/);
  await expect(row(page, 'Sound')).toContainText('All re-encoded');

  await expect(row(page, 'File')).toContainText('WebM, 0:20.00, 0.6 MB');
  await expect(row(page, 'File')).toContainText('WebM, 0:09.00, size known after trimming');
  await expect(page.getByTestId('strip')).toHaveCount(0);

  await button(page, 'Hybrid').click();
  await expect(page.getByTestId('strip')).toHaveCount(1);
  await expect(row(page, 'File')).toContainText('WebM, 0:09.00, ≈ 0.3 MB');
  await expect(row(page, 'Picture')).toContainText('First 3.0 sec re-encoded, the rest copied');
  await expect(row(page, 'Sound')).toContainText('Copied, no quality loss');

  // No keyframe inside, so there is nothing to copy.
  await setClip(page, '5', '7');
  await expect(row(page, 'Picture')).toContainText(/VP9, 320×180, 25 fps\s*All re-encoded/);
  await expect(row(page, 'Sound')).toContainText('All re-encoded');

  await button(page, 'Fast').click();
  await expect(row(page, 'Picture')).toContainText('Copied, no quality loss');
});

const JOBS: { engine: Engine; mode: string }[] = [
  { engine: 'Browser + server', mode: 'Precise' },
  { engine: 'Browser + server', mode: 'Hybrid' },
  { engine: 'Browser + server', mode: 'Fast' },
  { engine: 'Rust server only', mode: 'Precise' },
  { engine: 'Rust server only', mode: 'Fast' },
];
for (const name of ['frames.mp4', 'frames.webm', 'rotated-silent.mp4']) {
  for (const { engine, mode } of JOBS) {
    test(`${engine}, ${mode}: the clip from ${name} is what the table promised`, async ({
      page,
    }) => {
      await open(page, name, engine);
      await setClip(page, '5', '14');
      await button(page, mode).click();
      await expect(row(page, 'File').getByTestId('facts')).not.toHaveText('–');
      const [promisedFile, ...promisedTracks] = await promises(page);
      // Fast moves the marks to the keyframes at 4 and 12 seconds.
      expect(promisedFile).toContain(mode === 'Fast' ? '0:08.00' : '0:09.00');

      await page.getByRole('button', { name: /^Trim \d/ }).click();
      await expect(page.getByText('Clip ready')).toBeVisible();
      const [finishedFile] = await promises(page);
      const download = page.waitForEvent('download');
      await button(page, 'Download').click();
      const file = await download;
      const buffer = await readFile(await file.path());
      // The clip is opened like any other video, and now it is the original.
      await page.getByLabel('Video file').setInputFiles({
        name: file.suggestedFilename(),
        mimeType: name.endsWith('webm') ? 'video/webm' : 'video/mp4',
        buffer,
      });
      await expect(page.getByRole('heading', { name: file.suggestedFilename() })).toBeVisible();
      const [clipFile, ...clipTracks] = await originals(page);
      expect(clipTracks).toEqual(promisedTracks);
      // Container and real size. The length may differ by a part of a frame.
      expect(ends(clipFile)).toEqual(ends(finishedFile));
    });
  }
}

test('warns before trimming when the mode does not work, with the real reason', async ({
  page,
}) => {
  await open(page, 'full-range.webm');
  await button(page, 'Hybrid').click();
  await expect(details(page).getByRole('status')).toContainText('cannot be copied in part');
  await button(page, 'Precise').click();
  await expect(details(page).getByRole('status')).toBeHidden();

  await open(page, 'frames.mp4', 'Rust server only');
  await expect(details(page)).toContainText('the whole file is uploaded (');
  await button(page, 'Hybrid').click();
  await expect(details(page).getByRole('status')).toContainText('does not work on the server yet');
});

test('without an encoder in the browser says that the file goes to the server, and trims there', async ({
  page,
}) => {
  await page.addInitScript(() => {
    VideoEncoder.isConfigSupported = async (config) => ({ config, supported: false });
  });
  const uploads: string[] = [];
  page.on('request', (request) => {
    if (request.url().includes('/api/jobs?')) uploads.push(request.url());
  });
  await open(page, 'frames.mp4');
  await setClip(page, '5', '10');
  await expect(details(page)).toContainText('the whole file is uploaded to the server (');
  expect(uploads).toEqual([]);
  await page.getByRole('button', { name: /^Trim \d/ }).click();
  await expect(page.getByText('Clip ready, 0:05.00')).toBeVisible();
  expect(uploads).toHaveLength(1);
});

test('remembers where to trim', async ({ page }) => {
  await open(page, 'frames.mp4', 'Rust server only');
  await page.reload();
  await expect(page.getByText('Trimming sends it to the server')).toBeVisible();
  await page.getByLabel('Video file').setInputFiles(fixture('frames.mp4'));
  await expect(button(page, 'Rust server only')).toHaveAttribute('aria-pressed', 'true');
});
