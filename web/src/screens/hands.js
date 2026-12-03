import { Store } from '../lib/store.js';
import { Imaging } from '../lib/imaging.js';
import { CharCNN } from '../lib/charcnn.js';
import { Harvest } from '../lib/harvest.js';
import { PackShare } from '../lib/packshare.js';
import { Presets } from '../lib/presets.js';
import { Session } from '../lib/session.js';
import { S, $, esc, card } from '../ui/shared.js';
import { analyzeCanvases } from '../ui/analyse.js';

let onSelect = function () {};
let onNeedSignIn = null;

export function onHandSelect(fn) {
  onSelect = fn;
}

export function onNeedAuth(fn) {
  onNeedSignIn = fn;
}

export function builtinPacks() {
  return Presets.list();
}

function isGuestStyle(p) {
  return !!(p && (p.builtin || p.id === 'pk_demo' || p.readOnly));
}

/* Custom hands stay on this device, but only a signed-in person sees or writes with them. */
export function visibleUserPacks() {
  const mine = S.packs || [];
  return Session.isSignedIn() ? mine : mine.filter(isGuestStyle);
}

export function allPacks() {
  return builtinPacks().concat(visibleUserPacks());
}

export async function refreshPacks() {
  S.packs = (await Store.hands()) || [];
  S.writeHydratedId = null;
  const all = allPacks();
  if (!S.activeId && all.length) S.activeId = all[0].id;
  if (!all.some((p) => p.id === S.activeId)) S.activeId = all[0]?.id || null;
}

export function activePack() {
  return allPacks().find((p) => p.id === S.activeId) || null;
}

function appendPackRow(ul, p) {
  const li = document.createElement('li');
  li.className = p.id === S.activeId ? 'active' : '';
  li.title = p.description || p.name;
  li.setAttribute('tabindex', '0');
  li.setAttribute('role', 'button');
  li.setAttribute('aria-pressed', p.id === S.activeId ? 'true' : 'false');
  const glyphs = (p.glyphs && p.glyphs.length) || 0;
  const pens = (p.penColours && p.penColours.length) || 0;
  const guest = isGuestStyle(p);
  const meta = p.builtin
    ? ('Ready style' + (p.quality === 'best' ? ' · neat' : ''))
    : (p.id === 'pk_demo' || p.readOnly)
      ? 'Demo · try without setup'
      : (glyphs ? `${glyphs} letters${pens ? ' · ' + pens + ' ink' : ''}` : 'Hand');
  li.innerHTML = `<span class="dot" style="background:${esc((p.penColours && p.penColours[0]) || '#2f6fed')}"></span>
      <div style="flex:1;min-width:0"><span class="pname">${esc(p.name)}</span><span class="pmeta">${esc(meta)}</span></div>`;
  const actions = document.createElement('div');
  actions.className = 'pack-actions';
  if (!guest) {
    const rename = document.createElement('button');
    rename.className = 'pack-act';
    rename.type = 'button';
    rename.setAttribute('aria-label', 'Rename ' + p.name);
    rename.textContent = '✎';
    rename.onclick = (ev) => {
      ev.stopPropagation();
      const next = prompt('Rename this hand', p.name);
      if (!next || !next.trim() || next.trim() === p.name) return;
      p.name = next.trim().slice(0, 120);
      Store.saveHand(p).then(() => {
        renderPackList();
        renderPackSelect();
      });
    };
    actions.appendChild(rename);
    const del = document.createElement('button');
    del.className = 'pack-del';
    del.type = 'button';
    del.setAttribute('aria-label', 'Delete ' + p.name);
    del.textContent = '×';
    del.onclick = (ev) => {
      ev.stopPropagation();
      if (!confirm('Delete "' + p.name + '"?')) return;
      Store.deleteHand(p.id).then((list) => {
        S.packs = list;
        if (S.activeId === p.id) S.activeId = allPacks()[0]?.id || null;
        renderPackList();
        renderPackSelect();
      });
    };
    actions.appendChild(del);
  }
  if (!p.builtin) {
    const exp = document.createElement('button');
    exp.className = 'pack-act';
    exp.type = 'button';
    exp.setAttribute('aria-label', 'Export ' + p.name);
    exp.textContent = '⇪';
    exp.onclick = (ev) => {
      ev.stopPropagation();
      PackShare.exportPackFile(p);
    };
    actions.appendChild(exp);
  }
  li.appendChild(actions);
  const select = () => {
    S.activeId = p.id;
    renderPackList();
    renderPackSelect();
    onSelect(p);
  };
  li.onclick = select;
  li.onkeydown = (ev) => {
    if (ev.key === 'Enter' || ev.key === ' ') {
      ev.preventDefault();
      select();
    }
  };
  ul.appendChild(li);
}

export function renderPackList() {
  const ul = $('#packList');
  if (!ul) return;
  const builtins = builtinPacks();
  const mine = visibleUserPacks();
  const count = $('#packCount');
  if (count) count.textContent = String(builtins.length + mine.length);
  ul.innerHTML = '';
  if (!builtins.length && !mine.length) {
    ul.innerHTML = '<li class="empty">No hands yet.</li>';
    return;
  }
  if (builtins.length) {
    const head = document.createElement('li');
    head.className = 'plist-label';
    head.textContent = 'Ready styles';
    ul.appendChild(head);
    builtins.forEach((p) => appendPackRow(ul, p));
  }
  if (mine.length) {
    const head = document.createElement('li');
    head.className = 'plist-label';
    head.textContent = 'My hands';
    ul.appendChild(head);
    mine.forEach((p) => appendPackRow(ul, p));
  }
}

