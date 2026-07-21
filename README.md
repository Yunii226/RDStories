# RDStories

Paste a Reddit story, pick a background and a voice, get the numbered parts back
as 1080×1920 mp4s with burned-in captions and a "Part 2 in profile" end card.

Everything free: no API keys, no accounts, no cloud rendering.

## Setup

```
npm install
pip install -U yt-dlp        # only needed for `npm run clips`
npm run clips                # fills library/ from the searches in sources.json
npm run dev                  # http://localhost:5173
```

`npm start` builds the frontend and serves everything from `http://localhost:3001`.

## How it works

| Piece | What does it |
|---|---|
| Voice | `edge-tts-universal` — Microsoft Edge's neural voices, 322 of them, ~90 languages, free, no key |
| Captions | Word timings come back with the audio, so subtitles are exact. Rendered as ASS, burned in by libass |
| Video | `ffmpeg-static` — one ffmpeg call per part, no ffmpeg install needed |
| Backgrounds | Whatever mp4s sit in `library/<topic>/` |

Long stories are cut into parts at sentence boundaries near the length you pick
on the slider, so no part ends mid-word. Each part gets a silent tail with the
end card over it.

## The clip library

Any folder under `library/` with videos in it becomes a topic in the UI. Drop
files in by hand, or edit `sources.json` and run `npm run clips` to pull search
results with yt-dlp. Clips are downloaded video-only — the audio is discarded
anyway.

**Check the licence of anything you download.** Keep the "no copyright" / "free
to use" wording in the search queries and skim what lands.

New clips are picked up on server restart, or by hitting
`/api/topics?rebuild=1`.

## Test

```
node test-pipeline.mjs
```

Synthesizes a story, checks it splits into parts on sentence ends, renders both
caption modes, and asserts the mp4s are real. Cleans up after itself.

## Known limits

- Captions use **Arial Black**, which only exists on Windows. On Linux, bundle a
  `.ttf` and point `subs.js` at it.
- Jobs live in memory — restarting the server forgets in-flight renders.
- Renders run one at a time per request, no queue. Fine for one user.
