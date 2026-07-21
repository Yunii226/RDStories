import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import ffmpeg from 'ffmpeg-static';
import { EdgeTTS } from 'edge-tts-universal';
import { buildAss } from './subs.js';
import { pickClip } from './library.js';

export const OUT = path.resolve('out');
const W = 1080, H = 1920, FPS = 30;
const TICK = 1e7; // edge-tts reports 100-nanosecond units

/**
 * Synthesize and return words in seconds. edge-tts strips punctuation from the
 * boundaries, so we walk the source text alongside to recover it — that is what
 * lets us cut parts on sentence ends instead of mid-thought.
 */
async function synth(text, voice, rate) {
  const { audio, subtitle } = await new EdgeTTS(text, voice, { rate }).synthesize();
  let cursor = 0;
  const words = subtitle.map((w) => {
    const at = text.indexOf(w.text, cursor);
    let raw = w.text;
    if (at >= 0) {
      cursor = at + w.text.length;
      raw = w.text + (text.slice(cursor).match(/^[^\s\w]*/)?.[0] ?? '');
    }
    return { start: w.offset / TICK, end: (w.offset + w.duration) / TICK, text: w.text, raw };
  });
  return { mp3: Buffer.from(await audio.arrayBuffer()), words };
}

/** Greedy fill to `budget` seconds, backtracking to the last sentence end. */
function splitParts(words, budget) {
  const parts = [];
  let i = 0;
  while (i < words.length) {
    const t0 = words[i].start;
    let j = i;
    while (j + 1 < words.length && words[j + 1].end - t0 <= budget) j++;
    if (j + 1 < words.length) {
      for (let k = j; k > i; k--) {
        if (/[.!?]["'”’)]?$/.test(words[k].raw)) { j = k; break; }
      }
    }
    parts.push(words.slice(i, j + 1));
    i = j + 1;
  }
  return parts;
}

const run = (args, cwd, onLine) =>
  new Promise((resolve, reject) => {
    const p = spawn(ffmpeg, args, { cwd, windowsHide: true });
    let tail = '';
    p.stderr.on('data', (d) => {
      tail = (tail + d).slice(-4000);
      if (onLine) onLine(String(d));
    });
    p.on('error', reject);
    p.on('close', (c) => (c === 0 ? resolve() : reject(new Error(tail.slice(-1200)))));
  });

async function renderPart({ dir, name, bg, audioStart, audioEnd, duration, ass, onProgress }) {
  fs.writeFileSync(path.join(dir, `${name}.ass`), ass);
  // Everything runs with cwd=dir so the filter graph only ever sees relative
  // names — Windows drive letters inside a filter string are unescapable pain.

  await run([
    '-y',
    '-stream_loop', '-1', '-ss', bg.start.toFixed(2), '-i', bg.file,
    '-ss', audioStart.toFixed(3), '-to', audioEnd.toFixed(3), '-i', 'narration.mp3',
    '-filter_complex',
    `[0:v]scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H},setsar=1,fps=${FPS},subtitles=${name}.ass[v];` +
    `[1:a]apad,atrim=0:${duration.toFixed(3)},asetpts=N/SR/TB[a]`,
    '-map', '[v]', '-map', '[a]', '-t', duration.toFixed(3),
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '23', '-pix_fmt', 'yuv420p',
    '-c:a', 'aac', '-b:a', '128k', '-movflags', '+faststart',
    `${name}.mp4`,
  ], dir, (chunk) => {
    const m = chunk.match(/time=(\d+):(\d+):(\d+\.\d+)/);
    if (m && onProgress) onProgress(Math.min(1, (+m[1] * 3600 + +m[2] * 60 + +m[3]) / duration));
  });
}

/**
 * @param job  mutable status object: { status, progress, step, parts, error }
 */
export async function makeVideos(job, opts) {
  const {
    text, topic, voice, rate = '+0%',
    partSeconds = 60, outroSeconds = 2.5,
    subtitleMode = 'word',
    outroTemplate = 'Part {n}\nin profile',
    finalText = '',
  } = opts;

  const dir = path.join(OUT, job.id);
  fs.mkdirSync(dir, { recursive: true });

  job.step = 'Generating voice…';
  const { mp3, words } = await synth(text.trim(), voice, rate);
  if (!words.length) throw new Error('The voice returned no timings — is the text empty?');
  fs.writeFileSync(path.join(dir, 'narration.mp3'), mp3);

  const groups = splitParts(words, Math.max(10, partSeconds - outroSeconds));
  job.total = groups.length;

  for (let i = 0; i < groups.length; i++) {
    const g = groups[i];
    const last = i === groups.length - 1;
    const speech = g.at(-1).end - g[0].start;
    const tail = last ? (finalText ? outroSeconds : 0.4) : outroSeconds;
    const duration = speech + tail;
    const name = `part-${String(i + 1).padStart(2, '0')}`;

    job.step = `Rendering part ${i + 1} of ${groups.length}…`;
    const rebased = g.map((w) => ({ ...w, start: w.start - g[0].start, end: w.end - g[0].start }));
    const outroText = last ? finalText : outroTemplate.replace('{n}', String(i + 2));

    await renderPart({
      dir, name,
      bg: await pickClip(topic, duration),
      audioStart: g[0].start,
      audioEnd: g.at(-1).end,
      duration,
      ass: buildAss(rebased, {
        mode: subtitleMode,
        outro: outroText ? { text: outroText, start: speech - 0.15, end: duration } : null,
        width: W, height: H,
      }),
      onProgress: (p) => { job.progress = (i + p) / groups.length; },
    });

    job.parts.push({ name, url: `/out/${job.id}/${name}.mp4`, duration: +duration.toFixed(1) });
    job.progress = (i + 1) / groups.length;
  }

  job.step = 'Done';
  job.status = 'done';
}
