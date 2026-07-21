// ASS subtitles. libass does the rendering, so we never touch a frame ourselves.
// ponytail: hardcoded font list is Windows-safe; add a bundled .ttf if this ever
// runs on Linux, where "Arial Black" does not exist.
const FONT = 'Arial Black';

const t = (s) => {
  const cs = Math.max(0, Math.round(s * 100));
  const h = Math.floor(cs / 360000);
  const m = Math.floor(cs / 6000) % 60;
  const sec = Math.floor(cs / 100) % 60;
  return `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}.${String(cs % 100).padStart(2, '0')}`;
};

const esc = (s) => s.replace(/[{}]/g, '').replace(/\r?\n/g, ' ').trim();

// ASS colours are &HAABBGGRR.
const header = (w, h) => `[Script Info]
ScriptType: v4.00+
PlayResX: ${w}
PlayResY: ${h}
WrapStyle: 0
ScaledBorderAndShadow: yes

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Word,${FONT},110,&H00FFFFFF,&H00FFFFFF,&H00000000,&H00000000,0,0,0,0,100,100,0,0,1,9,4,5,60,60,60,1
Style: Block,${FONT},78,&H0000E5FF,&H00FFFFFF,&H00000000,&H00000000,0,0,0,0,100,100,0,0,1,7,3,5,110,110,60,1
Style: Outro,${FONT},96,&H00FFFFFF,&H00FFFFFF,&H00000000,&H00000000,0,0,0,0,100,100,0,0,1,9,4,5,80,80,80,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
`;

const line = (style, start, end, text) =>
  `Dialogue: 0,${t(start)},${t(end)},${style},,0,0,0,,${text}\n`;

/** Hold each cue until the next one starts, so captions never blink off mid-sentence. */
const holdTo = (end, next, max = 0.6) =>
  Math.max(end, Math.min(next ?? Infinity, end + max));

/** One word at a time, scale-pop on entry. The TikTok default. */
function wordEvents(words, y) {
  let out = '';
  for (const [i, w] of words.entries()) {
    const end = holdTo(Math.max(w.end, w.start + 0.12), words[i + 1]?.start);
    out += line('Word', w.start, end,
      `{\\pos(540,${y})\\fscx82\\fscy82\\t(0,90,\\fscx100\\fscy100)}${esc(w.text).toUpperCase()}`);
  }
  return out;
}

/** Caption lines with \k karaoke highlight rolling across the words. */
function blockEvents(words, y, { maxWords = 5, maxSecs = 3 } = {}) {
  const groups = [];
  let g = [];
  for (const w of words) {
    if (g.length && (g.length >= maxWords || w.end - g[0].start > maxSecs || /[.!?]$/.test(g.at(-1).raw ?? ''))) {
      groups.push(g);
      g = [];
    }
    g.push(w);
  }
  if (g.length) groups.push(g);

  let out = '';
  for (const [gi, grp] of groups.entries()) {
    const start = grp[0].start;
    const end = holdTo(grp.at(-1).end, groups[gi + 1]?.[0].start);
    let text = `{\\pos(540,${y})}`;
    for (let i = 0; i < grp.length; i++) {
      const stop = i + 1 < grp.length ? grp[i + 1].start : grp[i].end;
      const cs = Math.max(1, Math.round((stop - grp[i].start) * 100));
      text += `{\\k${cs}}${esc(grp[i].text)}${i + 1 < grp.length ? ' ' : ''}`;
    }
    out += line('Block', start, end, text);
  }
  return out;
}

/**
 * @param words  [{ start, end, text }] in seconds, already rebased to 0.
 * @param opts   { mode: 'word'|'block', outro: { text, start, end } | null }
 */
export function buildAss(words, { mode = 'word', outro = null, width = 1080, height = 1920 } = {}) {
  const y = Math.round(height * 0.62);
  let body = mode === 'block' ? blockEvents(words, y) : wordEvents(words, y);
  if (outro?.text) {
    const lines = outro.text.split('\n').map(esc).join('\\N');
    body += line('Outro', outro.start, outro.end,
      `{\\pos(540,${Math.round(height / 2)})\\fad(250,250)}${lines}`);
  }
  return header(width, height) + body;
}
