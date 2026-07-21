import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import { randomUUID } from 'node:crypto';
import { listVoices } from 'edge-tts-universal';
import { getIndex, LIB } from './library.js';
import { makeVideos, OUT } from './pipeline.js';

const app = express();
app.use(express.json({ limit: '2mb' }));
app.use('/out', express.static(OUT));
app.use('/thumbs', express.static(path.join(LIB, '.thumbs')));

const jobs = new Map();
let voiceCache = null;

app.get('/api/topics', async (req, res) => {
  const idx = await getIndex({ rebuild: req.query.rebuild === '1' });
  res.json(Object.entries(idx).map(([name, clips]) => ({
    name,
    clips: clips.length,
    thumb: `/thumbs/${name}.jpg`,
  })));
});

app.get('/api/voices', async (_req, res) => {
  try {
    voiceCache ??= (await listVoices()).map((v) => ({
      id: v.ShortName,
      locale: v.Locale,
      gender: v.Gender,
      // "Microsoft Adri Online (Natural) - Afrikaans (South Africa)" -> "Adri"
      name: v.FriendlyName.replace(/^Microsoft /, '').replace(/ Online.*$/, ''),
      language: v.FriendlyName.match(/- (.+)$/)?.[1] ?? v.Locale,
      multilingual: /Multilingual/i.test(v.ShortName),
    }));
    res.json(voiceCache);
  } catch (e) {
    res.status(502).json({ error: `Could not reach the voice service: ${e.message}` });
  }
});

app.post('/api/render', (req, res) => {
  const { text, topic, voice } = req.body ?? {};
  if (!text?.trim()) return res.status(400).json({ error: 'Paste some text first.' });
  if (!topic) return res.status(400).json({ error: 'Pick a topic.' });
  if (!voice) return res.status(400).json({ error: 'Pick a voice.' });
  if (text.length > 20000) return res.status(400).json({ error: 'Text is over 20,000 characters.' });

  const job = { id: randomUUID().slice(0, 8), status: 'running', progress: 0, step: 'Starting…', parts: [], total: 0 };
  jobs.set(job.id, job);
  makeVideos(job, req.body).catch((e) => {
    job.status = 'error';
    job.error = String(e.message ?? e);
  });
  res.json({ id: job.id });
});

app.get('/api/jobs/:id', (req, res) => {
  const job = jobs.get(req.params.id);
  if (!job) return res.status(404).json({ error: 'Unknown job' });
  res.json(job);
});

if (fs.existsSync('dist')) {
  app.use(express.static('dist'));
  app.get('*', (_req, res) => res.sendFile(path.resolve('dist/index.html')));
}

app.listen(3001, () => console.log('api  → http://localhost:3001'));
