import './styles/tokens.css';
import './styles/layout.css';
import { Store } from './lib/store.js';
import { CharCNN } from './lib/charcnn.js';
import { Session } from './lib/session.js';
import { S, $, esc, card } from './ui/shared.js';
import { homeHtml } from './screens/home.js';
import { authHtml, wireAuth } from './screens/auth.js';
import { guideHtml, wireGuide, setWizard, loadDemoHand, showResult, showQa } from './screens/guide.js';
import { writeHtml, wireWrite, kickWritePreview } from './screens/write.js';
import {
  refreshPacks, renderPackList, renderPackSelect, wireHands, onHandSelect, onNeedAuth, activePack,
  builtinPacks, allPacks,
} from './screens/hands.js';

CharCNN.load(['/charcnn.json', 'charcnn.json']).catch(function (err) {
  console.warn('[CharCNN]', err && err.message ? err.message : err);
});

const root = document.getElementById('app');
const THEME_KEY = 'inkcadence-theme';

function readTheme() {
  return document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
}

function applyTheme(theme, persist) {
  document.documentElement.setAttribute('data-theme', theme);
  if (persist) {
    try { localStorage.setItem(THEME_KEY, theme); } catch { /* private mode */ }
  }
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', theme === 'dark' ? '#14110e' : '#f4efe6');
}

