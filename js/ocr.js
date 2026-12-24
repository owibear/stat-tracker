// Turns a receipt photo into text on this device, and into a small copy to keep. Loaded only when a photo is chosen.

const LETTERS = ['https://cdn.jsdelivr.net/npm/@tesseract.js-data/eng@1.0.0/4.0.0_best_int/eng.traineddata.gz', 'sha256-RbTLNGckrBd08cNvQvGCuIe82yjr5j5v/5CsQfP8/5E='];

/* ---------- The photo ---------- */

export const toDataUrl = (blob) => new Promise((resolve, reject) => { const r = new FileReader(); r.onload = () => resolve(r.result); r.onerror = () => reject(new Error('That file couldn’t be opened.')); r.readAsDataURL(blob); });
const toBlob = (canvas, type, quality) => new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('That photo couldn’t be prepared.'))), type, quality));
function draw(source, w, h) {
  const c = Object.assign(document.createElement('canvas'), { width: Math.max(1, Math.round(w)), height: Math.max(1, Math.round(h)) }), g = c.getContext('2d', { willReadFrequently: true });
  g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
  g.imageSmoothingQuality = 'high';
  g.drawImage(source, 0, 0, c.width, c.height);
  return c;
}

/**
 * Finds what lies around the paper, on a coarse grid: starting from the brightest spot near the middle, the paper goes on
 * until the brightness drops suddenly. Returns null when no clear edge is found, such as on a white table.
 */
function outside(canvas) {
  const W = 72, H = Math.max(24, Math.round((canvas.height / canvas.width) * W)), d = draw(canvas, W, H).getContext('2d').getImageData(0, 0, W, H).data;
  const lum = Float32Array.from({ length: W * H }, (_, i) => Math.max(1, d[i * 4] * 0.3 + d[i * 4 + 1] * 0.59 + d[i * 4 + 2] * 0.11));
  const near = (i) => [i % W > 0 ? i - 1 : -1, i % W < W - 1 ? i + 1 : -1, i - W, i + W].filter((j) => j >= 0 && j < W * H);
  const spread = (starts, enters) => { const seen = new Uint8Array(W * H), todo = [...starts]; todo.forEach((i) => { seen[i] = 1; }); for (let n = 0; n < todo.length; n++) for (const j of near(todo[n])) if (!seen[j] && enters(j, todo[n])) { seen[j] = 1; todo.push(j); } return seen; };
  let start = -1;
  for (let y = Math.floor(H / 3); y < (H * 2) / 3; y++) for (let x = Math.floor(W / 3); x < (W * 2) / 3; x++) if (start < 0 || lum[y * W + x] > lum[start]) start = y * W + x;
  // Shade creeps in slowly across a sheet, so the expected brightness may fall a little with each step, but not at once.
  const level = lum.slice(), border = [], paper = spread([start], (j, i) => { if (lum[j] < level[i] * 0.72) return false; level[j] = Math.max(lum[j], level[i] * 0.98); return true; });
  if (paper.reduce((s, v) => s + v, 0) < W * H * 0.12) return null;
  for (let i = 0; i < W * H; i++) if (!paper[i] && (i < W || i >= W * (H - 1) || i % W === 0 || i % W === W - 1)) border.push(i);
  const edge = spread(border, (j) => !paper[j]), out = edge.map((v, i) => (v || near(i).some((j) => edge[j]) ? 1 : 0)); // one step further, to lose the rim
  return (x, y) => out[Math.min(H - 1, Math.floor((y / canvas.height) * H)) * W + Math.min(W - 1, Math.floor((x / canvas.width) * W))] === 1;
}

/** Evens out shadows and creases by comparing each point with the brightness around it, and blanks what isn't the paper. */
function flatten(canvas) {
  const off = outside(canvas);
  const { width: w, height: h } = canvas, g = canvas.getContext('2d'), img = g.getImageData(0, 0, w, h), px = img.data;
  const around = draw(draw(canvas, Math.max(8, w / 40), Math.max(8, h / 40)), w, h).getContext('2d').getImageData(0, 0, w, h).data;
  const grey = (d, i) => d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11;
  for (let i = 0, n = 0; i < px.length; i += 4, n++) { const v = off?.(n % w, Math.floor(n / w)) ? 255 : Math.max(0, Math.min(255, (grey(px, i) / Math.max(24, grey(around, i))) * 330 - 90)); px[i] = px[i + 1] = px[i + 2] = v; }
  g.putImageData(img, 0, 0);
  return canvas;
}

