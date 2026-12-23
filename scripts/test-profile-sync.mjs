import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import { calculateAggregateAccuracy } from '../js/core/progress-metrics.js';

const weightedAccuracyFixture = [
  { correct: 1, wrong: 0, accuracy: '100.0%' },
  { correct: 9, wrong: 90, accuracy: '9.1%' }
];
assert.equal(calculateAggregateAccuracy(weightedAccuracyFixture), 10,
  'Aggregate accuracy must weight attempts by answered questions rather than averaging test percentages.');
assert.equal(Number(calculateAggregateAccuracy([{ correctCount: 151, wrongCount: 32 }]).toFixed(1)), 82.5,
  'Supabase correct/wrong counts must produce the weighted aggregate accuracy.');
assert.equal(calculateAggregateAccuracy([]), 0, 'No attempts must produce zero accuracy.');
assert.equal(calculateAggregateAccuracy([{ accuracy: '51.4%' }, { accuracy: '51.4%' }]), 51.4,
  'Legacy local snapshots without answer counts must retain the prior fallback.');

const root = new URL('../', import.meta.url);
const [backend, globalLeague, profileUi, app, driveBridge, edgeBackend, periodMigration] = await Promise.all([
  readFile(new URL('apps-script/Medical_Admission_Tracker_Backend.gs', root), 'utf8'),
  readFile(new URL('js/integrations/global-league-system.js', root), 'utf8'),
  readFile(new URL('js/integrations/leaderboard-experience.js', root), 'utf8'),
  readFile(new URL('js/app.js', root), 'utf8'),
  readFile(new URL('apps-script/Drive_Supabase_Sync.gs', root), 'utf8'),
  readFile(new URL('supabase/functions/mat-api/index.ts', root), 'utf8'),
  readFile(new URL('supabase/migrations/20261223110000_fix_rp_ledger_period_aggregation.sql', root), 'utf8')
]);

const ownerProfileStart = backend.indexOf('function matPublicProfile_(r, includeEmail)');
const ownerProfileEnd = backend.indexOf('\nfunction matApiUser_', ownerProfileStart);
assert.ok(ownerProfileStart >= 0 && ownerProfileEnd > ownerProfileStart, 'Canonical profile serializer must exist.');
const ownerProfile = backend.slice(ownerProfileStart, ownerProfileEnd);
assert.ok(ownerProfile.includes('if (includeEmail)'), 'Private profile properties must be restricted to authenticated owner responses.');
for (const field of ['result.bio = String(s.Bio || \'\')', 'result.address = String(s.Address || \'\')',
  'result.showBio =', 'result.showAddress =', 'result.interests =', 'result.status =',
  'result.statusExpiresAt =', 'result.showStudySummary =', 'result.note =', 'result.noteExpiresAt =']) {
  assert.ok(ownerProfile.includes(field), 'Owner profile response must include ' + field);
}

const leaderboardStart = backend.indexOf('function matGetLeaderboard_(');
const leaderboardEnd = backend.indexOf('\nfunction matWeekStartKeyForDate_', leaderboardStart);
const leaderboard = backend.slice(leaderboardStart, leaderboardEnd);
assert.ok(leaderboard.includes('bio: showBio ? String(s.Bio || \'\') : \'\''), 'Leaderboard must not expose hidden Bio.');
assert.ok(leaderboard.includes('address: showAddress ? String(s.Address || \'\') : \'\''), 'Leaderboard must not expose hidden Address.');
assert.ok(!leaderboard.includes('bio: String(s.Bio || \'\')'), 'Unfiltered Bio must not be returned by leaderboard.');
assert.ok(!leaderboard.includes('address: String(s.Address || \'\')'), 'Unfiltered Address must not be returned by leaderboard.');

const updateBackendStart = backend.indexOf('function matUpdateProfile_(p)');
const updateBackendEnd = backend.indexOf('\nfunction matSendSignupNotification_', updateBackendStart);
const updateBackend = backend.slice(updateBackendStart, updateBackendEnd);
for (const field of ["'interests'", "'status'", "'statusExpiresAt'", "'showStudySummary'"]) {
  assert.ok(updateBackend.includes(field), 'Backend update endpoint must persist ' + field);
}

