import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = path => readFile(new URL('../' + path, import.meta.url), 'utf8');
const [renderer, integration, globalLeague] = await Promise.all([
  read('js/avatar/avatar-creator-extended.js'),
  read('js/integrations/integrated-features.js'),
  read('js/integrations/global-league-system.js')
]);

function section(source, startMarker, endMarker, label) {
  const start = source.indexOf(startMarker);
  const end = source.indexOf(endMarker, start + startMarker.length);
  assert.notEqual(start, -1, label + ': start marker missing');
  assert.notEqual(end, -1, label + ': end marker missing');
  return source.slice(start, end);
}

// Background colour must be embedded in the saved avatar SVG in both render paths.
const manifestRenderer = section(renderer, 'const buildManifestSvgMarkup =', 'const buildLocalSvgMarkup =', 'manifest renderer');
assert.match(manifestRenderer, /data-avatar-part="background"/);
assert.match(manifestRenderer, /backgroundMarkup \+ body/);
const fallbackRenderer = section(renderer, 'const buildLocalSvgMarkup =', 'const buildUrl =', 'fallback renderer');
assert.match(fallbackRenderer, /data-avatar-part="background"/);
assert.match(fallbackRenderer, /backgroundMarkup \+ body/);

// Gender must constrain the random preset, selected preset and available hairstyles.
const randomizer = section(renderer, 'const randomize =', 'const pick =', 'gender-aware randomizer');
assert.match(randomizer, /eligiblePresets = characterPresets\.filter\(item => item\.gender === currentConfig\.gender\)/);
assert.match(renderer, /preset\.gender !== currentConfig\.gender/);
assert.match(renderer, /const allowedHair = hairChoicesFor\(result\.gender\)/);
const manifestLoader = section(renderer, 'base.loadAssetManifest = async function () {', 'window.MedAvatarCreator = base;', 'avatar manifest loader');
assert.doesNotMatch(manifestLoader, /maleHair\.push\(value\)|femaleHair\.push\(value\)/);
assert.match(manifestLoader, /if \(!Array\.isArray\(choices\[fieldKey\]\)\) choices\[fieldKey\] = \[\]/, 'Missing optional avatar manifest categories must not crash option synchronization.');
assert.match(manifestLoader, /femaleHair\.push\('hijab'\)/);

// The server-confirmed profile must win over older local avatar configuration.
const readConfig = section(integration, 'const readAvatarConfig =', 'const isUploadedAvatarSource =', 'readAvatarConfig');
assert.ok(readConfig.indexOf('configFromAvatar(sharedAvatar)') < readConfig.indexOf('localStorage.getItem(avatarConfigKey())'));
const readAvatar = section(integration, 'const readAvatar =', 'let defaultAvatarSyncInFlight', 'readAvatar');
assert.ok(readAvatar.indexOf('const sharedRaw =') < readAvatar.indexOf('if (!sharedRaw && manual'));

// Live preview changes must update Confirm enabled/disabled state.
const previewUpdater = section(integration, 'function updateAvatarPreviewInPlace(', 'function avatarScrollStyleSnapshot(', 'preview updater');
assert.match(previewUpdater, /confirmButton\.disabled = !canConfirm/);
assert.match(previewUpdater, /pendingAvatarSource !== readAvatar\(\) \|\| avatarSyncRetryPending/);

// Save must snapshot the account and selected avatar, and prevent concurrent UI updates.
assert.match(integration, /if \(avatarSaveInFlight\) \{ avatarRenderQueued = true; return; \}/);
assert.match(integration, /const accountIdAtSave = avatarAccountId\(\)/);
assert.match(integration, /const pendingKeyAtSave = 'med_profile_avatar_sync_pending_v1_' \+ accountIdAtSave/);
assert.match(integration, /await defaultAvatarSyncInFlight/);
assert.match(integration, /avatarSaveInFlight = true/);
assert.match(integration, /if \(avatarSaveInFlight && event\.target\.closest\('#profile-avatar-picker'\)\) return/);
assert.match(integration, /randomize\(avatarAccountId\(\) \+ ':' \+ Date\.now\(\), pendingAvatarConfig \|\| readAvatarConfig\(\)\)/);

// Sync retry state persists, and a stale public leaderboard is not shown as failed account sync.
assert.match(integration, /function restoreAvatarSyncPending\(\)/);
assert.match(integration, /avatarSyncRetryPending = true/);
assert.match(integration, /serverAvatar !== syncCandidate/);
assert.match(integration, /আবার Sync করার প্রয়োজন নেই/);

// Live profile edits are Registered-only; legacy Guest identities are not bootstrapped.
const updateProfile = section(globalLeague, 'async function updateProfile(fields)', 'function profileAvatarForUser(', 'global updateProfile');
assert.match(updateProfile, /!app\.authUser \|\| app\.authUser\.isAnonymous === true/);
assert.match(updateProfile, /Registered account login is required to edit your profile/);
assert.doesNotMatch(updateProfile, /await syncIdentity\(\)/);
assert.doesNotMatch(updateProfile, /visitorProfile|localOnly/);
assert.doesNotMatch(integration, /accountType: 'VISITOR'/);

console.log('Avatar Creator regression checks passed.');