/** @returns {Promise<{ url: string, blob: Blob, source: HTMLImageElement }>} `blob` is the small copy that gets saved. */
export async function preparePhoto(file) {
  const img = new Image();
  img.src = await toDataUrl(file);
  try { await img.decode(); } catch { throw new Error('That file isn’t a photo this browser can open.'); }
  const long = Math.max(img.naturalWidth, img.naturalHeight), k = Math.min(1, 1700 / long);
  const blob = await toBlob(draw(img, img.naturalWidth * k, img.naturalHeight * k), 'image/jpeg', 0.72);
  return { blob, url: await toDataUrl(blob), source: img };
}

/* ---------- The reader ---------- */

let engine = null, idle = 0, n = 0;
function open() {
  const worker = new Worker(new URL('./ocr-worker.js', import.meta.url)), waiting = new Map(), e = { worker, onProgress: () => {} };
  const settle = (id, how, value) => { const w = waiting.get(id); waiting.delete(id); w?.[how](value); };
  worker.onmessage = ({ data }) => { if (data.status === 'progress') { if (data.data?.status === 'recognizing text') e.onProgress(data.data.progress); } else settle(data.jobId, data.status, data.status === 'reject' ? new Error(String(data.data)) : data.data); };
  worker.onerror = (x) => { x.preventDefault?.(); for (const id of [...waiting.keys()]) settle(id, 'reject', new Error(x.message || 'The reader stopped.')); };
  const post = (message, transfer = []) => new Promise((resolve, reject) => { const jobId = `job${++n}`; waiting.set(jobId, { resolve, reject }); worker.postMessage({ workerId: 'reader', jobId, ...message }, transfer); });
  e.ask = (action, payload, transfer) => post({ action, payload }, transfer);
  e.close = () => { worker.terminate(); for (const id of [...waiting.keys()]) settle(id, 'reject', new Error('The reader was closed.')); if (engine === e) engine = null; };
  e.ready = (async () => {
    const letters = fetch(LETTERS[0], { integrity: LETTERS[1] }).then((r) => { if (!r.ok) throw new Error(`${r.status}`); return r.arrayBuffer(); });
    const [corePath, data] = await Promise.all([post({ start: true }), letters]);
    await e.ask('load', { options: { lstmOnly: true, corePath, logging: false } });
    const code = new Uint8Array(data);
    await e.ask('loadLanguage', { langs: [{ code: 'eng', data: code }], options: { cacheMethod: 'none', gzip: true, lstmOnly: true } }, [code.buffer]);
    await e.ask('initialize', { langs: 'eng', oem: 1, config: {} });
    await e.ask('setParameters', { params: { preserve_interword_spaces: '1', user_defined_dpi: '300' } });
  })();
  return e;
}

/**
 * Reads the text in a photo from preparePhoto. `layout` is how the reader splits the page: 6 is one block, 4 is columns.
 * Rejects if this device can't run the reader or it takes over two minutes.
 */
export async function readText(source, onProgress = () => {}, layout = '6') {
  clearTimeout(idle);
  engine ||= open();
  const e = engine, long = Math.max(source.naturalWidth, source.naturalHeight), k = Math.min(long < 1400 ? 1600 / long : 1, 2400 / long);
  e.onProgress = onProgress;
  const limit = setTimeout(() => e.close(), 120000);
  try {
    const [png] = await Promise.all([toBlob(flatten(draw(source, source.naturalWidth * k, source.naturalHeight * k)), 'image/png').then((b) => b.arrayBuffer()), e.ready]);
    await e.ask('setParameters', { params: { tessedit_pageseg_mode: layout } });
    const image = new Uint8Array(png);
    const { text } = await e.ask('recognize', { image, options: { rotateAuto: true }, output: { text: true } }, [image.buffer]);
    idle = setTimeout(() => e.close(), 60000); // frees the memory once you've stopped scanning
    return text || '';
  } catch (error) { e.close(); throw error; } finally { clearTimeout(limit); }
}