const publicProfileStart = backend.indexOf('function matGetPublicProfile_(p)');
const publicProfileEnd = backend.indexOf('\nfunction matPublishProfileNote_', publicProfileStart);
const publicProfile = backend.slice(publicProfileStart, publicProfileEnd);
assert.ok(publicProfile.includes("bio: showBio ? String(user.Bio || '') : ''"), 'Public Bio must obey its visibility setting.');
assert.ok(publicProfile.includes("address: showAddress ? String(user.Address || '') : ''"), 'Public Address must obey its visibility setting.');
assert.match(backend, /MAT_API_VERSION = '2026\.12\.21\.1'/, 'Profile sync changes must bump backend API version.');
assert.ok(backend.includes("'owner-profile-data-sync-and-privacy-safe-leaderboard'"), 'Backend must advertise the profile sync/privacy capability.');
for (const field of ['WeeklyRank','WeeklyRankRP','WeeklyRankPeriodStart','MonthlyRank','MonthlyRankRP','MonthlyRankPeriodStart']) {
  assert.ok(backend.includes("'" + field + "'"), 'Students schema must include independent period field ' + field);
}
assert.match(backend, /function matPeriodRankPromotion_\(rank, currentRP, periodEarnedRP\)/,
  'Weekly rank progression must use the current period ledger total.');
assert.match(backend, /periodEarnedRP is the authoritative time-window total/,
  'Repeated daily reviews must not double-count weekly RP.');
assert.match(backend, /function matApplyPeriodRankPromotion_\(student, weeklyRP, monthlyRP\)/,
  'A committed RP event must evaluate both independent rank progressions immediately.');
assert.match(backend, /MonthlyRank:monthly\.rank,MonthlyRankRP:monthly\.rp,MonthlyRankPeriodStart:monthStart/,
  'Monthly Rank must be saved immediately when its Promotion Zone is reached.');
assert.match(backend, /matRankPromotionZoneThreshold_\(mainStart\)/,
  'Immediate Monthly Rank promotion must use the configured Promotion Zone threshold.');
assert.match(backend, /matApplyPeriodRankPromotion_\(student, weeklyRPByUser\[uid\], monthlyRPByUser\[uid\]\)/,
  'Committed RP ledger events must trigger immediate Weekly and Monthly promotions.');
