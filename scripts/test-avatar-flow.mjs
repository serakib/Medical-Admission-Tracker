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

// The chosen background must be part of the saved SVG, not only the editor panel.
const manifestRenderer = section(renderer, 'const buildManifestSvgMarkup =', 'const buildLocalSvgMarkup =', 'manifest renderer');
assert.match(manifestRenderer, /data-avatar-part="background"/);
assert.match(manifestRenderer, /const body = backgroundMarkup \+ baseMarkup/);
const fallbackRenderer = section(renderer, 'const buildLocalSvgMarkup =', 'const buildUrl =', 'fallback renderer');
assert.match(fallbackRenderer, /data-avatar-part="background"/);
assert.match(fallbackRenderer, /backgroundMarkup \+ body/);

// Character presets and their option list must never cross the selected gender.
assert.match(renderer, /preset\.gender !== currentConfig\.gender/);
assert.match(renderer, /characterPresets\.filter\(item=>item\.gender===config\.gender\)/);
assert.match(renderer, /const allowedHair = hairChoicesFor\(result\.gender\)/);

const randomizer = section(renderer, 'const randomize =', 'const pick =', 'gender-aware randomizer');
assert.match(randomizer, /eligiblePresets = characterPresets\.filter\(item => item\.gender === currentConfig\.gender\)/);
const manifestLoader = section(renderer, 'base.loadAssetManifest = async function () {', 'window.MedAvatarCreator = base;', 'avatar manifest loader');
assert.doesNotMatch(manifestLoader, /maleHair\.push\(value\)|femaleHair\.push\(value\)/);
assert.match(manifestLoader, /femaleHair\.push\('hijab'\)/);

// Server-confirmed avatar metadata wins over an older device-side config.
const readConfig = section(integration, 'const readAvatarConfig =', 'const isUploadedAvatarSource =', 'readAvatarConfig');
assert.ok(readConfig.indexOf('configFromAvatar(sharedAvatar)') < readConfig.indexOf('localStorage.getItem(avatarConfigKey())'));
const readAvatar = section(integration, 'const readAvatar =', 'let defaultAvatarSyncInFlight', 'readAvatar');
assert.ok(readAvatar.indexOf('const sharedRaw =') < readAvatar.indexOf('if (!sharedRaw && manual'));

// In-place option changes must also refresh Confirm's disabled state.
const previewUpdater = section(integration, 'function updateAvatarPreviewInPlace(', 'function avatarScrollStyleSnapshot(', 'preview updater');
assert.match(previewUpdater, /confirmButton\.disabled = !canConfirm/);
assert.match(previewUpdater, /pendingAvatarSource !== readAvatar\(\) \|\| avatarSyncRetryPending/);

// Save must use a click-time snapshot, serialize with default-avatar sync, and lock edits.
assert.match(integration, /if \(avatarSaveInFlight\) \{ avatarRenderQueued = true; return; \}/);
assert.match(integration, /if \(avatarSaveInFlight\) return;\s+let accountId = avatarAccountId\(\)/);
assert.match(integration, /const accountIdAtSave = avatarAccountId\(\)/);
assert.match(integration, /const configSnapshot = pendingAvatarConfig/);
assert.match(integration, /await defaultAvatarSyncInFlight/);

assert.match(integration, /randomize\(avatarAccountId\(\) \+ ':' \+ Date\.now\(\), pendingAvatarConfig \|\| readAvatarConfig\(\)\)/);
assert.match(integration, /const pendingKeyAtSave = 'med_profile_avatar_sync_pending_v1_' \+ accountIdAtSave/);
assert.match(integration, /avatarPickerExpanded = true;\s+activeAvatarGroup = 'character';/);
assert.match(integration, /avatarSaveInFlight = true/);
assert.match(integration, /if \(avatarSaveInFlight\) return;\s+const builderBack/);

// Failed sync state must survive a re-render/reload; success must require a server echo.
assert.match(integration, /avatarSyncPendingKey/);
assert.match(integration, /function restoreAvatarSyncPending\(\)/);
assert.match(integration, /avatarSyncRetryPending = true/);
assert.match(integration, /serverAvatar !== candidate/);
assert.match(integration, /updated\?\.localOnly === true/);
assert.match(integration, /আবার Sync করার প্রয়োজন নেই/);

// A resolved local visitor save must not be described as a cross-device account sync.
const updateProfile = section(globalLeague, 'async function updateProfile(fields)', 'function profileAvatarForUser(', 'global updateProfile');
assert.match(updateProfile, /visitorProfile\.localOnly = true/);
assert.match(updateProfile, /return visitorProfile/);

console.log('Avatar Creator regression checks passed.');
