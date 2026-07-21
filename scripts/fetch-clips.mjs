// Fills library/<topic>/ from the search queries in sources.json.
// Video-only download (we throw the audio away anyway), so no ffmpeg merge step.
//   npm run clips                 -> every topic
//   npm run clips minecraft-parkour subway-surfers
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';

const cfg = JSON.parse(fs.readFileSync('sources.json', 'utf8'));
const want = process.argv.slice(2);
const topics = Object.entries(cfg.topics).filter(([t]) => !want.length || want.includes(t));

// No shell: search queries contain spaces and Windows quoting through cmd.exe is a trap.
const candidates = [
  ['yt-dlp', []],
  ['python', ['-m', 'yt_dlp']],
  ['python3', ['-m', 'yt_dlp']],
  ['py', ['-m', 'yt_dlp']],
];
const found = candidates.find(([c, pre]) => spawnSync(c, [...pre, '--version']).status === 0);
if (!found) {
  console.error('yt-dlp not found. Install it with:  pip install -U yt-dlp   (or: winget install yt-dlp)');
  process.exit(1);
}
const [ytdlp, pre] = found;

fs.mkdirSync('library', { recursive: true });
console.log('Licences are yours to check — only keep clips the uploader marked free to use.\n');

for (const [topic, queries] of topics) {
  for (const q of queries) {
    console.log(`\n=== ${topic} :: ${q}`);
    const r = spawnSync(ytdlp, [
      ...pre,
      `ytsearch${cfg._perQuery ?? 2}:${q}`,
      '-f', 'bv[height<=1080][ext=mp4]/bv[height<=1080]/b[height<=1080]',
      '--match-filter', 'duration > 240 & duration < 7200 & !is_live',
      '--download-archive', 'library/.downloaded.txt',
      '--no-playlist', '--restrict-filenames', '--no-warnings',
      '-o', `library/${topic}/%(id)s.%(ext)s`,
    ], { stdio: 'inherit' });
    if (r.status !== 0) console.warn(`  (skipped — yt-dlp exited ${r.status})`);
  }
}

// yt-dlp leaves .part behind when a download is abandoned mid-way.
for (const [topic] of topics) {
  const dir = `library/${topic}`;
  if (!fs.existsSync(dir)) continue;
  for (const f of fs.readdirSync(dir)) {
    if (f.endsWith('.part') || f.endsWith('.ytdl')) fs.rmSync(`${dir}/${f}`);
  }
}

console.log('\nDone. Restart the server, or hit /api/topics?rebuild=1 to reindex.');