assert.match(backend, /const alreadyInCurrentMonth = String\(s\.MonthlyRankPeriodStart\|\|'\'\)===monthStart/,
  'The scheduled monthly reset must preserve promotions already earned after the month boundary.');
assert.match(backend, /function processMonthlyRankHardReset\(\)/,
  'Monthly rank progression must have its own hard reset.');
assert.match(backend, /function matGetWeeklyRPByUser_[\s\S]*?dateKey < weekStart/,
  'Weekly RP must be calculated from event timestamps.');
assert.match(backend, /function matGetMonthlyRPByUser_[\s\S]*?dateKey < monthStart/,
  'Monthly RP must be calculated from event timestamps.');
assert.match(leaderboard, /WeeklyRankPeriodStart[\s\S]*MonthlyRankPeriodStart/,
  'Leaderboard rank state must be selected independently by period.');


const applyStart = globalLeague.indexOf('function applyProfile(user, options)');
const applyEnd = globalLeague.indexOf('\n  function ', applyStart + 20);
const applyProfile = globalLeague.slice(applyStart, applyEnd);
for (const field of ['profile.bio =', 'profile.address =', 'profile.showBio =', 'profile.showAddress =',
  'profile.interests =', 'profile.status =', 'profile.statusExpiresAt =', 'profile.showStudySummary =',
  'profile.note =', 'profile.noteExpiresAt =']) {
  assert.ok(applyProfile.includes(field), 'Central account snapshot must synchronize ' + field);
}
assert.ok(applyProfile.includes('incomingUpdatedAt < previousUpdatedAt'), 'Older account responses must not overwrite newer profile saves.');
assert.ok(globalLeague.includes("event.key === 'med_sheet_profile_v1_' + accountKey()"), 'Profile snapshots must propagate across tabs.');
assert.ok(globalLeague.includes('applyProfile(sharedProfile, { skipStorage: true, skipMirror: true })'), 'Cross-tab sync must not create a storage/mirror loop.');

const updateStart = globalLeague.indexOf('async function updateProfile(fields)');
const updateEnd = globalLeague.indexOf('\n  // Reuse the exact avatar', updateStart);
const updateProfile = globalLeague.slice(updateStart, updateEnd);
for (const field of ['interests', 'status', 'statusExpiresAt', 'showStudySummary']) {
  assert.ok(updateProfile.includes(field), 'Central updateProfile must accept ' + field);
}

assert.ok(profileUi.includes('publicProfileLoadSequence'), 'Public profile refreshes must guard against out-of-order responses.');
assert.ok(profileUi.includes('applyAccountSnapshot(ownProfile)'), 'Latest owner profile read must update the central account snapshot.');
assert.ok(profileUi.includes('profileApi.updateProfile({'), 'Profile editor must save through the central profile sync pipeline.');
assert.ok(profileUi.includes('noteForm.elements.note.value = profile.note ||'), 'Profile editor must prefill the current server-side Note.');

const questionRefreshStart = app.indexOf('startBackgroundQuestionRefresh()');
const questionRefreshEnd = app.indexOf('async refreshQuestionBankInBackground()', questionRefreshStart);
const questionRefresh = app.slice(questionRefreshStart, questionRefreshEnd);
assert.ok(questionRefresh.includes('5 * 60 * 1000'), 'Question Bank must refresh on a five-minute background cadence.');
assert.ok(questionRefresh.includes("this.currentView === 'practice'"), 'Question refresh must pause during practice sessions.');
assert.ok(!questionRefresh.includes("this.currentView !== 'home'"), 'Question refresh must not be restricted to the Home screen.');

const accountRefreshStart = globalLeague.indexOf('async function refreshAccountSnapshotIfDue()');
const accountRefreshEnd = globalLeague.indexOf('async function getServerProgress()', accountRefreshStart);
const accountRefresh = globalLeague.slice(accountRefreshStart, accountRefreshEnd);
assert.ok(accountRefresh.includes("action: 'profile'"), 'Background account sync must use the authenticated profile endpoint.');
assert.ok(accountRefresh.includes('applyProfile(response.user, { skipMirror: true })'), 'Background profile sync must update the UI without unnecessary Firebase mirror writes.');
assert.ok(globalLeague.includes('var accountSnapshotRefreshInterval = 3 * 60 * 1000;'), 'Account snapshots must use a three-minute freshness window.');
assert.ok(accountRefresh.includes('window.setInterval(refreshAccountSnapshotIfDue, 60 * 1000)'), 'Account freshness must be checked once per minute.');
assert.ok(accountRefresh.includes("window.addEventListener('online', refreshAccountSnapshotIfDue)"), 'Account sync must resume when connectivity returns.');
assert.ok(leagueExportHasRefresh(), 'The account refresh method must be available to app integrations.');

function leagueExportHasRefresh() {
  const exportStart = globalLeague.indexOf('window.MedGlobalLeague = Object.freeze({');
  const exportEnd = globalLeague.indexOf('});', exportStart);
  return globalLeague.slice(exportStart, exportEnd).includes('refreshAccountSnapshot: refreshAccountSnapshotIfDue');
}


const authStateStart = app.indexOf("setAuthState(user, notice = '')");
const authStateEnd = app.indexOf('\n    async signInWithGooglePopup', authStateStart);
assert.ok(authStateStart >= 0 && authStateEnd > authStateStart, 'Auth state handler must remain independently testable.');
const authState = app.slice(authStateStart, authStateEnd);
assert.ok(authState.includes('if (this.questionsLoaded) this.updateSubjectCountsUI();'),
  'Dashboard and subject question counts must refresh after Firebase restores or clears the account identity.');

const progressStatsStart = app.indexOf('loadProgressStats(options = {})');
const progressStatsEnd = app.indexOf('\n    clearStorageHistory()', progressStatsStart);
assert.ok(progressStatsStart >= 0 && progressStatsEnd > progressStatsStart, 'Progress statistics loader must expose its completion promise.');
const progressStats = app.slice(progressStatsStart, progressStatsEnd);
assert.ok(progressStats.includes('this.__serverProgressPromise'), 'Concurrent profile refreshes must share one server progress request.');
assert.ok(progressStats.includes('options.awaitServer'), 'Initial readiness must be able to await verified server exam history.');
assert.ok(app.includes('const runSection = async (section, work, timeoutMs = 16000)'), 'Long-running data sections must be able to use a matching readiness timeout.');
assert.ok(app.includes('withTimeout(work(), sectionNamesForLoader[section] || section, timeoutMs)'), 'Section readiness must honor its configured timeout.');
assert.ok(progressStats.includes('appInstance.loadProgressStats({ skipServerRefresh: true })'), 'Server history must be rendered before the progress request resolves.');
assert.ok(progressStats.includes('response.attempts'), 'Server progress response must be validated before rendering exam statistics.');
assert.ok(progressStats.includes('const progressVerified = !hasServerIdentity || hasCurrentServerHistory'), 'Account metrics must not render false zeros before server progress is verified.');
assert.ok(progressStats.includes("const metric = value => progressVerified ? value : '—'"), 'Unverified account metrics must use an unknown placeholder instead of zero.');
assert.ok(app.includes('await authReadyPromise;\n            if (!this.authStateResolved) throw new Error(\'Account identity was not resolved before loading progress.\');'),
  'Dashboard readiness must wait for the resolved account identity.');
assert.ok(app.includes('this.loadProgressStats({ awaitServer: this.getLocalIdentityKey() !== \'guest-pending\' })'),
  'Initial dashboard readiness must wait for authenticated and server-backed Guest history.');

const drivePreviewStart = driveBridge.indexOf('function MAT_driveSyncPreview()');
const drivePreviewEnd = driveBridge.indexOf('\nfunction MAT_driveSyncNow()', drivePreviewStart);
assert.ok(drivePreviewStart >= 0 && drivePreviewEnd > drivePreviewStart, 'Drive sync must expose a read-only preflight before writes.');
const drivePreview = driveBridge.slice(drivePreviewStart, drivePreviewEnd);
assert.ok(drivePreview.includes('readyToSync: readyToSync'), 'Drive preview must provide an explicit readiness gate.');
assert.ok(drivePreview.includes('MAT_driveSyncValidateRows_'), 'Drive preview must run the same row transformations as the write path.');
assert.ok(drivePreview.includes('validationErrors:'), 'Drive preview must report row numbers and validation reasons.');
assert.ok(drivePreview.includes('!invalidStudents && !invalidAdmins && !invalidPremium'), 'Any invalid row must block Drive sync readiness.');
assert.ok(drivePreview.includes('configurationIssues.length === 0'), 'Missing Supabase URL/key or root-admin email must block sync readiness.');
assert.ok(drivePreview.includes('configuration: { ready: configurationIssues.length === 0, issues: configurationIssues }'), 'Preview must report configuration readiness without exposing secret values.');
const driveValidationHarness = runInNewContext(driveBridge + '\n;({ validate: MAT_driveSyncValidateRows_, profile: MAT_driveSyncProfile_, admin: MAT_driveSyncAdmin_, premium: MAT_driveSyncPremium_ })');
const invalidStudentRows = driveValidationHarness.validate([
  { _rowNumber: 4, UserID: 'u1', AccountType: 'UNKNOWN' },
  { _rowNumber: 7, UserID: 'u2', AccountType: 'REGISTERED', ProfileNoteExpiresAt: 'not-a-date' },
  { _rowNumber: 9, UserID: '', AccountType: 'GUEST' }
], 'UserID', row => {
  const profile = driveValidationHarness.profile(row);
  if (!['REGISTERED', 'GUEST'].includes(profile.account_type)) throw new Error('Invalid AccountType.');
});
assert.equal(invalidStudentRows.length, 3, 'Preview validator must reject invalid account types, malformed profile dates and missing IDs.');
assert.equal(invalidStudentRows[1].rowNumber, 7, 'Preview validator must report the original sheet row number.');
const invalidAdminRows = driveValidationHarness.validate([
  { _rowNumber: 5, Email: 'admin@example.com', Role: 'OWNER' },
  { _rowNumber: 8, Email: 'admin2@example.com', AddedAt: 'bad-date' }
], 'Email', driveValidationHarness.admin);
assert.equal(invalidAdminRows.length, 2, 'Preview validator must reject invalid admin roles and dates.');
const invalidPremiumRows = driveValidationHarness.validate([
  { _rowNumber: 6, UserID: 'u3', Status: 'PENDING' },
  { _rowNumber: 10, UserID: 'u4', GrantedAt: 'bad-date' }
], 'UserID', driveValidationHarness.premium);
assert.equal(invalidPremiumRows.length, 2, 'Preview validator must reject invalid premium statuses and dates.');
assert.ok(drivePreview.includes('duplicateStudentIds'), 'Drive preview must detect duplicate canonical Student IDs.');
assert.ok(drivePreview.includes('duplicateAdminEmails'), 'Drive preview must detect duplicate admin emails.');
assert.ok(drivePreview.includes('duplicatePremiumIds'), 'Drive preview must detect duplicate premium-access IDs.');
assert.ok(drivePreview.includes('writesPerformed: 0'), 'Drive preview must remain strictly read-only.');
assert.ok(drivePreview.includes('MAT_DRIVE_CONFIRM_EMPTY_ADMINS_SYNC'), 'Empty admin snapshot revocation must require explicit confirmation.');
assert.ok(drivePreview.includes('MAT_DRIVE_CONFIRM_EMPTY_PREMIUM_SYNC'), 'Empty premium snapshot revocation must require explicit confirmation.');
const driveWriteStart = driveBridge.indexOf('function MAT_driveSyncNow()');
const driveWriteEnd = driveBridge.indexOf('\nfunction MAT_driveSyncOpenSpreadsheet_', driveWriteStart);
const driveWrite = driveBridge.slice(driveWriteStart, driveWriteEnd);
assert.ok(driveWrite.includes('Duplicate Students UserID values found'), 'Write path must repeat duplicate Student ID validation.');
assert.ok(driveWrite.includes('MAT_driveSyncLatestBy_ intentionally keeps the latest row'), 'Repeated admin/premium control-list keys must use the established latest-row reconciliation rule.');
assert.ok(driveWrite.includes('MAT_driveSyncLatestBy_(admins, function(r)'), 'Admin snapshot must collapse repeated emails to the latest row.');
assert.ok(driveWrite.includes('MAT_driveSyncLatestBy_(premium, function(r)'), 'Premium snapshot must collapse repeated user IDs to the latest row.');
assert.ok(driveWrite.includes('MAT_DRIVE_CONFIRM_EMPTY_ADMINS_SYNC'), 'Write path must guard against accidental admin revocation.');
assert.ok(driveWrite.includes('MAT_DRIVE_CONFIRM_EMPTY_PREMIUM_SYNC'), 'Write path must guard against accidental premium revocation.');

assert.ok(driveBridge.includes('function MAT_driveSyncVerify()'), 'Drive bridge must expose a read-only post-sync reconciliation.');
assert.ok(driveBridge.includes('function MAT_driveSyncReadRestRows_'), 'Verification must read all Supabase rows with bounded pagination.');
assert.ok(driveBridge.includes('writesPerformed: 0') && driveBridge.includes('deletionsPerformed: 0'), 'Verification must explicitly guarantee no writes or deletions.');
assert.ok(driveBridge.includes('sourceRowsToReview'), 'Verification must report source row numbers without exposing user identifiers.');
assert.ok(driveBridge.includes('targetOnlyRows'), 'Verification must flag target-only rows without deleting them.');
const verifyStart = driveBridge.indexOf('function MAT_driveSyncVerify()');
const verifyEnd = driveBridge.indexOf('\nfunction MAT_driveSyncReadRestRows_', verifyStart);
assert.ok(verifyStart >= 0 && verifyEnd > verifyStart, 'Verification function must be independently testable.');
const verifyCode = driveBridge.slice(verifyStart, verifyEnd);
assert.ok(verifyCode.includes("'mat_students'"), 'Verification must reconcile canonical profile rows.');
assert.ok(verifyCode.includes("'mat_admin_members'"), 'Verification must reconcile admin mirror rows.');
assert.ok(verifyCode.includes("'mat_premium_name_access'"), 'Verification must reconcile premium access rows.');

assert.ok(verifyCode.includes('unexpectedActiveTargetRows'), 'Verification must fail when target-only admin or premium rows remain active.');
assert.ok(verifyCode.includes('sourceRowsToReview'), 'Verification must provide source row numbers for all source-backed mismatches.');
assert.ok(driveBridge.includes('MAT_driveSyncCanonicalJson_'), 'JSON comparison must ignore object key ordering.');
const driveVerifyFixtures = (() => {
  const studentHeaders = ['UserID','Name','AccountType','Email','College','Batch','Avatar','Bio','Address','ShowBio','ShowAddress','ProfileNote','ProfileNoteExpiresAt','Interests','ProfileStatus','ProfileStatusExpiresAt','ShowStudySummary','ShowGoldName'];
  const adminHeaders = ['Email','Role','Status','AddedAt','AddedBy','SuspendedUntil','UpdatedAt','UpdatedBy'];
  const premiumHeaders = ['UserID','Email','Name','Status','GrantedAt','GrantedBy','UpdatedAt','UpdatedBy'];
  const sourceRows = {
    Students: [studentHeaders, ['u1','Student One','REGISTERED','student@example.com','College','2026','','Bio','',true,false,'','','[]','', '',true,false]],
    PromoAdmins: [adminHeaders, ['admin@example.com','ADMIN','ACTIVE','','','','','']],
    PremiumNameAccess: [premiumHeaders, ['u1','student@example.com','Student One','ACTIVE','','','','']]
  };
  const props = {
    MAT_DRIVE_SUPABASE_URL: 'https://example.supabase.co',
    MAT_DRIVE_SUPABASE_SERVICE_ROLE_KEY: 'test-service-role-key-that-is-long-enough-for-validation',
    MAT_SUPER_ADMIN_EMAIL: 'root@example.com'
  };
  const sheetData = Object.fromEntries(Object.entries(sourceRows).map(([name, values]) => [name, values]));
  const spreadsheet = {
    getId: () => 'fixture-workbook',
    getSheetByName: name => ({ getDataRange: () => ({ getValues: () => sheetData[name] }) })
  };
  const helpers = runInNewContext(driveBridge + '\n;({ profile: MAT_driveSyncProfile_, admin: MAT_driveSyncAdmin_, premium: MAT_driveSyncPremium_, canonical: MAT_driveSyncCanonicalJson_, sameTimestamp: MAT_driveSyncSameTimestamp_ })');
  const profile = helpers.profile({
    UserID:'u1',Name:'Student One',AccountType:'REGISTERED',Email:'student@example.com',
    College:'College',Batch:'2026',Avatar:'',Bio:'Bio',Address:'',ShowBio:true,ShowAddress:false,
    ProfileNote:'',ProfileNoteExpiresAt:'',Interests:'[]',ProfileStatus:'',
    ProfileStatusExpiresAt:'',ShowStudySummary:true,ShowGoldName:false
  });
  const admin = helpers.admin({Email:'admin@example.com',Role:'ADMIN',Status:'ACTIVE'});
  const premium = helpers.premium({UserID:'u1',Email:'student@example.com',Name:'Student One',Status:'ACTIVE'});
  const targetBase = {
    mat_students: [Object.assign({user_id:'u1'}, profile)],
    mat_admin_members: [
      {email:admin.email,role:admin.role,status:admin.status,added_at:'2026-12-20T00:00:00.000Z',added_by:null,suspended_until:null},
      {email:'root@example.com',role:'SUPER_ADMIN',status:'ACTIVE',added_at:'2026-12-20T00:00:00.000Z',added_by:null,suspended_until:null}
    ],
    mat_premium_name_access: [{
      user_id:'u1',email:premium.email,name_snapshot:premium.name,status:premium.status,
      granted_at:'2026-12-20T00:00:00.000Z',granted_by:null
    }]
  };
  function run(targets) {
    const requests = [];
    const context = {
      PropertiesService: { getScriptProperties: () => ({ getProperty: key => props[key] || '' }) },
      SpreadsheetApp: { openById: () => spreadsheet },
      UrlFetchApp: { fetch: (url, options) => {
        requests.push({url,options});
        const table = url.match(/\/rest\/v1\/([^?]+)/)[1];
        return { getResponseCode: () => 200, getContentText: () => JSON.stringify(targets[table] || []) };
      }}
    };
    const verify = runInNewContext(driveBridge + '\n;MAT_driveSyncVerify', context);
    return { report: verify(), requests };
  }
  return { targetBase, run, canonical: helpers.canonical, sameTimestamp: helpers.sameTimestamp };
})();
const validDriveVerify = driveVerifyFixtures.run(driveVerifyFixtures.targetBase);
assert.equal(validDriveVerify.report.verified, true, 'Matching Drive and Supabase snapshots must verify successfully.');
assert.equal(validDriveVerify.report.readOnly, true, 'Post-sync verification must be read-only.');
assert.equal(validDriveVerify.report.writesPerformed, 0, 'Post-sync verification must never write.');
assert.equal(validDriveVerify.report.deletionsPerformed, 0, 'Post-sync verification must never delete.');
assert.equal(validDriveVerify.requests.length, 3, 'Verification must read each of the three target tables.');
assert.ok(validDriveVerify.requests.every(request => request.options.method === 'get' && !('payload' in request.options)),
  'Verification must use GET requests only.');
assert.ok(validDriveVerify.requests.every(request => request.options.headers.Range && request.options.headers['Range-Unit'] === 'items'),
  'Verification must use bounded range pagination.');
const pageRanges = [];
const readRows = runInNewContext(driveBridge + '\n;MAT_driveSyncReadRestRows_', {
  UrlFetchApp: { fetch: (url, options) => {
    pageRanges.push(options.headers.Range);
    const start = Number(options.headers.Range.split('-')[0]);
    const rows = start === 0
      ? Array.from({length:1000}, (_, index) => ({user_id:'u' + index}))
      : [{user_id:'u1000'}];
    return { getResponseCode: () => 206, getContentText: () => JSON.stringify(rows) };
  }}
});
const paginatedRows = readRows('https://example.supabase.co','test-service-role-key','mat_students','user_id','user_id');
assert.equal(paginatedRows.length, 1001, 'Verifier must retrieve every page, not only the first 1,000 rows.');
assert.deepEqual(pageRanges, ['0-999','1000-1999'], 'Verifier must advance the range window without gaps or overlap.');
const driftTargets = structuredClone(driveVerifyFixtures.targetBase);
driftTargets.mat_students[0].name = 'Wrong target name';
driftTargets.mat_premium_name_access = [];
driftTargets.mat_admin_members.push({email:'stale-admin@example.com',role:'ADMIN',status:'ACTIVE'});
const driftDriveVerify = driveVerifyFixtures.run(driftTargets).report;
assert.equal(driftDriveVerify.verified, false, 'Missing or mismatched records and active target-only access must fail verification.');
assert.equal(driftDriveVerify.mismatchedInSupabase.students, 1, 'Profile field drift must be detected.');
assert.equal(driftDriveVerify.missingInSupabase.premiumNameAccess, 1, 'Missing premium access must be detected.');
assert.equal(driftDriveVerify.unexpectedActiveTargetRows.promoAdmins, 1, 'Target-only active admins must be flagged.');
assert.equal(driftDriveVerify.sourceRowsToReview.mismatchedStudents[0], 2, 'Profile mismatch must map to its original sheet row.');
assert.equal(driftDriveVerify.sourceRowsToReview.missingPremiumNameAccess[0], 2, 'Missing premium row must map to its original sheet row.');
assert.equal(JSON.stringify(driveVerifyFixtures.canonical({z:1,a:{y:2,x:3}})), '{"a":{"x":3,"y":2},"z":1}',
  'Canonical JSON normalization must make object-key order deterministic.');
assert.equal(driveVerifyFixtures.sameTimestamp('2026-12-21T00:00:00+06:00', '2026-12-20T18:00:00.000Z'), true,
  'Timestamp comparisons must normalize equivalent timezone representations.');
assert.equal(driveVerifyFixtures.sameTimestamp('2026-12-21T00:00:00+06:00', '2026-12-21T00:00:00.000Z'), false,
  'Timestamp comparisons must detect genuinely different instants.');



assert.ok(globalLeague.includes('profileMirrorPromise = Promise.resolve(true);'), 'Supabase profile updates must not write a Firestore mirror.');
assert.ok(applyProfile.includes('user.questionsPracticed != null') && applyProfile.includes('Number(profile.questionsPracticed)||0'),
  'Partial leaderboard rows must not reset the canonical unique-question count.');
assert.ok(applyProfile.includes('user.monthlyRP != null || user.monthlyRankPoints != null') && applyProfile.includes('Number(profile.monthlyRP)||0'),
  'Partial leaderboard rows must not reset current-month RP.');
assert.ok(applyProfile.includes('Number(profile.highestWeeklyRP)||0') && applyProfile.includes('Number(profile.highestMonthlyRP)||0'),
  'Partial leaderboard rows must preserve historical period RP records.');
assert.match(edgeBackend, /Number\(event\.total_rp_delta \?\? event\.rp_delta\)/,
  'Progress snapshots must use canonical total_rp_delta, not legacy PB-only rp_delta.');
assert.match(edgeBackend, /row\.question_id\|\|row\.question_key/,
  'Unique question count must use canonical question IDs and fall back to question keys.');
assert.match(edgeBackend, /date\.getUTCDay\(\)\+1/,
  'Progress snapshot weekly boundaries must match the Saturday-start leaderboard period.');
assert.match(periodMigration, /sum\(greatest\(0,coalesce\(l\.total_rp_delta,l\.rp_delta\)\)\)/,
  'Weekly and monthly leaderboard totals must ignore legacy RP-only conversion rows.');
assert.ok(app.includes("action: 'profile'") || app.includes('MedGlobalLeague.getProfile'), 'Profile hydration must prefer the Supabase profile API.');
const legacySyncStart = app.indexOf('async syncFirebaseStudentProfile(fields = {})');
const legacySyncEnd = app.indexOf('\n    getDemoLeaderboardRows()', legacySyncStart);
assert.ok(legacySyncStart >= 0 && legacySyncEnd > legacySyncStart, 'Legacy profile sync entry point must remain available.');
const legacySync = app.slice(legacySyncStart, legacySyncEnd);
assert.ok(legacySync.includes('window.MedGlobalLeague.updateProfile(safeFields)'), 'Legacy profile sync must persist through canonical Supabase profile API.');
assert.ok(legacySync.includes('Profile changes were not confirmed by the server.'), 'Legacy profile sync must reject unconfirmed local-only updates.');
assert.ok(legacySync.includes('Firebase Auth display name mirror failed'), 'Secondary Firebase Auth mirror failure must not undo a confirmed Supabase profile save.');

assert.ok(app.includes('mat_supabase_profile_import_v1_'), 'Legacy Firestore profile data must be imported only once per account.');
assert.ok(app.includes('window.MedGlobalLeague.updateProfile(patch)'), 'Legacy profile fields must be copied into Supabase before the migration marker is set.');
assert.ok(!app.includes("setDoc(doc(this.firestore, 'students'"), 'New registrations must not write new Firestore profile documents.');
assert.ok(app.includes("window.MedGlobalLeague.getNotificationState"), 'Cross-device notification state must use Supabase.');
assert.ok(!app.includes("getDoc(doc(db, 'studentActivityNotificationStates'"), 'Notification state must no longer be read from Firestore.');
console.log('Profile/background refresh and Drive sync regression tests passed: Supabase-canonical profiles, one-time legacy import, private fields, privacy-safe snapshots, Supabase notification state, throttled refresh, offline recovery, read-only preflight, duplicate-key protection, post-sync reconciliation and empty-snapshot guards.');
