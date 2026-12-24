import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';

// Trims real files, downloads the clip and looks inside with the browser's own player,
// not with the library that made it. See fixtures/README.md for what is in the videos.
const FPS = 25;
const fixture = (name: string) =>
  fileURLToPath(new URL(`../../../fixtures/${name}`, import.meta.url));

type Engine = 'mediabunny' | 'server';
const ENGINES: Engine[] = ['mediabunny', 'server'];
type Job = {
  name: string;
  mode: 'Precise' | 'Hybrid' | 'Fast';
  start: string;
  end: string;
  engine?: Engine;
};

async function trim(page: Page, { name, mode, start, end, engine }: Job) {
  await page.goto('/');
  await page.getByLabel('Video file').setInputFiles(fixture(name));
  if (engine === 'server') await page.getByRole('button', { name: 'Rust server only' }).click();
  const from = page.getByRole('textbox', { name: 'Start' });
  const to = page.getByRole('textbox', { name: 'End' });
  await to.fill(end);
  await to.press('Enter');
  await from.fill(start);
  await from.press('Enter');
  await page.getByRole('button', { name: mode, exact: true }).click();
  await page.getByRole('button', { name: /^Trim \d/ }).click();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download' }).click();
  const file = await download;
  return { name: file.suggestedFilename(), bytes: await readFile(await file.path()) };
}

/** Plays the file in the page and reads the frame numbers and the beeps out of it. */
async function look(page: Page, bytes: Buffer, times: number[]) {
  return page.evaluate(
    async ({ base64, at, frameLength }) => {
      const data = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
      const player = document.createElement('video');
      player.muted = true;
      document.body.append(player);
      // The time of the frame that is really on the screen. After a jump the old one may stay a while.
      let shown = -1;
      const onFrame: VideoFrameRequestCallback = (_now, { mediaTime }) => {
        shown = mediaTime;
        player.requestVideoFrameCallback(onFrame);
      };
      player.requestVideoFrameCallback(onFrame);
      player.src = URL.createObjectURL(new Blob([data]));
      await new Promise((resolve, reject) => {
        player.addEventListener('loadeddata', resolve, { once: true });
        player.addEventListener('error', reject, { once: true });
      });
      const { videoWidth: width, videoHeight: height, duration } = player;
      const canvas = new OffscreenCanvas(width, height);
      const context = canvas.getContext('2d', { willReadFrequently: true })!;
      const upright = height > width;
      const frames: { number: number; picture: string }[] = [];
      const read = async (time: number) => {
        const ready = new Promise((resolve) => {
          player.addEventListener('seeked', resolve, { once: true });
        });
        player.currentTime = time;
        await ready;
        while (Math.abs(time - shown) > frameLength) {
          await new Promise((resolve) => {
            requestAnimationFrame(resolve);
          });
        }
        context.drawImage(player, 0, 0);
        // Ten squares, white is 1. In the rotated video they run down the left side.
        let number = 0;
        for (let bit = 0; bit < 10; bit++) {
          const along = bit * 32 + 16;
          const [x, y] = upright ? [20, along] : [along, 160];
          number = number * 2 + (context.getImageData(x, y, 1, 1).data[0]! > 128 ? 1 : 0);
        }
        const pixels = context.getImageData(0, 0, width, height).data;
        const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', pixels));
        frames.push({ number, picture: hash.toString() });
      };
      await at.reduce((previous, time) => previous.then(() => read(time)), Promise.resolve());

      // A beep starts every whole second of the source.
      const beeps: number[] = [];
      const audio = await new OfflineAudioContext(1, 1, 48_000)
        .decodeAudioData(data.buffer)
        .catch(() => undefined);
      if (audio) {
        const sound = audio.getChannelData(0);
        for (let index = 0; index < sound.length; index++) {
          if (Math.abs(sound[index]!) < 0.2) continue;
          beeps.push(index / audio.sampleRate);
          index += audio.sampleRate / 2;
        }
      }
      player.remove();
      return { width, height, duration, frames, beeps, hasSound: audio !== undefined };
    },
    { base64: bytes.toString('base64'), at: times, frameLength: 1 / FPS },
  );
}

/** The middle of a frame, so rounding cannot give the neighbour. */
const middleOf = (frame: number) => (frame + 0.5) / FPS;

