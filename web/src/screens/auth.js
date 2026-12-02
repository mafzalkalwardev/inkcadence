import { Session } from '../lib/session.js';
import { $, card, esc } from '../ui/shared.js';

export function authHtml() {
  return `
  <section id="tabAuth" class="panel rise auth-panel" hidden>
    <p class="tag">Your handwriting</p>
    <h2 class="brand">Sign in on this device</h2>
    <p class="muted">Accounts stay in this browser only — nothing is sent to a server. Sign in to upload your pages and write in your own hand.</p>
    <div class="field"><label for="authName">Name</label><input id="authName" type="text" autocomplete="name" placeholder="Optional for sign-in"></div>
    <div class="field"><label for="authEmail">Email</label><input id="authEmail" type="email" autocomplete="username" required></div>
    <div class="field"><label for="authPass">Password</label><input id="authPass" type="password" autocomplete="current-password" required minlength="6"></div>
    <div class="row step-actions">
      <button type="button" id="btnSignIn">Sign in</button>
      <button type="button" class="ghost" id="btnSignUp">Create sign-in</button>
      <button type="button" class="ghost" id="btnAuthCancel">Back</button>
    </div>
    <div id="authMsg" aria-live="polite"></div>
  </section>`;
}

export function wireAuth({ onSignedIn, onCancel }) {
  const run = async (mode) => {
    const email = $('#authEmail')?.value || '';
    const password = $('#authPass')?.value || '';
    const name = $('#authName')?.value || '';
    const host = $('#authMsg');
    try {
      const session = mode === 'up'
        ? await Session.signUp({ name, email, password })
        : await Session.signIn({ email, password });
      card(host, 'Signed in as ' + esc(session.name) + '.');
      if (onSignedIn) onSignedIn(session);
    } catch (err) {
      card(host, err.message || 'Sign-in failed.', 'bad');
    }
  };
  $('#btnSignIn').onclick = () => run('in');
  $('#btnSignUp').onclick = () => run('up');
  $('#btnAuthCancel').onclick = () => {
    if (onCancel) onCancel();
  };
}
