import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const login = await readFile(new URL('../login/index.html', import.meta.url), 'utf8');
const register = await readFile(new URL('../register/index.html', import.meta.url), 'utf8');

function indexOfOrFail(source, marker, label) {
  const index = source.indexOf(marker);
  assert.notEqual(index, -1, `${label} must exist`);
  return index;
}

for (const [label, source] of [['login', login], ['register', register]]) {
  const helpersReady = indexOfOrFail(source, 'window.hideAlert = function()', `${label}: hideAlert helper`);
  const hydration = indexOfOrFail(source, 'Initialize the route only after every auth helper has been registered.', `${label}: route initialization`);
  const loginHandler = indexOfOrFail(source, 'window.handleLogin = async function(event)', `${label}: login handler`);
  const signupHandler = indexOfOrFail(source, 'window.handleSignup = async function(event)', `${label}: signup handler`);
  assert.ok(hydration > helpersReady && hydration > loginHandler && hydration > signupHandler,
    `${label}: route initialization must run after all auth helpers are registered`);
}

assert.match(login, /<form id="loginForm" class="auth-form" onsubmit="handleLogin\(event\)">/);
assert.match(login, /<form id="signupForm" class="auth-form signup-form hidden"/);
assert.match(register, /<form id="loginForm" class="auth-form hidden"/);
assert.match(register, /<form id="signupForm" class="auth-form signup-form" onsubmit="handleSignup\(event\)">/);
assert.match(register, /<h1 id="authTitle">ফ্রি অ্যাকাউন্ট — এক মিনিটে<\/h1>/);
assert.match(register, /আগে থেকেই অ্যাকাউন্ট আছে\?/);
assert.match(register, /onclick="switchTab\('login'\)">লগইন/);

console.log('Auth page route checks passed: login and registration have distinct initial states, and hydration runs after auth helpers.');
