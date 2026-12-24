// The receipt part of the transaction form: take or choose a photo, read it, show it, keep it.

import { html, useEffect, useRef, useState } from 'preact';
import { Button, Icon, Modal, useApp } from '../ui.js';

const isTouch = () => matchMedia('(pointer: coarse)').matches;
/** A button that opens the camera (on a phone) or a file window. */
export const PhotoButton = ({ onFile, camera, kind = '', icon = 'camera', children }) => html`<label class=${`btn ${kind}`}><${Icon} name=${icon} size=${15} />${children}<input class="sr" type="file" accept="image/*" capture=${camera && isTouch() ? 'environment' : undefined} onChange=${(e) => { const file = e.target.files[0]; e.target.value = ''; if (file) onFile(file); }} /></label>`;

/**
 * State for one form. `receipt` is null or { url, path?, blob? }: a path is already saved, a blob still has to be.
 * `onRead` gets what was found on a new photo.
 */
export function useReceipt({ path, photo, read, onRead }) {
  const { data, day, actions } = useApp();
  const [receipt, setReceipt] = useState(path ? { path, url: null } : null), [state, setState] = useState(null), turn = useRef(0);
  const take = async (file) => {
    const mine = ++turn.current, still = () => mine === turn.current;
    setState({ busy: true, text: 'Opening the photo…' });
    let ocr, shot;
    try { ocr = await import('../ocr.js'); shot = await ocr.preparePhoto(file); } catch (e) { if (still()) setState({ bad: true, text: e.message || 'That photo couldn’t be opened.' }); return; }
    if (!still()) return;
    setReceipt({ url: shot.url, blob: shot.blob });
    if (!read) return setState(null);
    try {
      setState({ busy: true, text: 'Reading the receipt…' });
      const { parseReceipt, mergeReceipts, isComplete } = await import('../core/receipt.js');
      const known = [...new Set([...data.transactions].sort((a, b) => (a.txn_date < b.txn_date ? 1 : -1)).map((t) => t.merchant).filter(Boolean))].slice(0, 400);
      const look = async (layout, what) => parseReceipt(await ocr.readText(shot.source, (p) => still() && setState({ busy: true, text: `${what}… ${Math.round(p * 100)}%` }), layout), { now: day, known });
      let found = await look('6', 'Reading the receipt');
      if (still() && !isComplete(found)) found = mergeReceipts(found, await look('4', 'Taking a second look'));
      if (!still()) return;
      const names = [found.merchant && 'store', found.date && 'date', found.cents && 'total'].filter(Boolean);
      const missing = ['store', 'date', 'total'].filter((x) => !names.includes(x)), list = (l) => l.join(' and ').replace(' and ', l.length > 2 ? ', ' : ' and ');
      setState(!names.length ? { bad: true, text: 'Nothing readable was found. Fill in the details, or try a flatter, brighter photo.' } : { text: `Found the ${list(names)}. ${missing.length ? `Fill in the ${list(missing)}, and check` : 'Check'} everything before you save.${found.cents && !found.totalSure ? ' No line marked “total” was found, so look closely at the amount.' : ''}${found.date && !found.dateSure ? ' The day and month could be the other way around.' : ''}` });
      onRead(found);
    } catch (e) { console.error(e); if (still()) setState({ bad: true, text: 'This photo couldn’t be read here. It will still be saved with the transaction, so just fill in the details.' }); }
  };
  useEffect(() => { if (photo) take(photo); return () => { turn.current++; }; }, []);
  useEffect(() => {
    if (!path) return;
    let on = true;
    (async () => { const { toDataUrl } = await import('../ocr.js'); return toDataUrl(await actions.getPhoto(path)); })().then((url) => on && setReceipt((r) => (r?.path === path ? { ...r, url } : r))).catch((e) => on && setState({ bad: true, text: `The receipt photo couldn’t be loaded. ${e.message}` }));
    return () => { on = false; };
  }, []);
  return { receipt, state, take, clear: () => { turn.current++; setReceipt(null); setState(null); } };
}

export function ReceiptField({ r, read }) {
  const [full, setFull] = useState(false), { receipt, state } = r, touch = isTouch();
  return html`<div class="receipt full">${receipt ? html`<button type="button" class="thumb" aria-label="View receipt" disabled=${!receipt.url} onClick=${() => setFull(true)}>${receipt.url ? html`<img src=${receipt.url} alt="" />` : html`<${Icon} name="camera" />`}</button>` : null}
    <div class="grow">${state ? html`<p class="small" role="status" style=${state.bad ? 'color:var(--amber-text)' : ''}>${state.text}</p>` : receipt ? html`<p class="small muted">Receipt photo</p>` : null}
      <div class="row wrap">${receipt ? html`<button type="button" class="link small" onClick=${r.clear}>Remove photo</button>` : !state?.busy && html`<${PhotoButton} camera onFile=${r.take}>${touch ? (read ? 'Scan receipt' : 'Take photo') : read ? 'Read a receipt photo' : 'Add a receipt photo'}<//>${touch && html`<${PhotoButton} kind="ghost" icon="upload" onFile=${r.take}>Choose photo<//>`}`}</div></div>
    ${full && html`<${Modal} title="Receipt" onClose=${() => setFull(false)}><div class="content"><img class="receipt-full" src=${receipt.url} alt="Receipt photo" /></div><footer><${Button} onClick=${() => setFull(false)}>Close<//></footer><//>`}</div>`;
}
