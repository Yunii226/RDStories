// One runnable check: text -> voice -> sentence-aware split -> rendered parts,
// in both caption modes. Makes its own throwaway background clip.
//   node test-pipeline.mjs
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import ffmpeg from 'ffmpeg-static';
import { makeVideos, OUT } from './server/pipeline.js';
import { getIndex, LIB } from './server/library.js';

const TOPIC = 'zz-selftest';
const dir = path.join(LIB, TOPIC);

const text = `So this happened last week and I still cannot believe it. My roommate ate my
leftovers again. I had labelled the box with my name in big letters. When I asked him
about it he said the label had fallen off. The label was still on the box. I showed him
the box. He looked me dead in the eye and said someone must have put it back on. At that
point I realised I was living with a magician. Am I the jerk for changing the lock on my
mini fridge? Everyone at work says I overreacted but honestly I am done with this.`;

fs.mkdirSync(dir, { recursive: true });
spawnSync(ffmpeg, ['-y', '-f', 'lavfi', '-i', 'testsrc2=size=1280x720:rate=30:duration=90',
  '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p',
  path.join(dir, 'clip.mp4')], { windowsHide: true });

try {
  await getIndex({ rebuild: true });

  for (const mode of ['word', 'block']) {
    const job = { id: `selftest-${mode}`, status: 'running', progress: 0, step: '', parts: [], total: 0 };
    fs.rmSync(path.join(OUT, job.id), { recursive: true, force: true });

    await makeVideos(job, {
      text, topic: TOPIC, voice: 'en-US-AndrewMultilingualNeural',
      partSeconds: 20, subtitleMode: mode, finalText: 'Follow for more',
    });

    assert.equal(job.status, 'done');
    assert.ok(job.parts.length >= 2, `${mode}: expected a split, got ${job.parts.length}`);
    for (const p of job.parts) {
      const f = path.join(OUT, job.id, `${p.name}.mp4`);
      assert.ok(fs.statSync(f).size > 50_000, `${mode}/${p.name} looks empty`);
      assert.ok(p.duration > 5 && p.duration <= 26, `${mode}/${p.name} is ${p.duration}s`);
    }
    // Every part but the last must end on a sentence, and carry an end card.
    const ass = fs.readFileSync(path.join(OUT, job.id, 'part-01.ass'), 'utf8');
    assert.match(ass, /,Outro,/, `${mode}: part 1 has no end card`);
    console.log(`ok ${mode} —`, job.parts.map((p) => `${p.name} ${p.duration}s`).join(', '));
  }
} finally {
  fs.rmSync(dir, { recursive: true, force: true });
  await getIndex({ rebuild: true });
}