export function renderPackSelect() {
  const sel = $('#wPack');
  if (!sel) return;
  sel.innerHTML = '';
  const builtins = builtinPacks();
  const mine = visibleUserPacks();
  if (!builtins.length && !mine.length) {
    sel.innerHTML = '<option value="">— no style yet —</option>';
    return;
  }
  if (builtins.length) {
    const og = document.createElement('optgroup');
    og.label = 'Ready styles';
    builtins.forEach((p) => {
      const o = document.createElement('option');
      o.value = p.id;
      o.textContent = p.name + (p.quality === 'best' ? ' ★' : '');
      if (p.id === S.activeId) o.selected = true;
      og.appendChild(o);
    });
    sel.appendChild(og);
  }
  if (mine.length) {
    const og = document.createElement('optgroup');
    og.label = 'My hands';
    mine.forEach((p) => {
      const o = document.createElement('option');
      o.value = p.id;
      o.textContent = p.name;
      if (p.id === S.activeId) o.selected = true;
      og.appendChild(o);
    });
    sel.appendChild(og);
  }
  syncPenSwatches();
}

export function syncPenSwatches() {
  const box = $('#wColor');
  if (!box) return;
  box.innerHTML = '';
  const p = activePack();
  const colours = p?.penColours?.length ? p.penColours : ['#1b2a4a', '#123a8c', '#111111'];
  S.pen = colours[0];
  colours.forEach((hex, i) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.style.background = hex;
    b.setAttribute('aria-label', hex);
    if (i === 0) b.className = 'on';
    b.onclick = () => {
      S.pen = hex;
      [...box.children].forEach((c) => { c.className = ''; });
      b.className = 'on';
    };
    box.appendChild(b);
  });
}

export function wireHands() {
  const addPages = $('#btnAddPages');
  const addPagesInput = $('#fileAddPages');
  const importBtn = $('#btnImportHand');
  const importInput = $('#fileImportHand');
  const exportBtn = $('#btnExportHand');

  if (exportBtn) {
    exportBtn.onclick = () => {
      const hand = activePack();
      if (!hand) {
        card($('#homeMsg') || $('#writeMsg'), 'Pick a hand to export.', 'bad');
        return;
      }
      PackShare.exportPackFile(hand);
    };
  }

  if (importBtn && importInput) {
    importBtn.onclick = () => {
      if (!Session.isSignedIn()) {
        if (onNeedSignIn) onNeedSignIn();
        else card($('#homeMsg') || $('#writeMsg'), 'Sign in to import a hand.', 'bad');
        return;
      }
      importInput.click();
    };
    importInput.onchange = async () => {
      const file = (importInput.files || [])[0];
      importInput.value = '';
      if (!file) return;
      const host = $('#homeMsg') || $('#writeMsg') || $('#buildMsg');
      try {
        const text = await PackShare.readFileAsText(file);
        const pack = PackShare.decodeShare(text);
        await Store.saveHand(pack);
        await refreshPacks();
        S.activeId = pack.id;
        renderPackList();
        renderPackSelect();
        S.writeHydratedId = null;
        card(host, 'Imported “' + esc(pack.name) + '”. Open Write to use it.');
        onSelect(pack);
      } catch (err) {
        card(host, 'That .inkpack could not be read. Export a hand from Inkcadence and try again.', 'bad');
      }
    };
  }

  if (!addPages || !addPagesInput) return;
  addPages.onclick = () => {
    if (!Session.isSignedIn()) {
      if (onNeedSignIn) onNeedSignIn();
      else card($('#homeMsg') || $('#buildMsg'), 'Sign in to add pages to your hand.', 'bad');
      return;
    }
    if (!activePack() || isGuestStyle(activePack())) {
      card($('#homeMsg') || $('#buildMsg'), 'Save your own hand first. Then add more of its pages here.');
      return;
    }
    addPagesInput.click();
  };
  addPagesInput.onchange = async () => {
    const files = [...(addPagesInput.files || [])].slice(0, 8);
    addPagesInput.value = '';
    const hand = activePack();
    if (!hand || !files.length) return;
    const host = $('#buildMsg') || $('#homeMsg');
    card(host, 'Reading the new pages…');
    try {
      const cans = (await Promise.all(files.map((f) => Imaging.loadImageFile(f).catch(() => null)))).filter(Boolean);
      if (!cans.length) {
        card(host, 'Those photos could not be read. Try a JPG or PNG, taken in better light.', 'bad');
        return;
      }
      const analyses = await analyzeCanvases(cans);
      const stats = Imaging.mergeAnalyses(analyses);
      delete stats.thumbs;
      if (CharCNN.load && !CharCNN.isReady()) {
        try { await CharCNN.load(['/charcnn.json', 'charcnn.json']); } catch (_) { /* labels may be empty */ }
      }
      const harvested = await Harvest.harvestFromPagesAsync(cans, { examples: hand.examples || [] });
      const report = Harvest.addToHand(hand, harvested, stats);
      await Store.saveHand(hand);
      await refreshPacks();
      S.writeHydratedId = null;
      renderPackList();
      renderPackSelect();
      const pages = cans.length === 1 ? '1 page' : cans.length + ' pages';
      card(host, 'Added ' + pages + '. Coverage ' + report.coverageBefore + '% to ' + report.coverageAfter + '%. Variants per letter ' + report.variantsBefore + ' to ' + report.variantsAfter + '. Confidence ' + report.confidenceBefore + ' to ' + report.confidenceAfter + '.');
    } catch (err) {
      card(host, 'Those pages could not be added. Photograph them again, with the writing filling the frame.', 'bad');
    }
  };
}