for (const name of ['frames.mp4', 'frames.webm']) {
  const extension = name.split('.')[1];

  test(`Hybrid joins ${extension} at the keyframe and copies the rest`, async ({ page }) => {
    const clip = await trim(page, { name, mode: 'Hybrid', start: '5.4', end: '14.6' });
    // Around the join at frame 200, then back and forward again, as a viewer would jump.
    const frames = [135, 136, 199, 200, 201, 300, 364, 150, 320];
    const seen = await look(
      page,
      clip.bytes,
      frames.map((frame) => middleOf(frame - 135)),
    );
    const source = await look(page, await readFile(fixture(name)), frames.map(middleOf));
    expect(seen.frames.map(({ number }) => number)).toEqual(frames);
    const copied = (_: unknown, index: number) => frames[index]! >= 200;
    expect(seen.frames.filter(copied)).toEqual(source.frames.filter(copied));
    expect(seen.duration).toBeCloseTo(9.2, 1);
    expectBeeps(seen.beeps, [0.6, 1.6, 2.6, 3.6, 4.6, 5.6, 6.6, 7.6, 8.6]);
  });

  for (const engine of ENGINES) {
    test(`${engine}: Precise cuts ${extension} exactly at the marks and keeps the sound in sync`, async ({
      page,
    }) => {
      const clip = await trim(page, { engine, name, mode: 'Precise', start: '5.4', end: '10.6' });
      expect(clip.name).toBe(`frames-clip.${extension}`);
      const seen = await look(page, clip.bytes, [0, 1, 64, 129].map(middleOf));
      expect(seen.frames.map(({ number }) => number)).toEqual([135, 136, 199, 264]);
      expect(seen.duration).toBeCloseTo(5.2, 1);
      expect(seen).toMatchObject({ width: 320, height: 180 });
      expectBeeps(seen.beeps, [0.6, 1.6, 2.6, 3.6, 4.6]);
    });

    test(`${engine}: Fast copies ${extension} between keyframes without changing the picture`, async ({
      page,
    }) => {
      const clip = await trim(page, { engine, name, mode: 'Fast', start: '4.6', end: '11' });
      const seen = await look(page, clip.bytes, [0, 1, 99, 100, 199].map(middleOf));
      const source = await look(
        page,
        await readFile(fixture(name)),
        [100, 101, 199, 200, 299].map(middleOf),
      );
      expect(seen.frames.map(({ number }) => number)).toEqual([100, 101, 199, 200, 299]);
      expect(seen.frames).toEqual(source.frames);
      expect(seen.duration).toBeCloseTo(8, 1);
      // The last block of sound may end a little after the picture and bring the next beep with it.
      const beeps = seen.beeps.filter((time) => time < 7.99);
      expectBeeps(beeps, [0, 1, 2, 3, 4, 5, 6, 7]);
    });
  }
}

const SILENT: [Engine, Job['mode']][] = [
  ['mediabunny', 'Precise'],
  ['mediabunny', 'Hybrid'],
  ['mediabunny', 'Fast'],
  ['server', 'Precise'],
  ['server', 'Fast'],
];
for (const [engine, mode] of SILENT) {
  // Hybrid starts between keyframes, so that there is a join.
  const [start, first] = mode === 'Hybrid' ? ['5', 125] : ['4', 100];
  test(`${engine}: ${mode} keeps a phone video upright and does not invent sound`, async ({
    page,
  }) => {
    const clip = await trim(page, { engine, name: 'rotated-silent.mp4', mode, start, end: '12' });
    const last = 299 - first;
    const seen = await look(page, clip.bytes, [0, last].map(middleOf));
    expect(seen).toMatchObject({ width: 180, height: 320, hasSound: false });
    expect(seen.frames.map(({ number }) => number)).toEqual([first, 299]);
  });
}

test('Hybrid refuses a file where the join would be visible, and Precise still works', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByLabel('Video file').setInputFiles(fixture('full-range.webm'));
  await page.getByRole('button', { name: 'Hybrid', exact: true }).click();
  await page.getByRole('button', { name: /^Trim \d/ }).click();
  await expect(page.getByRole('alert')).toContainText('cannot be copied in part');
  await page.getByRole('button', { name: 'Trim precisely' }).click();
  await expect(page.getByText('Clip ready')).toBeVisible();
});

function expectBeeps(heard: number[], expected: number[]) {
  expect(heard).toHaveLength(expected.length);
  // Sound is cut in blocks of about 20 ms, and a shift below 60 ms is not noticeable.
  for (const [index, time] of expected.entries()) {
    expect(Math.abs(heard[index]! - time)).toBeLessThan(0.06);
  }
}
