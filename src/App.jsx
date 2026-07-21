import { useEffect, useMemo, useState } from 'react';

const j = (url, opts) => fetch(url, opts).then(async (r) => {
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(body.error ?? r.statusText);
  return body;
});

const mmss = (s) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;

export default function App() {
  const [topics, setTopics] = useState([]);
  const [voices, setVoices] = useState([]);
  const [topic, setTopic] = useState('');
  const [language, setLanguage] = useState('');
  const [voice, setVoice] = useState('');
  const [text, setText] = useState('');
  const [partSeconds, setPartSeconds] = useState(60);
  const [subtitleMode, setSubtitleMode] = useState('word');
  const [rate, setRate] = useState(10);
  const [outroTemplate, setOutroTemplate] = useState('Part {n}\nin profile');
  const [finalText, setFinalText] = useState('');
  const [job, setJob] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    j('/api/topics').then((t) => { setTopics(t); setTopic((c) => c || t[0]?.name || ''); }).catch(() => {});
    j('/api/voices').then(setVoices).catch((e) => setError(e.message));
  }, []);

  const languages = useMemo(
    () => [...new Set(voices.map((v) => v.language))].sort((a, b) => a.localeCompare(b)),
    [voices]
  );

  // Default to the browser's language once voices land.
  useEffect(() => {
    if (!voices.length || language) return;
    const hit = voices.find((v) => v.locale === navigator.language)
      ?? voices.find((v) => v.locale.startsWith(navigator.language.slice(0, 2)))
      ?? voices.find((v) => v.locale === 'en-US');
    if (hit) setLanguage(hit.language);
  }, [voices, language]);

  const langVoices = useMemo(
    () => voices.filter((v) => v.language === language),
    [voices, language]
  );
  useEffect(() => {
    if (langVoices.length && !langVoices.some((v) => v.id === voice)) setVoice(langVoices[0].id);
  }, [langVoices, voice]);

  // ~2.6 words/second at normal rate is close enough to preview the split.
  const estimate = useMemo(() => {
    const words = text.trim().split(/\s+/).filter(Boolean).length;
    if (!words) return null;
    const secs = (words / 2.6) / (1 + rate / 100);
    return { secs, parts: Math.max(1, Math.ceil(secs / Math.max(10, partSeconds - 2.5))) };
  }, [text, partSeconds, rate]);

  useEffect(() => {
    if (job?.status !== 'running') return;
    const t = setInterval(() => {
      j(`/api/jobs/${job.id}`).then(setJob).catch((e) => setError(e.message));
    }, 1000);
    return () => clearInterval(t);
  }, [job]);

  async function start() {
    setError('');
    try {
      const { id } = await j('/api/render', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text, topic, voice, partSeconds, subtitleMode, outroTemplate, finalText,
          rate: `${rate >= 0 ? '+' : ''}${rate}%`,
        }),
      });
      setJob({ id, status: 'running', progress: 0, step: 'Starting…', parts: [] });
    } catch (e) { setError(e.message); }
  }

  const busy = job?.status === 'running';

  return (
    <div className="app">
      <header>
        <h1>RDStories</h1>
        <p>Paste a story. Get the parts, voiced and captioned.</p>
      </header>

      <section>
        <h2><span>1</span> Background</h2>
        {topics.length === 0 ? (
          <p className="empty">No clips yet. Run <code>npm run clips</code> to fill <code>library/</code>.</p>
        ) : (
          <div className="topics">
            {topics.map((t) => (
              <button key={t.name} className={'topic' + (topic === t.name ? ' on' : '')}
                onClick={() => setTopic(t.name)}>
                <img src={t.thumb} alt="" loading="lazy" />
                <span>{t.name.replace(/-/g, ' ')}</span>
                <small>{t.clips} clip{t.clips === 1 ? '' : 's'}</small>
              </button>
            ))}
          </div>
        )}
      </section>

      <section>
        <h2><span>2</span> Story</h2>
        <textarea rows={10} value={text} placeholder="Paste the Reddit story here…"
          onChange={(e) => setText(e.target.value)} />
        <div className="hint">
          {estimate
            ? `≈ ${mmss(estimate.secs)} of speech → about ${estimate.parts} part${estimate.parts === 1 ? '' : 's'}`
            : ' '}
        </div>
      </section>

      <section>
        <h2><span>3</span> Voice</h2>
        <div className="row">
          <label>Language
            <select value={language} onChange={(e) => setLanguage(e.target.value)}>
              {languages.map((l) => <option key={l} value={l}>{l}</option>)}
            </select>
          </label>
          <label>Voice
            <select value={voice} onChange={(e) => setVoice(e.target.value)}>
              {langVoices.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name} · {v.gender}{v.multilingual ? ' · multilingual' : ''}
                </option>
              ))}
            </select>
          </label>
        </div>
        <label className="slider">
          <span>Speed <b>{rate >= 0 ? '+' : ''}{rate}%</b></span>
          <input type="range" min={-25} max={50} step={5} value={rate}
            onChange={(e) => setRate(+e.target.value)} />
        </label>
      </section>

      <section>
        <h2><span>4</span> Parts &amp; captions</h2>
        <label className="slider">
          <span>Part length <b>{mmss(partSeconds)}</b></span>
          <input type="range" min={15} max={180} step={5} value={partSeconds}
            onChange={(e) => setPartSeconds(+e.target.value)} />
        </label>
        <div className="row">
          <label>Caption style
            <select value={subtitleMode} onChange={(e) => setSubtitleMode(e.target.value)}>
              <option value="word">Word by word (TikTok)</option>
              <option value="block">Karaoke lines</option>
            </select>
          </label>
          <label>End card (<code>{'{n}'}</code> = next part)
            <input value={outroTemplate} onChange={(e) => setOutroTemplate(e.target.value)} />
          </label>
          <label>Last part says
            <input value={finalText} placeholder="(nothing)"
              onChange={(e) => setFinalText(e.target.value)} />
          </label>
        </div>
      </section>

      <button className="go" disabled={busy || !text.trim() || !topic || !voice} onClick={start}>
        {busy ? job.step : 'Make the videos'}
      </button>

      {error && <p className="error">{error}</p>}
      {job?.status === 'error' && <p className="error">{job.error}</p>}

      {job && (
        <section className="results">
          {busy && (
            <div className="bar"><div style={{ width: `${Math.round(job.progress * 100)}%` }} /></div>
          )}
          <div className="parts">
            {job.parts.map((p, i) => (
              <figure key={p.name}>
                <video src={p.url} controls preload="metadata" />
                <figcaption>
                  Part {i + 1} · {mmss(p.duration)}
                  <a href={p.url} download>download</a>
                </figcaption>
              </figure>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
