// Runs the text reader (Tesseract, open source) away from the page so typing stays smooth. The photo is read here, on
// this device, and goes nowhere. Both files are pinned to one version and refused if a single byte differs.

const FILES = [
  ['https://cdn.jsdelivr.net/npm/tesseract.js-core@7.0.0/tesseract-core-simd-lstm.wasm.js', 'sha256-xYtGpMeWwLivzPd1kdW4dbaJa0XUArvOjKpvU2JEezg='],
  ['https://cdn.jsdelivr.net/npm/tesseract.js@7.0.0/dist/worker.min.js', 'sha256-V2t99+M5PhN+UYSTV8mttT/nrBu2m/oGzz1hUg8YLG0='],
];
self.addEventListener('message', async ({ data }) => {
  if (!data.start) return; // everything else is answered by the reader itself, once it has loaded
  try {
    // Checking the bytes first also leaves them in the browser's cache, where importScripts picks them up.
    await Promise.all(FILES.map(async ([url, integrity]) => { const r = await fetch(url, { integrity }); if (!r.ok) throw new Error(`${r.status}`); await r.arrayBuffer(); }));
    self.importScripts(FILES[1][0]);
    self.postMessage({ jobId: data.jobId, status: 'resolve', data: FILES[0][0] });
  } catch (e) { self.postMessage({ jobId: data.jobId, status: 'reject', data: String(e) }); }
});
