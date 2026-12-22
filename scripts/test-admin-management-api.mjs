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

assert.match(edge, /apiVersion: "2026\.12\.22\.01"/, 'Health response must identify the current Edge API version.');

const guestActions = [
  'adminListGuestDeletionTargets','adminCreateGuestDeletionRequest','adminListGuestDeletionRequests',
  'adminResolveGuestDeletionRequest','adminExtendGuestDeletion','adminCancelGuestDeletion',
  'adminListGuestDeletionAudit','adminDeleteGuestDeletionAudit'
];
const guestBlock = edge.match(/const guestAdminActions = \[([\s\S]*?)\];/);
assert.ok(guestBlock, 'Guest deletion Admin API allowlist is required.');
for (const action of guestActions) {
  assert.ok(guestBlock[1].includes('"' + action + '"'), 'Missing Guest deletion Admin action: ' + action);
  assert.ok(ui.includes("api('" + action + "'"), 'Guest deletion UI action has no matching API call: ' + action);
}
const guestAuth = edge.slice(edge.indexOf('const guestAdminActions = ['), edge.indexOf('// Never proxy website traffic to Apps Script.'));
assert.match(guestAuth, /const superOnly = new Set\([\s\S]*?adminResolveGuestDeletionRequest[\s\S]*?adminExtendGuestDeletion[\s\S]*?adminCancelGuestDeletion[\s\S]*?const actor = await requireAdmin\(payload, superOnly\.has\(action\)\)/);

console.log('MAT Admin API regression tests passed: frontend/backend action parity, verified registered identity, server-side role checks and Super Admin-only controls.');


// Admin Control Center visibility and navigation regressions.
assert.match(ui, /let details=target\.closest\('details'\);[\s\S]*?details\.open=true;/,
  'Quick links must expand every collapsed details ancestor before scrolling.');
assert.match(ui, /target\.querySelector\(':scope > details'\)[\s\S]*?directDetails\.open=true;/,
  'Quick links targeting a section wrapper must also open its direct details child.');
assert.match(ui, /target\.closest\('\.hidden'\)[\s\S]*?target\.closest\('\[hidden\]'\)/,
  'Quick links must be hidden when their target is inside a hidden parent.');
for (const id of [
  'mat-guest-delete-approvals-details',
  'mat-guest-delete-schedules-details',
  'mat-guest-delete-audit-details'
]) assert.ok(ui.includes('id="' + id + '"'), 'Missing navigable Guest Deletion subsection: ' + id);
assert.match(ui, /adminRoleCount[\s\S]*?superAdminRoleCount[\s\S]*?Admins · '\+superAdminRoleCount\+' Super Admins/,
  'Admin Members summary must show Admin and Super Admin counts separately.');
assert.match(ui, /Guest deletion controls are created after the first Quick Link pass[\s\S]*?quickNav\.querySelectorAll\('\[data-admin-jump\]'\)/,
  'Quick Link visibility must refresh after dynamic Guest Deletion controls are inserted.');
assert.ok(!ui.includes('Subscriber Golden Name management is not yet migrated to Supabase.'),
  'Premium Name UI must not claim migration is missing when the Edge API already implements it.');
