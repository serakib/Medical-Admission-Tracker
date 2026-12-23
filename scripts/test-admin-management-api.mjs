import assert from 'node:assert/strict';
import fs from 'node:fs';

const edge = fs.readFileSync('supabase/functions/mat-api/index.ts', 'utf8');
const ui = fs.readFileSync('js/features/promo-code-system.js', 'utf8');

const actions = [
  'adminListMembers',
  'adminAddMember',
  'adminRemoveMember',
  'adminSuspendMember',
  'adminReactivateMember',
  'adminPromoStatus',
  'adminGetPromoConfig',
  'adminListPromoTargets',
  'adminSavePromoConfig',
  'adminSaveFixedPromoCode',
  'adminSetUnlimitedEnabled',
  'adminSaveMemberPromo',
  'adminDeleteMemberPromo',
  'adminListPremiumNameAccess',
  'adminSetPremiumNameAccess'
];

const actionBlock = edge.match(/const adminActions = \[([\s\S]*?)\];/);
assert.ok(actionBlock, 'Supabase Edge Function must declare its explicit Admin action allowlist.');
for (const action of actions) {
  assert.ok(actionBlock[1].includes('"' + action + '"'), 'Missing Edge Function Admin action: ' + action);
  assert.ok(ui.includes("api('" + action + "'"), 'Admin UI action has no matching call site: ' + action);
}

const authStart = edge.indexOf('async function requireAdmin(');
const authEnd = edge.indexOf('\n}', authStart);
assert.ok(authStart >= 0 && authEnd > authStart, 'Missing shared server-side Admin authorization function.');
const auth = edge.slice(authStart, authEnd + 2);
for (const required of [
  'jwtVerify',
  'claims.email_verified !== true',
  'account_type || "").toUpperCase() !== "REGISTERED"',
  'user.email || "").trim().toLowerCase() !== email',
  'activeAdminRole(email)'
]) {
  assert.ok(auth.includes(required), 'Admin authorization is missing required verification: ' + required);
}

const superBlock = edge.match(/const superActions = new Set\(\[([\s\S]*?)\]\);/);
assert.ok(superBlock, 'Super Admin-only action allowlist is required.');
for (const action of [
  'adminAddMember','adminRemoveMember','adminSuspendMember','adminReactivateMember',
  'adminSaveFixedPromoCode','adminSetUnlimitedEnabled',
  'adminListPremiumNameAccess','adminSetPremiumNameAccess'
]) {
  assert.ok(superBlock[1].includes('"' + action + '"'), 'Sensitive action is not Super Admin-only: ' + action);
}

assert.ok(edge.includes('apiVersion:'), 'Health response must expose its current Edge API version.');
assert.ok(apiVersion, 'Health response must expose a valid versioned Edge API identifier.');

assert.doesNotMatch(edge, /guestAdminActions|adminListGuestDeletion|adminCreateGuestDeletion|adminResolveGuestDeletion|adminDeleteGuestDeletion/,
  'The production Edge Function must not expose legacy account-deletion actions.');
assert.doesNotMatch(ui, /mat-admin-guest-deletion|Guest Account Deletion|Select Guest account/i,
  'The live Admin UI must not expose archived account-deletion controls.');


// Promo/Admin bootstrap must synchronize a signed-in Firebase identity before
// checking Admin status, and must only mount once despite DOM mutations.
assert.match(ui, /await window\.MedGlobalLeague\.syncIdentity\(\);[\s\S]*?const d=await api\('getPromoInfo'\)/,
  'Promo/Admin bootstrap must sync the registered identity before reading server Admin status.');
assert.match(ui, /let promoMounted=false;[\s\S]*?if\(promoMounted\|\|!document\.body/,
  'Promo UI must mount only once and avoid MutationObserver-triggered request loops.');
assert.match(ui, /candidates\.find\(candidate=>candidate&&typeof candidate\.getIdToken==='function'\)/,
  'Promo/Admin API must select a real Firebase User from auth candidates.');
assert.match(edge, /const suppliedIdToken=String\(payload\.idToken\|\|payload\.firebaseIdToken\|\|""\)\.trim\(\);[\s\S]*?if \(suppliedIdToken\) user=await authenticate\(payload\);/,
  'Invalid authenticated promo requests must not be silently downgraded to public visitors.');

console.log('MAT Admin API regression tests passed: registered Admin controls, verified identity, server-side role checks, and no legacy account-mode actions.');