function initTheme() {
  let saved = null;
  try { saved = localStorage.getItem(THEME_KEY); } catch { /* private mode */ }
  const theme = saved || (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
  applyTheme(theme, false);
}

function themeToggleHtml() {
  const dark = readTheme() === 'dark';
  return `<button type="button" class="btn-ghost theme-toggle" id="themeToggle" aria-pressed="${dark}" aria-label="Switch color theme">${dark ? 'Light theme' : 'Dark theme'}</button>`;
}

function wireThemeToggle() {
  const btn = $('#themeToggle');
  if (!btn) return;
  btn.onclick = () => {
    const next = readTheme() === 'dark' ? 'light' : 'dark';
    applyTheme(next, true);
    btn.textContent = next === 'dark' ? 'Light theme' : 'Dark theme';
    btn.setAttribute('aria-pressed', String(next === 'dark'));
  };
}

function brandSvg() {
  return `<svg class="mark" width="36" height="36" viewBox="0 0 128 128" aria-hidden="true">
    <path fill="none" stroke="currentColor" stroke-width="13" stroke-linecap="round" stroke-linejoin="round"
      d="M14 96 C26 96 28 32 44 32 C60 32 58 104 74 104 C90 104 92 40 112 40"/>
  </svg>`;
}

function refreshSessionChrome() {
  const session = Session.current();
  const label = $('#sessionLabel');
  const signOut = $('#btnSignOut');
  const signIn = $('#btnOpenAuth');
  if (label) {
    label.textContent = session ? ('Signed in · ' + session.name) : 'Guest · ready styles';
  }
  if (signOut) signOut.hidden = !session;
  if (signIn) signIn.hidden = !!session;
}

function showScreen(name) {
  const home = $('#home');
  const train = $('#tabTrain');
  const write = $('#tabWrite');
  const auth = $('#tabAuth');
  if (home) home.hidden = name !== 'home';
  if (train) train.hidden = name !== 'train';
  if (write) write.hidden = name !== 'write';
  if (auth) auth.hidden = name !== 'auth';
  document.querySelectorAll('.tabs button').forEach((b) => {
    b.classList.toggle('on', b.dataset.tab === name);
  });
  if (name === 'write') {
    renderPackSelect();
    kickWritePreview();
  }
}

async function ensureDemoHand() {
  if (S.packs.some((p) => p.id === 'pk_demo')) return true;
  try {
    await loadDemoHand();
    await refreshPacks();
    return true;
  } catch (_) {
    return false;
  }
}

function requireSignIn(thenTrain) {
  if (Session.isSignedIn()) {
    if (thenTrain) startGuide();
    return true;
  }
  showScreen('auth');
  card($('#authMsg'), 'Sign in on this device to upload your pages and write in your own handwriting.');
  return false;
}

function startGuide() {
  if (!Session.isSignedIn()) {
    requireSignIn(false);
    return;
  }
  S.activeId = null;
  S.draftPack = null;
  S.refImages = [];
  S.sheetSrc = null;
  S.sheetReads = [];
  const name = $('#packName');
  if (name) name.value = '';
  const attest = $('#attest');
  if (attest) attest.checked = false;
  const thumbs = $('#thumbsRef');
  if (thumbs) thumbs.innerHTML = '';
  setWizard(1);
  showScreen('train');
}

function openGuestWrite() {
  const styles = builtinPacks();
  if (!S.activeId || !allPacks().some((p) => p.id === S.activeId)) {
    S.activeId = styles[0]?.id || allPacks()[0]?.id || null;
  }
  if (!S.activeId || (!activePack()?.builtin && activePack()?.id !== 'pk_demo')) {
    S.activeId = styles[0]?.id || S.activeId;
  }
  renderPackList();
  renderPackSelect();
  showScreen('write');
  card($('#writeMsg'), 'Pick a ready style and type. The page updates as you go.');
}

initTheme();

async function renderApp() {
  await refreshPacks();
  await ensureDemoHand();
  if (!S.activeId) {
    const firstStyle = builtinPacks()[0];
    const demo = S.packs.find((p) => p.id === 'pk_demo');
    S.activeId = firstStyle?.id || demo?.id || null;
  }
  const canSave = Store.persistent();
  root.innerHTML = `
  <div class="app-shell">
    <aside class="sidebar" aria-label="Hands">
      <div class="sidebar-brand">
        ${brandSvg()}
        <div>
          <span class="brand-name">Inkcadence</span>
          <span class="brand-tag">your hand, on every page</span>
        </div>
      </div>
      <p class="session-label" id="sessionLabel">Guest · ready styles</p>
      ${canSave ? '' : '<p class="save-notice" id="saveNotice">Hands can\'t be saved in this browser. This session keeps them in memory until you close the tab.</p>'}
      <div class="sidebar-section">
        <div class="sidebar-section-head">
          <h3>Styles &amp; hands</h3>
          <span class="pack-count" id="packCount">0</span>
        </div>
        <ul class="plist" id="packList"></ul>
      </div>
      <div class="sidebar-actions">
        <button class="btn-new" id="btnNewPack" type="button">Make my handwriting</button>
        <button class="btn-ghost" id="btnReviewLetters" type="button">Review letters</button>
        <button class="btn-ghost" id="btnAddPages" type="button">Add pages</button>
        <button class="btn-ghost" id="btnImportHand" type="button">Import .inkpack</button>
        <button class="btn-ghost" id="btnExportHand" type="button">Export hand</button>
        <button class="btn-ghost" id="btnOpenAuth" type="button">Sign in</button>
        <button class="btn-ghost" id="btnSignOut" type="button" hidden>Sign out</button>
        <input id="fileAddPages" type="file" accept="image/*" multiple hidden>
        <input id="fileImportHand" type="file" accept=".inkpack,text/plain,application/json" hidden>
        ${themeToggleHtml()}
      </div>
    </aside>
    <main class="workspace">
      <div class="tabs">
        <button type="button" data-tab="home" class="on">Home</button>
        <button type="button" data-tab="train">Make a hand</button>
        <button type="button" data-tab="write">Write</button>
      </div>
      ${homeHtml()}
      ${authHtml()}
      <section id="tabTrain" hidden>${guideHtml()}</section>
      <section id="tabWrite" hidden>${writeHtml()}</section>
    </main>
  </div>`;
  document.querySelectorAll('.tabs button').forEach((b) => {
    b.onclick = () => {
      if (b.dataset.tab === 'train') {
        requireSignIn(true);
        return;
      }
      showScreen(b.dataset.tab);
    };
  });
  $('#btnNewPack').onclick = () => requireSignIn(true);
  $('#btnGuestWrite').onclick = openGuestWrite;
  $('#btnOwnHand').onclick = () => requireSignIn(true);
  $('#btnOpenAuth').onclick = () => showScreen('auth');
  $('#btnSignOut').onclick = async () => {
    Session.signOut();
    S.writeHydratedId = null;
    await refreshPacks();
    refreshSessionChrome();
    renderPackList();
    renderPackSelect();
    card($('#homeMsg'), 'Signed out. Ready styles still work without sign-in.');
    showScreen('home');
  };
  wireAuth({
    onSignedIn: () => {
      refreshSessionChrome();
      renderPackList();
      renderPackSelect();
      startGuide();
    },
    onCancel: () => showScreen('home'),
  });
  $('#btnReviewLetters').onclick = async () => {
    const pack = activePack();
    if (!pack || pack.builtin) {
      card($('#homeMsg'), 'Pick one of your own hands to review letters.', 'bad');
      return;
    }
    if (!Session.isSignedIn()) {
      requireSignIn(false);
      return;
    }
    S.draftPack = pack;
    showScreen('train');
    setWizard(5);
    showQa(pack);
    showResult(pack);
    card($('#buildMsg'), 'Fix letters here. Changes save on this device.');
  };
  onHandSelect(() => showScreen('write'));
  onNeedAuth(() => requireSignIn(false));
  wireHands();
  wireGuide(showScreen);
  wireWrite();
  wireThemeToggle();
  refreshSessionChrome();
  renderPackList();
  renderPackSelect();
}

async function router() {
  await Store.ready;
  return renderApp();
}

window.addEventListener('hashchange', () => { router().catch(console.error); });
Store.ready.then(() => router()).catch((err) => {
  root.innerHTML = `<div class="auth-shell"><div class="panel err">Failed to start: ${esc(err.message)}</div></div>`;
});
