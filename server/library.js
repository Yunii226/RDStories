import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import ffmpeg from 'ffmpeg-static';

export const LIB = path.resolve('library');
const CACHE = path.join(LIB, '.index.json');
const THUMBS = path.join(LIB, '.thumbs');
const VIDEO = /\.(mp4|mov|mkv|webm|m4v)$/i;

/** ffmpeg prints "Duration: 00:01:23.45" to stderr; no ffprobe binary needed. */
function probeDuration(file) {
  return new Promise((resolve) => {
    const p = spawn(ffmpeg, ['-i', file], { windowsHide: true });
    let err = '';
    p.stderr.on('data', (d) => (err += d));
    p.on('close', () => {
      const m = err.match(/Duration: (\d+):(\d+):(\d+\.\d+)/);
      resolve(m ? +m[1] * 3600 + +m[2] * 60 + +m[3] : 0);
    });
    p.on('error', () => resolve(0));
  });
}

function thumb(file, out) {
  return new Promise((resolve) => {
    const p = spawn(ffmpeg, ['-y', '-ss', '5', '-i', file, '-frames:v', '1',
      '-vf', 'scale=360:640:force_original_aspect_ratio=increase,crop=360:640', out],
      { windowsHide: true });
    p.on('close', () => resolve());
    p.on('error', () => resolve());
  });
}

let index = null;

/** { topic: [{ file, duration }] } — cached on disk, rebuilt when file set changes. */
export async function getIndex({ rebuild = false } = {}) {
  if (index && !rebuild) return index;
  fs.mkdirSync(LIB, { recursive: true });
  fs.mkdirSync(THUMBS, { recursive: true });

  const cached = !rebuild && fs.existsSync(CACHE)
    ? JSON.parse(fs.readFileSync(CACHE, 'utf8'))
    : {};
  const known = new Map(
    Object.values(cached).flat().map((c) => [c.file, c.duration])
  );

  const out = {};
  for (const topic of fs.readdirSync(LIB, { withFileTypes: true })) {
    if (!topic.isDirectory() || topic.name.startsWith('.')) continue;
    const dir = path.join(LIB, topic.name);
    const clips = [];
    for (const name of fs.readdirSync(dir)) {
      if (!VIDEO.test(name)) continue;
      const file = path.join(dir, name);
      const duration = known.get(file) ?? (await probeDuration(file));
      if (duration > 0) clips.push({ file, duration });
    }
    if (!clips.length) continue;
    out[topic.name] = clips;
    const poster = path.join(THUMBS, `${topic.name}.jpg`);
    if (!fs.existsSync(poster)) await thumb(clips[0].file, poster);
  }

  fs.writeFileSync(CACHE, JSON.stringify(out, null, 2));
  index = out;
  return out;
}

/** Random clip from a topic plus a random in-point that leaves `need` seconds. */
export async function pickClip(topic, need) {
  const idx = await getIndex();
  const clips = idx[topic];
  if (!clips?.length) throw new Error(`No clips in topic "${topic}" — run: npm run clips`);
  const clip = clips[Math.floor(Math.random() * clips.length)];
  const max = Math.max(0, clip.duration - need - 1);
  return { file: clip.file, start: Math.random() * max };
}
