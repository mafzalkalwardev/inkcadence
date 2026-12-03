/* session.js — device-local sign-in for the custom-hand path.
   No network: accounts stay in localStorage on this browser only. */
'use strict';

const USERS_KEY = 'inkcadence-users-v1';
const SESSION_KEY = 'inkcadence-session-v1';

function storage() {
  try {
    return window.localStorage;
  } catch (_) {
    return null;
  }
}

function readUsers() {
  const store = storage();
  if (!store) return [];
  try {
    const raw = store.getItem(USERS_KEY);
    const list = raw ? JSON.parse(raw) : [];
    return Array.isArray(list) ? list : [];
  } catch (_) {
    return [];
  }
}

function writeUsers(list) {
  const store = storage();
  if (!store) throw new Error('This browser will not save a sign-in.');
  store.setItem(USERS_KEY, JSON.stringify(list));
}

function normalizeEmail(email) {
  return String(email || '').trim().toLowerCase();
}

async function hashPassword(password, salt) {
  const enc = new TextEncoder();
  const data = enc.encode(String(salt) + '\n' + String(password));
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const digest = await crypto.subtle.digest('SHA-256', data);
    return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, '0')).join('');
  }
  /* Fallback for older test hosts without SubtleCrypto. */
  let h = 2166136261;
  for (let i = 0; i < data.length; i++) {
    h ^= data[i];
    h = Math.imul(h, 16777619);
  }
  return 'x' + (h >>> 0).toString(16);
}

function current() {
  const store = storage();
  if (!store) return null;
  try {
    const raw = store.getItem(SESSION_KEY);
    if (!raw) return null;
    const s = JSON.parse(raw);
    if (!s || !s.email) return null;
    return { email: s.email, name: s.name || s.email };
  } catch (_) {
    return null;
  }
}

function setSession(user) {
  const store = storage();
  if (!store) throw new Error('This browser will not save a sign-in.');
  store.setItem(SESSION_KEY, JSON.stringify({
    email: user.email,
    name: user.name || user.email,
    at: Date.now(),
  }));
}

function signOut() {
  const store = storage();
  if (!store) return;
  store.removeItem(SESSION_KEY);
}

async function signUp({ name, email, password }) {
  const cleanEmail = normalizeEmail(email);
  const cleanName = String(name || '').trim().slice(0, 80) || cleanEmail;
  const pass = String(password || '');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    throw new Error('Enter a valid email address.');
  }
  if (pass.length < 6) {
    throw new Error('Use a password with at least 6 characters.');
  }
  const users = readUsers();
  if (users.some((u) => u.email === cleanEmail)) {
    throw new Error('That email already has a sign-in on this device. Sign in instead.');
  }
  const salt = cleanEmail + ':' + Date.now().toString(36);
  const hash = await hashPassword(pass, salt);
  const user = { email: cleanEmail, name: cleanName, salt, hash, created: Date.now() };
  users.push(user);
  writeUsers(users);
  setSession(user);
  return current();
}

async function signIn({ email, password }) {
  const cleanEmail = normalizeEmail(email);
  const pass = String(password || '');
  const user = readUsers().find((u) => u.email === cleanEmail);
  if (!user) {
    throw new Error('No sign-in for that email on this device. Create one first.');
  }
  const hash = await hashPassword(pass, user.salt);
  if (hash !== user.hash) {
    throw new Error('That password does not match.');
  }
  setSession(user);
  return current();
}

function isSignedIn() {
  return !!current();
}

const Session = {
  current,
  isSignedIn,
  signIn,
  signUp,
  signOut,
};

export { Session };
export default Session;
