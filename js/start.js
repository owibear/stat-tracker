// Starts the app. Browsers keep files for about ten minutes, so just after an update a device can hold
// some old files and some new ones, which don't work together. If the app can't start, this fetches
// fresh copies of every file and reloads once. If that doesn't help, it says so instead of staying blank.

const TRIED = 'stat-trax-refetched';
const store = { get: () => { try { return sessionStorage.getItem(TRIED); } catch { return 'yes'; } }, set: (v) => { try { v ? sessionStorage.setItem(TRIED, v) : sessionStorage.removeItem(TRIED); } catch { /* storage is off */ } } };

/** Downloads app.js and everything it imports, replacing the browser's saved copies. */
async function refetch() {
  const seen = new Set();
  const visit = async (url) => {
    if (seen.has(url)) return;
    seen.add(url);
    const res = await fetch(url, { cache: 'reload' });
    if (!res.ok) throw new Error(`${url} is missing (${res.status}).`);
    const text = await res.text();
    if (url.endsWith('.js')) await Promise.all([...text.matchAll(/^import .* from '(\.[^']+)';/gm)].map((m) => visit(new URL(m[1], url).href)));
  };
  await Promise.all([visit(new URL('./app.js', import.meta.url).href), visit(new URL('../css/app.css', import.meta.url).href)]);
}

function explain(error) {
  const box = document.getElementById('app');
  const line = (tag, text, style) => { const el = document.createElement(tag); el.textContent = text; el.style.cssText = style; return el; };
  const again = line('button', 'Try again', 'font:600 16px system-ui;padding:12px 20px;border:0;border-radius:10px;background:#4f9cf9;color:#07101e');
  again.onclick = () => { store.set(''); location.reload(); };
  const wrap = line('div', '', 'max-width:420px;margin:20vh auto 0;padding:0 24px;font:16px/1.5 system-ui;color:#e8edf5');
  wrap.append(line('h1', 'Stat Trax couldn’t start', 'font-size:20px;margin:0 0 8px'),
    line('p', 'If the app was updated in the last few minutes, wait ten minutes and try again. Your saved data isn’t affected.', 'margin:0 0 18px'), again,
    line('p', `Details: ${error?.message || error}`, 'margin:22px 0 0;font-size:13px;color:#94a3b8;overflow-wrap:anywhere'));
  box.replaceChildren(wrap);
}

import('./app.js').then(() => store.set(''), async (error) => {
  console.error(error);
  if (store.get()) return explain(error);
  store.set('yes');
  try { await refetch(); location.reload(); } catch (e) { explain(e); }
});
