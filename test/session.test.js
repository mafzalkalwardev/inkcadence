'use strict';
const path = require('path');
const { pathToFileURL } = require('url');

function check(label, ok, detail) {
  if (!ok) {
    console.error('FAIL', label, detail || '');
    process.exitCode = 1;
  } else {
    console.log('  ok  ', label);
  }
}

function fakeStorage() {
  const map = new Map();
  return {
    getItem(k) { return map.has(k) ? map.get(k) : null; },
    setItem(k, v) { map.set(k, String(v)); },
    removeItem(k) { map.delete(k); },
  };
}

async function main() {
  console.log('\n-- session: device-local sign-in --');
  global.window = global;
  global.localStorage = fakeStorage();
  const href = pathToFileURL(path.join(__dirname, '..', 'web', 'src', 'lib', 'session.js')).href + '?t=' + Date.now();
  const { Session } = await import(href);

  check('starts signed out', Session.isSignedIn() === false);

  const created = await Session.signUp({
    name: 'Alex',
    email: 'alex@example.com',
    password: 'secret1',
  });
  check('sign-up returns session', created && created.email === 'alex@example.com' && created.name === 'Alex');
  check('signed in after sign-up', Session.isSignedIn() === true);

  let dupFailed = false;
  try {
    await Session.signUp({ name: 'Alex', email: 'alex@example.com', password: 'secret1' });
  } catch (err) {
    dupFailed = /already/i.test(err.message);
  }
  check('duplicate email is rejected', dupFailed);

  Session.signOut();
  check('sign-out clears session', Session.isSignedIn() === false);

  let badPass = false;
  try {
    await Session.signIn({ email: 'alex@example.com', password: 'wrong' });
  } catch (err) {
    badPass = /password/i.test(err.message);
  }
  check('wrong password rejected', badPass);

  const again = await Session.signIn({ email: 'alex@example.com', password: 'secret1' });
  check('sign-in restores session', again && again.name === 'Alex' && Session.isSignedIn());
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
