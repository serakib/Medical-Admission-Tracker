/**
 * Medical Admission Tracker — standalone Google Apps Script backend.
 *
 * Storage: Google Drive Students is the canonical identity/profile source.
 * Supabase stores account state, exams, reward/RP ledgers, friends, likes,
 * promo records, notifications and other operational data. Legacy Sheets are
 * copied once through MAT_supabaseMigrateLegacyData() and retained as backup.
 *
 * Deployment: configure the required Script Properties, run setupBackend(), then
 * deploy a new Web App version. The site uses Firebase ID tokens for registered
 * users and guestToken for guest sessions.
 */

const MAT_CONFIG = Object.freeze({
  PROFILE_SPREADSHEET_ID: '19tbpEbzHO-iO8cmG-Ad_tcPvx3c0W3Mw_3UjyyLc3GE',
  EXAM_SPREADSHEET_ID: '1KGTY-CrbIPNlcxu_5E6yWRUaiwNMlibkDG_5boswmSg',
  PROFILE_TAB: 'Sheet1', // Canonical student profile sheet shared with Drive sync
  EXAM_TAB: 'ExamAttempts',
  TIME_ZONE: 'Asia/Dhaka',
  ACTIVITY_DAILY_LIMIT: 20,
  LEADERBOARD_SIZE: 100,
  TOP_ACTIVITY_SIZE: 10,
  TRIGGER_MINUTES: 5,
  WEEKLY_DEMOTION_HOUR: 1,
  MONTHLY_REVIEW_HOUR: 1
});

// Public, non-secret version/capability metadata for deployment verification.
const MAT_API_VERSION = '2026.12.21.1';
const MAT_API_CAPABILITIES = Object.freeze([
  'short-lived-shared-supabase-read-cache',
  'short-lived-firebase-token-verification-cache',
  'firebase-token-auth',
  'shared-site-like-count',
  'site-likes-per-authenticated-account-and-visitor',
  'site-likes-authenticated-read-via-post',
  'unique-attempted-question-id-sync',
  'permanent-account-deletion-cleans-all-user-ledger-and-friend-records',
  'persistent-guest-accounts',
  'guest-creation-requires-name-college-batch-confirmation',
  'guest-logout-restorable-while-token-valid',
  'total-rp-is-cumulative-lifetime-rp-never-weekly-reset',
  'server-profile-management',
  'exam-rewards-idempotency',
  'full-rp-all-exam-modes-and-question-counts',
  'final-score-5-rp-8-xp-all-modes-including-practice',
  'weighted-pb-for-30-plus-question-exams',
  'pb-only-above-40-percent-no-extra-multiplier',
  'exam-pb-auto-converts-to-rp-after-two-hours',
  'permanent-pb-from-non-exam-sources',
  'monthly-activity-log-cleanup-preserves-user-and-exam-data',
  'account-configurable-pending-friends-leaderboard',
  'monthly-weekly-and-friends-leaderboards',
  'leaderboard-last-active-timestamp',
  'public-profile-privacy-and-expiring-notes',
  'messenger-style-live-presence-heartbeat',
  'public-profile-interests-and-expiring-status',
  'owner-controlled-public-study-activity-summary',
  'owner-profile-data-sync-and-privacy-safe-leaderboard',
  'monthly-rp-ledger-and-monthly-leaderboard',
  'independent-weekly-monthly-rank-progression','date-window-weekly-monthly-rp-ledgers','monthly-rank-review-safe-zone-promotion-and-demotion',
  'student-search-and-friend-requests',
  'daily-streak-sync',
  'top-ten-activity-telegram-queue',
  'daily-weekly-promotion-zone-check-asia-dhaka',
  'weekly-hard-reset-bronze-v-zero-rp-asia-dhaka',
  'weekly-only-rank-promotion-ledger',
  'immediate-rank-promotion',
  'immediate-weekly-and-monthly-rank-promotion-on-committed-rp-event',
  'weekly-full-tier-immediate-promotion',
  'expired-guest-cleanup',
  'guest-account-72-hour-pending-deletion-and-cancellation',
  'guest-deletion-audit-and-super-admin-deadline-management',
  'guest-cleanup-weekly-rp-zero',
  'weekly-rp-ledger-includes-committed-exams-and-rp-events',
  'rank-change-sets-target-rank-basic-rp-no-bonus',
  'weekly-rank-review-daily-promotion-plus-unconditional-weekly-reset',
  'canonical-main-rank-weekly-promotion-threshold',
  'highest-weekly-rp-profile-stat',
  'monthly-rp-profile-stat',
  'highest-monthly-rp-profile-stat',
  'live-highest-weekly-rp-sync',
  'immediate-promotion-no-extra-rp-bonus',
  'single-step-rank-promotion',
  'single-immortal-final-rank-no-promotion-zone',
  'bronze-v-weekly-rp-zero',
  'admin-bootstrap-status',
  'verified-firebase-admin-authorization',
  'admin-suspension-expiry-metadata-persistence',
  'weekly-leaderboard-zero-rp-bronze-v-display',
  'super-admin-script-property-configuration',
  'admin-member-management',
  'super-admin-only-admin-management',
  'admin-promo-redemption-status',
  'super-admin-admin-only-promo-toggle',
  'global-promo-code-configuration',
  'member-specific-promo-code-configuration',
  'admin-promo-target-management',
  'admin-only-fixed-promo-code',
  'super-admin-master-promo-reward-limit-period-editing',
  'server-side-promo-redemption-limits-and-ledger',
  'daily-promo-one-redemption-per-dhaka-calendar-day',
  'drive-students-profile-sync-to-supabase',
  'drive-admin-and-premium-access-mirror-sync',
  'supabase-monthly-sent-activity-cleanup-preserves-legacy-sheet-data',
  'supabase-operational-storage-drive-students-profile-only',
  'supabase-exams-rewards-friends-notifications-likes-and-promo-ledgers',
  'supabase-copy-only-legacy-migration-with-verification'
]);

const MAT_STUDENT_HEADERS = [
  'UserID', 'Name', 'AccountType', 'Email', 'College', 'Batch', 'Avatar',
  'XP', 'RP', 'RankProgressVersion', 'WeeklyRank', 'WeeklyRankRP', 'WeeklyRankPeriodStart', 'MonthlyRank', 'MonthlyRankRP', 'MonthlyRankPeriodStart', 'LastMonthlyRankResetMonth', 'PB', 'PBEntries', 'TotalRP', 'Level', 'Rank', 'CreatedAt', 'UpdatedAt',
  'SignupTelegramSent', 'GuestTokenHash', 'LastSeenAt', 'LastError', 'LastRewardAttemptID',
  'LastWeeklyDemotionWeek', 'LastMonthlyRankReviewMonth', 'HighestWeeklyRP', 'HighestMonthlyRP', 'Streak', 'HighestStreak', 'LastStreakActivityDate', 'StreakActivityDates', 'GuestZeroRPAt', 'FriendsIncludePending', 'GuestDeletionRequestedAt', 'GuestDeletionScheduledAt', 'GuestDeletionReason', 'LastWeeklyPromotionReviewDate', 'LastWeeklyRankResetWeek', 'LastMonthlyRankReviewWeek', 'PromoPB', 'ShowGoldName', 'Bio', 'Address', 'ShowBio', 'ShowAddress', 'ProfileNote', 'ProfileNoteExpiresAt', 'Interests', 'ProfileStatus', 'ProfileStatusExpiresAt', 'ShowStudySummary'
];

// Exam records and queued activity notifications share this one tab to keep
// the backend to two spreadsheets and two principal tabs.
const MAT_FRIENDS_TAB = 'StudentFriends';
const MAT_FRIEND_HEADERS = [
  'RecordID', 'RecordType', 'UserA', 'UserB', 'FromUserID', 'ToUserID',
  'FromName', 'FromCollege', 'FromBatch', 'ToName', 'Status', 'CreatedAt', 'UpdatedAt'
];

const MAT_EXAM_HEADERS = [
  'RecordType', 'AttemptID', 'UserID', 'ExamMode', 'Subject', 'ExamYear', 'TimeUsed', 'TotalQuestions', 'Correct',
  'Wrong', 'Score', 'XPEarned', 'RPEarned', 'PBEarned', 'RankBefore', 'RankAfter',
  'SubmittedAt', 'ActivityID', 'ActivityCreatedAt', 'ActivityMessage',
  'NotificationStatus', 'SentAt', 'RetryCount', 'LastError', 'RewardStatus', 'QuestionIDs'
];

// Keep server rank progression aligned with the existing Achievement Vault trophy order.
// Named tiers through Mythic have five sub-ranks; Immortal is one terminal rank.
const MAT_RANKS = Object.freeze([
  'Bronze V', 'Bronze IV', 'Bronze III', 'Bronze II', 'Bronze I',
  'Silver V', 'Silver IV', 'Silver III', 'Silver II', 'Silver I',
  'Gold V', 'Gold IV', 'Gold III', 'Gold II', 'Gold I',
  'Platinum V', 'Platinum IV', 'Platinum III', 'Platinum II', 'Platinum I',
  'Emerald V', 'Emerald IV', 'Emerald III', 'Emerald II', 'Emerald I',
  'Diamond V', 'Diamond IV', 'Diamond III', 'Diamond II', 'Diamond I',
  'Master V', 'Master IV', 'Master III', 'Master II', 'Master I',
  'Grandmaster V', 'Grandmaster IV', 'Grandmaster III', 'Grandmaster II', 'Grandmaster I',
  'Legend V', 'Legend IV', 'Legend III', 'Legend II', 'Legend I',
  'Mythic V', 'Mythic IV', 'Mythic III', 'Mythic II', 'Mythic I',
  'Immortal'
]);

const MAT_TOP10_PROPERTY = 'MAT_TOP10_ALLTIME_SNAPSHOT_V1';
const MAT_WEEKLY_DEMOTION_PROPERTY = 'MAT_WEEKLY_DEMOTION_PROCESSED_WEEK_V1';
const MAT_RANK_PROGRESS_VERSION = 2;
const MAT_LOCK_WAIT_MS = 20000;

/* ------------------------------ Web entry points ------------------------------ */

function doGet(e) {
  try {
    const action = String((e && e.parameter && e.parameter.action) || 'health');
    if (action === 'health' || action === 'capabilities') return matJson_(matApiHealth_());
    if (action === 'siteLikes') {
      return matJson_(matGetSiteLikes_(e.parameter || {}));
    }
    if (action === 'leaderboard' || action === 'getLeaderboard') {
      return matJson_(matGetLeaderboard_(String((e.parameter && e.parameter.period) || 'monthly'), String((e.parameter && e.parameter.ids) || ''), String((e.parameter && e.parameter.includeIds) || '')));
    }
    return matJson_({ success: false, error: 'Use POST for this action.' });
  } catch (err) {
    return matJson_({ success: false, error: matErrorText_(err) });
  }
}

function doPost(e) {
  let payload = {};
  try {
    const raw = e && e.postData && e.postData.contents;
    if (raw) payload = JSON.parse(raw);
    else if (e && e.parameter) payload = e.parameter;
    const action = String(payload.action || '').trim();
    return matJson_(matDispatch_(action, payload));
  } catch (err) {
    return matJson_({ success: false, error: matErrorText_(err) });
  }
}

function matDispatch_(action, p) {
  switch (action) {
    case 'health':
    case 'capabilities':
      return matApiHealth_();
    case 'setupBackend':
      // This action intentionally does not run over the public API.
      throw new Error('Run setupBackend() manually from the Apps Script editor.');
    case 'siteLikes':
      return matGetSiteLikes_(p || {});
    case 'setSiteLike':
      return matSetSiteLike_(p || {});
    case 'submitIssueReport':
      return matSubmitIssueReport_(p || {});
    case 'createGuest':
    case 'guestCreate':
      return matCreateGuest_(p || {});
    case 'registerUser':
    case 'signup':
    case 'login':
      return matRegisterUser_(p || {});
    case 'profile':
    case 'getProfile':
      return matGetProfile_(p || {});
    case 'getPublicProfile':
      return matGetPublicProfile_(p || {});
    case 'presenceHeartbeat':
      return matPresenceHeartbeat_(p || {});
    case 'publishProfileNote':
      return matPublishProfileNote_(p || {});
    case 'progress':
    case 'getProgress':
      return matGetProgress_(p || {});
    case 'syncStreak':
      return matSyncStreak_(p || {});
    case 'convertPB':
      return matConvertPB_(p || {});
    case 'getPromoInfo': return matGetPromoInfo_(p || {});
    case 'redeemPromoCode': return matRedeemPromoCode_(p || {});
    case 'adminBootstrapStatus': return matAdminBootstrapStatus_(p || {});
    case 'adminListMembers': return matAdminListMembers_(p || {});
    case 'adminListGuestDeletionTargets': return matAdminListGuestDeletionTargets_(p || {});
    case 'adminCreateGuestDeletionRequest': return matAdminCreateGuestDeletionRequest_(p || {});
    case 'adminListGuestDeletionRequests': return matAdminListGuestDeletionRequests_(p || {});
    case 'adminResolveGuestDeletionRequest': return matAdminResolveGuestDeletionRequest_(p || {});
    case 'adminCancelGuestDeletion': return matAdminCancelGuestDeletion_(p || {});
    case 'adminExtendGuestDeletion': return matAdminExtendGuestDeletion_(p || {});
    case 'adminListGuestDeletionAudit': return matAdminListGuestDeletionAudit_(p || {});
    case 'adminDeleteGuestDeletionAudit': return matAdminDeleteGuestDeletionAudit_(p || {});
    case 'adminListPremiumNameAccess': return matAdminListPremiumNameAccess_(p || {});
    case 'adminSetPremiumNameAccess': return matAdminSetPremiumNameAccess_(p || {});
    case 'adminAddMember': return matAdminAddMember_(p || {});
    case 'adminRemoveMember': return matAdminRemoveMember_(p || {});
    case 'adminSuspendMember': return matAdminSuspendMember_(p || {});
    case 'adminReactivateMember': return matAdminReactivateMember_(p || {});
    case 'adminPromoStatus': return matAdminPromoStatus_(p || {});
    case 'adminSetUnlimitedEnabled': return matAdminSetUnlimitedEnabled_(p || {});
    case 'adminSaveFixedPromoCode': return matAdminSaveFixedPromoCode_(p || {});
    case 'adminGetPromoConfig': return matAdminGetPromoConfig_(p || {});
    case 'adminSavePromoConfig': return matAdminSavePromoConfig_(p || {});
    case 'adminListPromoTargets': return matAdminListPromoTargets_(p || {});
    case 'adminSaveMemberPromo': return matAdminSaveMemberPromo_(p || {});
    case 'adminDeleteMemberPromo': return matAdminDeleteMemberPromo_(p || {});
    case 'setGoldNameVisibility': return matSetGoldNameVisibility_(p || {});
    case 'updateProfile':
    case 'saveProfile':
      return matUpdateProfile_(p || {});
    case 'leaderboard':
    case 'getLeaderboard':
      return matGetLeaderboard_(String((p && p.period) || 'monthly'), p && p.userIds, p && p.includeUserIds);
    case 'getAccountSettings':
      return matGetAccountSettings_(p || {});
    case 'saveAccountSettings':
      return matSaveAccountSettings_(p || {});
    case 'searchStudents':
      return matSearchStudents_(p || {});
    case 'friendConnections':
      return matFriendConnections_(p || {});
    case 'sendFriendRequest':
      return matSendFriendRequest_(p || {});
    case 'acceptFriendRequest':
      return matResolveFriendRequest_(p || {}, 'accepted');
    case 'rejectFriendRequest':
      return matResolveFriendRequest_(p || {}, 'rejected');
    case 'cancelFriendRequest':
      return matResolveFriendRequest_(p || {}, 'cancelled');
    case 'removeFriend':
      return matRemoveFriend_(p || {});
    case 'deleteAccount':
      return matDeleteAccount_(p || {});
    case 'requestGuestDeletion':
      return matRequestGuestDeletion_(p || {});
    case 'cancelGuestDeletion':
      return matCancelGuestDeletion_(p || {});
    case 'submitExam':
    case 'recordExam':
    case 'gameEnd': // compatibility action name only; uses Medical-only rewards.
      return matSubmitExam_(p || {});
    case 'processPendingActivityNotifications':
      throw new Error('This action is trigger-only and cannot be called through the public API.');
    default:
      throw new Error('Unknown action.');
  }
}

/* ------------------------------- Site feedback ------------------------------- */

const MAT_SITE_LIKES_TAB = 'SiteLikes';
const MAT_SITE_LIKES_HEADERS = ['VisitorHash', 'Liked', 'CreatedAt', 'UpdatedAt'];

function matGetSiteLikesSheet_() {
  return matEnsureSheet_(
    MAT_CONFIG.PROFILE_SPREADSHEET_ID,
    MAT_SITE_LIKES_TAB,
    MAT_SITE_LIKES_HEADERS,
    ['VisitorHash']
  );
}

function matSiteLikesSnapshot_(visitorHash) {
  const sheet = matGetSiteLikesSheet_();
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return { success: true, count: 0, liked: false };

  const rows = sheet.getRange(2, 1, lastRow - 1, MAT_SITE_LIKES_HEADERS.length).getValues();
  let count = 0;
  let liked = false;
  rows.forEach(function (row) {
    const isLiked = row[1] === true || String(row[1]).toLowerCase() === 'true';
    if (!isLiked) return;
    count += 1;
    if (visitorHash && String(row[0]) === visitorHash) liked = true;
  });
  return { success: true, count: count, liked: liked };
}

function matSiteLikeIdentityHash_(p) {
  p = p || {};
  const hasAccountCredential = !!String(p.idToken || p.firebaseIdToken || p.guestToken || '').trim();
  if (hasAccountCredential) {
    const user = matAuthenticate_(p);
    const accountType = String(user.AccountType || '').toUpperCase();
    const userId = String(user.UserID || '').trim();
    if (!userId || (accountType !== 'REGISTERED' && accountType !== 'GUEST')) {
      throw new Error('A valid Guest or Registered account is required to like.');
    }
    return matSha256_('account:' + accountType + ':' + userId);
  }

  const visitorId = String(p.visitorId || '').trim();
  if (!/^(?:[a-f0-9]{32}|[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})$/i.test(visitorId)) {
    throw new Error('A valid visitor identifier is required.');
  }
  return matSha256_(visitorId);
}

function matGetSiteLikes_(p) {
  const identityHash = matSiteLikeIdentityHash_(p);
  const lock = LockService.getScriptLock();
  lock.waitLock(MAT_LOCK_WAIT_MS);
  try {
    return matSiteLikesSnapshot_(identityHash);
  } finally {
    lock.releaseLock();
  }
}

function matSetSiteLike_(p) {
  p = p || {};
  if (typeof p.liked !== 'boolean') throw new Error('Like state must be true or false.');
  const identityHash = matSiteLikeIdentityHash_(p);
  const lock = LockService.getScriptLock();
  lock.waitLock(MAT_LOCK_WAIT_MS);
  try {
    const sheet = matGetSiteLikesSheet_();
    const now = matNowIso_();
    const lastRow = sheet.getLastRow();
    let targetRow = 0;
    let createdAt = now;
    if (lastRow >= 2) {
      const rows = sheet.getRange(2, 1, lastRow - 1, MAT_SITE_LIKES_HEADERS.length).getValues();
      for (let i = 0; i < rows.length; i += 1) {
        if (String(rows[i][0]) !== identityHash) continue;
        targetRow = i + 2;
        createdAt = rows[i][2] || now;
        break;
      }
    }
    if (targetRow) {
      sheet.getRange(targetRow, 2, 1, 3).setValues([[p.liked, createdAt, now]]);
    } else if (p.liked) {
      sheet.appendRow([identityHash, p.liked, now, now]);
    }
    const snapshot = matSiteLikesSnapshot_(identityHash);
    snapshot.liked = p.liked;
    return snapshot;
  } finally {
    lock.releaseLock();
  }
}

/* --------------------------- One-time initial setup --------------------------- */

/**
 * Run this function ONCE manually from Apps Script.
 * It checks the two provided spreadsheets, adds missing headers without clearing
 * existing cells, seeds the Top-10 baseline, and installs notification, daily
 * Weekly Promotion Zone check, and monthly rank-review triggers. It never clears existing rows.
 */
function setupBackend() {
  const studentsSheet = matGetStudentsSheet_();
  const examsSheet = matGetExamSheet_();
  const friendsSheet = matGetFriendsSheet_();
  const siteLikesSheet = matGetSiteLikesSheet_();
  matInitializeTop10Snapshot_();

  const triggers = ScriptApp.getProjectTriggers();
  const hasQueueTrigger = triggers.some(function (t) {
    return t.getHandlerFunction() === 'processPendingActivityNotifications';
  });
  if (!hasQueueTrigger) {
    ScriptApp.newTrigger('processPendingActivityNotifications')
      .timeBased()
      .everyMinutes(MAT_CONFIG.TRIGGER_MINUTES)
      .create();
  }
  triggers.forEach(function (t) {
    if (t.getHandlerFunction() === 'processMaturedExamPBs') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('processMaturedExamPBs')
    .timeBased()
    .everyMinutes(1)
    .create();
  const hasGuestCleanupTrigger = triggers.some(function (t) {
    return t.getHandlerFunction() === 'cleanupExpiredGuestAccounts';
  });
  if (!hasGuestCleanupTrigger) {
    ScriptApp.newTrigger('cleanupExpiredGuestAccounts')
      .timeBased()
      .everyHours(1)
      .create();
  }
  // Keep one daily weekly-rank review trigger. Sunday-Friday checks promotions;
  // Saturday performs the unconditional new-week Bronze V / 0 RP reset.
  triggers.forEach(function (t) {
    if (t.getHandlerFunction() === 'processWeeklyRankDemotions' ||
        t.getHandlerFunction() === 'processDailyWeeklyPromotionReview') {
      ScriptApp.deleteTrigger(t);
    }
  });
  ScriptApp.newTrigger('processDailyWeeklyPromotionReview')
    .timeBased()
    .everyDays(1)
    .atHour(MAT_CONFIG.WEEKLY_DEMOTION_HOUR)
    .inTimezone(MAT_CONFIG.TIME_ZONE)
    .create();
  // Review the Monthly leaderboard Safe Zone weekly, after the Saturday Weekly Hard Reset.
  triggers.forEach(function (t) {
    if (t.getHandlerFunction() === 'processMonthlyRankReview') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('processMonthlyRankReview')
    .timeBased()
    .everyWeeks(1)
    .onWeekDay(ScriptApp.WeekDay.SATURDAY)
    .atHour(2)
    .inTimezone(MAT_CONFIG.TIME_ZONE)
    .create();
  triggers.forEach(function (t) {
    if (t.getHandlerFunction() === 'processMonthlyRankHardReset') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('processMonthlyRankHardReset')
    .timeBased()
    .onMonthDay(1)
    .atHour(1)
    .inTimezone(MAT_CONFIG.TIME_ZONE)
    .create();
  triggers.forEach(function (t) {
    if (t.getHandlerFunction() === 'cleanupMonthlyActivityLogs') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('cleanupMonthlyActivityLogs')
    .timeBased()
    .onMonthDay(1)
    .atHour(2)
    .inTimezone(MAT_CONFIG.TIME_ZONE)
    .create();

  const result = {
    success: true,
    message: 'Backend initialized. Review the execution log and then deploy as a Web app.',
    studentsSpreadsheet: MAT_CONFIG.PROFILE_SPREADSHEET_ID,
    studentsTab: studentsSheet.getName(),
    examsSpreadsheet: MAT_CONFIG.EXAM_SPREADSHEET_ID,
    examsTab: examsSheet.getName(),
    friendsTab: friendsSheet.getName(),
    siteLikesTab: siteLikesSheet.getName(),
    notificationLimit: MAT_CONFIG.ACTIVITY_DAILY_LIMIT,
    activityQueue: 'Persistent FIFO queue stored in ExamAttempts rows',
    weeklyRankReview: 'Sunday-Friday daily Promotion Zone review using current-week RP; Saturday about 01:00 Asia/Dhaka unconditionally resets every existing account to Bronze V and 0 current RP, regardless of Safe Zone; lifetime XP, TotalRP, PB, streaks and history are preserved',
    monthlyRankReview: 'Runs every Saturday at about 02:00 Asia/Dhaka; checks current-month RP against the Monthly Safe Zone and demotes at most one Main Rank when below threshold; no Promotion Zone. Monthly leaderboard data hard-resets at the month boundary.',
    monthlyActivityCleanup: 'Runs on the first day of each month at about 02:00 Asia/Dhaka; deletes only ACTIVITY log/notification rows from prior months. Student profiles, balances, exam history, friendships, and RP ledgers are preserved.'
  };
  Logger.log(JSON.stringify(result, null, 2));
  return result;
}

/**
 * Monthly retention cleanup: remove only transient leaderboard ACTIVITY rows
 * from months before the current Asia/Dhaka calendar month. Never touch EXAM
 * rows, Students, friend records, RP ledgers, or permanent account data.
 */
function cleanupMonthlyActivityLogs() {
  const props = PropertiesService.getScriptProperties();
  const baseUrl = String(props.getProperty('MAT_DRIVE_SUPABASE_URL') || '').trim().replace(/\/$/, '');
  const serviceKey = String(props.getProperty('MAT_DRIVE_SUPABASE_SERVICE_ROLE_KEY') || '').trim();
  if (!baseUrl || !serviceKey) {
    throw new Error('Supabase cleanup is not configured. Set MAT_DRIVE_SUPABASE_URL and MAT_DRIVE_SUPABASE_SERVICE_ROLE_KEY. Legacy sheet activity rows are preserved.');
  }
  // Supabase removes only sent activity events older than the Bangladesh
  // month boundary. Pending events, profiles, balances, exams and ledgers stay.
  const deleted = MAT_driveSyncRequest_(baseUrl, serviceKey,
    '/rest/v1/rpc/mat_cleanup_monthly_activity_events', 'post', {});
  return {
    success: true,
    storage: 'Supabase',
    deletedActivityEvents: Number(deleted || 0),
    legacySheetRowsDeleted: 0,
    preservedPendingEvents: true,
    preservedUserAndExamData: true
  };
}

/** Time-driven trigger target. Do not rename without updating setupBackend(). */
function processPendingActivityNotifications() {
  let result = null;
  try { result = matDrainActivityQueue_(); }
  catch (err) { Logger.log('Activity queue will retry: ' + matErrorText_(err)); }
  return result;
}

/** One-minute time-driven trigger: move matured exam PB into RP. */
function processMaturedExamPBs() {
  try { return matSettleMaturedExamPBs_(); }
  catch (err) {
    Logger.log('Exam PB-to-RP settlement will retry: ' + matErrorText_(err));
    throw err;
  }
}

/**
 * Daily weekly-rank review in Asia/Dhaka.
 * Sunday-Friday: evaluate the current week's Promotion Zone.
 * Saturday: close the completed Saturday-Friday week, record its high-water
 * mark, then reset EVERY existing account to Bronze V / 0 current RP.
 * Safe Zone status never exempts an account from the Saturday hard reset.
 * Lifetime XP, TotalRP, PB, streaks and historical records are preserved.
 */
function processDailyWeeklyPromotionReview() {
  const lock = LockService.getScriptLock();
  lock.waitLock(MAT_LOCK_WAIT_MS);
  try {
    const sheet = matGetStudentsSheet_();
    const today = matDateKey_(matNowIso_());
    const weekStart = matWeekStartKey_();
    const isSaturday = Utilities.formatDate(new Date(), MAT_CONFIG.TIME_ZONE, 'u') === '6';
    const reviewWeekStart = isSaturday ? matOffsetDateKey_(weekStart, -7) : weekStart;
    const reviewWeekEnd = isSaturday ? weekStart : '';
    const weeklyByUser = matGetWeeklyRPByUser_(reviewWeekStart, reviewWeekEnd);
    const students = matReadObjects_(sheet);
    const now = matNowIso_();
    let processed = 0, promoted = 0, reset = 0, alreadyReset = 0, alreadyChecked = 0, unchanged = 0;
    students.forEach(function (s) {
      const uid = String(s.UserID || '').trim();
      if (!uid || !s._rowNumber) return;
      if (isSaturday) {
        if (String(s.LastWeeklyRankResetWeek || '') === weekStart) { alreadyReset++; return; }
        const completedRP = Math.max(0, matFiniteNumber_(weeklyByUser[uid], 0));
        const high = Math.max(0, matFiniteNumber_(s.HighestWeeklyRP, 0), completedRP);
        matUpdateObjectRow_(sheet, s._rowNumber, {
          WeeklyRank: MAT_RANKS[0], WeeklyRankRP: 0, WeeklyRankPeriodStart: weekStart,
          HighestWeeklyRP: high, LastWeeklyPromotionReviewDate: today,
          LastWeeklyRankResetWeek: weekStart, UpdatedAt: now
        });
        reset++; processed++; return;
      }
      if (String(s.LastWeeklyPromotionReviewDate || '') === today) { alreadyChecked++; return; }
      const periodStart = String(s.WeeklyRankPeriodStart || '');
      let rank = periodStart === weekStart ? String(s.WeeklyRank || MAT_RANKS[0]) : MAT_RANKS[0];
      let rankRP = periodStart === weekStart ? Math.max(0, matFiniteNumber_(s.WeeklyRankRP, 0)) : 0;
      const earned = Math.max(0, matFiniteNumber_(weeklyByUser[uid], 0));
      const result = matPeriodRankPromotion_(rank, rankRP, earned);
      rank = result.rank; rankRP = result.rp;
      const high = Math.max(0, matFiniteNumber_(s.HighestWeeklyRP, 0), earned);
      matUpdateObjectRow_(sheet, s._rowNumber, {
        WeeklyRank: rank, WeeklyRankRP: rankRP, WeeklyRankPeriodStart: weekStart,
        HighestWeeklyRP: high, LastWeeklyPromotionReviewDate: today, UpdatedAt: now
      });
      promoted += result.promoted; unchanged += result.promoted ? 0 : 1; processed++;
    });
    return {success:true,reviewDate:today,weekStart:reviewWeekStart,currentWeekStart:weekStart,
      processed:processed,promoted:promoted,unchanged:unchanged,reset:reset,alreadyReset:alreadyReset,
      alreadyChecked:alreadyChecked,
      message:isSaturday?'Weekly hard reset completed. Weekly RP and Weekly Rank restarted at zero; Monthly progression was preserved.':'Daily Weekly Promotion Zone review completed using current-week RP only.'};
  } finally { lock.releaseLock(); }
}
function processMonthlyRankReview() {
  const lock = LockService.getScriptLock();
  lock.waitLock(MAT_LOCK_WAIT_MS);
  try {
    const sheet = matGetStudentsSheet_();
    const monthStart = matMonthStartKey_();
    const reviewWeek = matWeekStartKey_();
    const monthlyByUser = matGetMonthlyRPByUser_(monthStart, '');
    const students = matReadObjects_(sheet);
    const now = matNowIso_();
    let processed=0,promoted=0,demoted=0,unchanged=0,alreadyProcessed=0;
    students.forEach(function(s) {
      const uid=String(s.UserID||'').trim();
      if(!uid||!s._rowNumber) return;
      if(String(s.LastMonthlyRankReviewWeek||'')===reviewWeek){alreadyProcessed++;return;}
      let rank=String(s.MonthlyRankPeriodStart||'')===monthStart?String(s.MonthlyRank||MAT_RANKS[0]):MAT_RANKS[0];
      let rankRP=String(s.MonthlyRankPeriodStart||'')===monthStart?Math.max(0,matFiniteNumber_(s.MonthlyRankRP,0)):0;
      const earned=Math.max(0,matFiniteNumber_(monthlyByUser[uid],0));
      const index=Math.max(0,MAT_RANKS.indexOf(rank));
      const mainStart=Math.floor(index/5)*5;
      const safe=matMainRankSafeZoneThreshold_(mainStart);
      const promotion=matRankPromotionZoneThreshold_(mainStart);
      let outcome='unchanged';
      if(mainStart>0 && earned<safe){
        const target=Math.max(0,mainStart-5);
        rank=MAT_RANKS[target]; rankRP=matRankMilestoneCap_(target); outcome='demoted'; demoted++;
      } else if(mainStart<MAT_RANKS.length-1 && promotion>0 && earned>=promotion){
        const target=Math.min(MAT_RANKS.length-1,mainStart+5);
        rank=MAT_RANKS[target]; rankRP=matRankMilestoneCap_(target); outcome='promoted'; promoted++;
      } else { rankRP=Math.max(rankRP,earned); unchanged++; }
      matUpdateObjectRow_(sheet,s._rowNumber,{
        MonthlyRank:rank,MonthlyRankRP:rankRP,MonthlyRankPeriodStart:monthStart,
        LastMonthlyRankReviewWeek:reviewWeek,UpdatedAt:now
      });
      processed++;
    });
    return {success:true,monthReviewed:monthStart,reviewWeek:reviewWeek,processed:processed,
      promoted:promoted,demoted:demoted,unchanged:unchanged,alreadyProcessed:alreadyProcessed,
      message:'Monthly Safe Zone and Promotion Zone review completed using current-month RP only.'};
  } finally {lock.releaseLock();}
}
/**
 * Scheduled server-side cleanup. Inactive Guests with zero Weekly RP are
 * removed after 21 days; Guests with non-zero Weekly RP are removed after
 * 90 days. Registered accounts are never eligible.
 */
function cleanupExpiredGuestAccounts() {
  const lock = LockService.getScriptLock();
  lock.waitLock(MAT_LOCK_WAIT_MS);
  try {
    const nowMs = Date.now();
    const ninetyDaysMs = 90 * 24 * 60 * 60 * 1000;
    const twentyOneDaysMs = 21 * 24 * 60 * 60 * 1000;
    const studentsSheet = matGetStudentsSheet_();
    const students = matReadObjects_(studentsSheet);
    // The deletion branch is based on this week's earned RP, never lifetime RP
    // or the stored rank-progression RP.
    const weeklyRPByUser = matGetWeeklyRPByUser_();
    const expired = students.filter(function (student) {
      if (String(student.AccountType || '').toUpperCase() !== 'GUEST' || !student._rowNumber) return false;

      const scheduledDeletionMs = Date.parse(String(student.GuestDeletionScheduledAt || ''));
      if (Number.isFinite(scheduledDeletionMs) && scheduledDeletionMs > 0 && scheduledDeletionMs <= nowMs) return true;

      const lastSeenMs = Date.parse(String(student.LastSeenAt || student.CreatedAt || ''));
      if (!Number.isFinite(lastSeenMs) || lastSeenMs <= 0) return false;
      const weeklyRP = Math.max(0, matFiniteNumber_(weeklyRPByUser[String(student.UserID || '')], 0));

      if (weeklyRP === 0) {
        const zeroRpMs = Date.parse(String(student.GuestZeroRPAt || ''));
        const inactivityAnchor = Number.isFinite(zeroRpMs) && zeroRpMs > 0
          ? Math.max(zeroRpMs, lastSeenMs)
          : lastSeenMs;
        return nowMs - inactivityAnchor >= twentyOneDaysMs;
      }

      return nowMs - lastSeenMs >= ninetyDaysMs;
    });

    if (!expired.length) {
      return { success: true, deletedGuests: 0, message: 'No expired Guest accounts.' };
    }

    const expiredIds = new Set(expired.map(function (student) { return String(student.UserID || ''); }).filter(Boolean));
    const friendsSheet = matGetFriendsSheet_();
    const friendRows = matReadObjects_(friendsSheet);
    const friendRowNumbers = friendRows.filter(function (row) {
      const kind = String(row.RecordType || '').toUpperCase();
      if (kind === 'REQUEST') {
        return expiredIds.has(String(row.FromUserID || '')) || expiredIds.has(String(row.ToUserID || ''));
      }
      if (kind === 'FRIENDSHIP') {
        return expiredIds.has(String(row.UserA || '')) || expiredIds.has(String(row.UserB || ''));
      }
      return false;
    }).map(function (row) { return row._rowNumber; });
    const deletedFriendRows = matDeleteRows_(friendsSheet, friendRowNumbers);

    const examSheet = matGetExamSheet_();
    const examRows = matReadObjects_(examSheet);
    const examRowNumbers = examRows.filter(function (row) {
      if (matIsExamRecord_(row)) return expiredIds.has(String(row.UserID || ''));
      if (String(row.RecordType || '').toUpperCase() !== 'ACTIVITY') return false;
      const activityId = String(row.ActivityID || '');
      return Array.from(expiredIds).some(function (uid) {
        return activityId.indexOf('MAT-' + uid + '-') >= 0 || activityId.endsWith(':TOP10:' + uid);
      });
    }).map(function (row) { return row._rowNumber; });
    const deletedExamAndActivityRows = matDeleteRows_(examSheet, examRowNumbers);

    const deletedProfileRows = matDeleteRows_(studentsSheet, expired.map(function (student) { return student._rowNumber; }));
    matSaveTop10Snapshot_(matBuildTop10_());

    return {
      success: true,
      deletedGuests: expiredIds.size,
      deletedProfileRows: deletedProfileRows,
      deletedFriendRows: deletedFriendRows,
      deletedExamAndActivityRows: deletedExamAndActivityRows,
      message: 'Expired Guest account data permanently deleted.'
    };
  } finally {
    lock.releaseLock();
  }
}

function matCreateGuest_(p) {
  // A brand-new Guest account is created only after the visitor submits the required profile.
  const guestName = matCleanText_(p.name || '', 80);
  const guestCollege = matCleanText_(p.college || '', 120);
  const guestBatch = matCleanText_(p.batch || '', 40);
  // Reuse the current Guest if its persisted token was provided.
  const providedToken = String(p.guestToken || '').trim();
  if (providedToken) {
    const existing = matFindGuestByToken_(providedToken);
    if (!existing) {
      // A stale token must never silently create a replacement Guest session.
      // This prevents an expired/deleted Guest from being auto-replaced on reload.
      throw new Error('This Guest session is no longer available. A new Guest account will not be created automatically.');
    }
    matUpdateLastSeen_(existing);
    const latest = matFindStudentById_(existing.UserID) || existing;
    return { success: true, user: matPublicProfile_(latest, true), guestToken: providedToken, existing: true, deletionPending: !!latest.GuestDeletionScheduledAt };
  }

  if (!guestName || !guestCollege || !guestBatch) {
    throw new Error('নতুন Guest account তৈরির জন্য নাম, College ও Batch পূরণ করুন।');
  }

  const lock = LockService.getScriptLock();
  lock.waitLock(MAT_LOCK_WAIT_MS);
  let created;
  try {
    const now = matNowIso_();
    const guestToken = Utilities.getUuid() + '-' + Utilities.getUuid();
    const guestId = 'guest_' + Utilities.getUuid().replace(/-/g, '').toLowerCase();
    const randomNumber = Math.floor(1000 + Math.random() * 9000);
    const guest = {
      UserID: guestId,
      Name: matSheetSafeText_(guestName),
      AccountType: 'GUEST',
      Email: '',
      College: matSheetSafeText_(guestCollege),
      Batch: matSheetSafeText_(guestBatch),
      Avatar: '',
      XP: 0,
      RP: 0,
      TotalRP: 0,
      Level: 1,
      Rank: MAT_RANKS[0],
      CreatedAt: now,
      UpdatedAt: now,
      SignupTelegramSent: 'NOT_APPLICABLE',
      GuestTokenHash: matSha256_(guestToken),
      LastSeenAt: now,
      LastError: ''
    };
    const sheet = matGetStudentsSheet_();
    matAppendObject_(sheet, guest);
    created = { guest: guest, token: guestToken };
    matInitializeTop10Snapshot_();
  } finally {
    lock.releaseLock();
  }
  return {
    success: true,
    user: matPublicProfile_(created.guest, true),
    guestToken: created.token,
    existing: false
  };
}

function matFindGuestByToken_(token) {
  if (!token) return null;
  const hash = matSha256_(token);
  const rows = matReadObjects_(matGetStudentsSheet_());
  const row = rows.find(function (r) {
    return String(r.AccountType || '').toUpperCase() === 'GUEST' &&
      String(r.GuestTokenHash || '') === hash;
  });
  return row || null;
}

/* ------------------------- Firebase and student profiles ------------------------ */

function matRegisterUser_(p) {
  const idToken = String(p.idToken || p.firebaseIdToken || '').trim();
  if (!idToken) throw new Error('Firebase ID token is required for a registered account.');
  const firebaseUser = matVerifyFirebaseIdToken_(idToken);
  const userId = String(firebaseUser.localId || '');
  if (!userId) throw new Error('Firebase identity could not be verified.');

  const lock = LockService.getScriptLock();
  lock.waitLock(MAT_LOCK_WAIT_MS);
  let user;
  let isNew = false;
  let shouldRetrySignupAlert = false;
  try {
    const sheet = matGetStudentsSheet_();
    user = matFindStudentById_(userId);
    if (!user) {
      const now = matNowIso_();
      const email = String(firebaseUser.email || '').trim().slice(0, 180);
      const displayName = String(p.name || firebaseUser.displayName || '').trim();
      const safeDefault = email ? email.split('@')[0] : ('Medical Student ' + userId.slice(-4));
      const created = {
        UserID: userId,
        Name: matSheetSafeText_(matCleanText_(displayName || safeDefault, 80)),
        AccountType: 'REGISTERED',
        Email: email,
        College: matSheetSafeText_(matCleanText_(p.college || '', 120)),
        Batch: matSheetSafeText_(matCleanText_(p.batch || '', 40)),
        Avatar: matSheetSafeText_(matCleanText_(p.avatar || '', 500)),
        XP: 0,
        RP: 0,
        TotalRP: 0,
        Level: 1,
        Rank: MAT_RANKS[0],
        CreatedAt: now,
        UpdatedAt: now,
        SignupTelegramSent: 'PENDING',
        GuestTokenHash: '',
        LastSeenAt: now,
        LastError: '',
        Streak: 0,
        HighestStreak: 0,
        LastStreakActivityDate: '',
        StreakActivityDates: '[]'
      };
      matAppendObject_(sheet, created);
      user = matFindStudentById_(userId);
      isNew = true;
      shouldRetrySignupAlert = true;
      matInitializeTop10Snapshot_();
    } else {
      // Refresh only trusted identity metadata; never overwrite reward/rank fields
      // with values sent from the browser.
      const update = { LastSeenAt: matNowIso_(), UpdatedAt: matNowIso_() };
      if (firebaseUser.email) update.Email = String(firebaseUser.email).trim().slice(0, 180);
      matUpdateObjectRow_(matGetStudentsSheet_(), user._rowNumber, update);
      user = matFindStudentById_(userId);
      const status = String(user.SignupTelegramSent || '').toUpperCase();
      shouldRetrySignupAlert = status === 'PENDING' || status === 'FAILED';
    }
  } finally {
    lock.releaseLock();
  }

  // Signup notification is deliberately outside the activity daily limit.
  if (shouldRetrySignupAlert) matSendSignupNotification_(userId);
  user = matFindStudentById_(userId) || user;
  return {
    success: true,
    created: isNew,
    user: matPublicProfile_(user, true),
    message: isNew ? 'Registered profile created.' : 'Profile loaded.'
  };
}

function matVerifyFirebaseIdToken_(idToken) {
  idToken = String(idToken || '').trim();
  if (!idToken) throw new Error('Firebase ID token is required.');

  // A verified Firebase ID token is immutable. Reuse its verified identity for
  // a short window so every profile/progress/presence action does not spend
  // another Apps Script UrlFetch call on Identity Toolkit.
  var verificationCache = null;
  var verificationCacheKey = 'MAT_FB_VERIFIED_V1_' + matSha256_(idToken);
  try {
    verificationCache = CacheService.getScriptCache();
    var cachedUser = verificationCache.get(verificationCacheKey);
    if (cachedUser) {
      var parsedUser = JSON.parse(cachedUser);
      if (parsedUser && parsedUser.localId && parsedUser.disabled !== true) return parsedUser;
    }
  } catch (_) {}

  const apiKey = matScriptProperty_('FIREBASE_API_KEY');
  if (!apiKey) throw new Error('Script Property FIREBASE_API_KEY is not configured.');
  const url = 'https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=' + encodeURIComponent(apiKey);
  const response = UrlFetchApp.fetch(url, {
    method: 'post',
    contentType: 'application/json',
    payload: JSON.stringify({ idToken: idToken }),
    muteHttpExceptions: true
  });
  const status = response.getResponseCode();
  let body = {};
  try { body = JSON.parse(response.getContentText() || '{}'); } catch (_) {}
  if (status < 200 || status >= 300 || !body.users || !body.users.length) {
    throw new Error('Firebase token validation failed. Please sign in again.');
  }
  const user = body.users[0];
  if (!user.localId || user.disabled === true) throw new Error('Firebase account is invalid or disabled.');
  try {
    if (verificationCache) verificationCache.put(verificationCacheKey, JSON.stringify(user), 60);
  } catch (_) {}
  return user;
}

function matAuthenticate_(p) {
  p = p || {};
  const guestToken = String(p.guestToken || '').trim();
  if (guestToken) {
    const guest = matFindGuestByToken_(guestToken);
    if (!guest) throw new Error('Guest session expired or invalid. Create a new Guest session.');
    matUpdateLastSeen_(guest);
    return matFindStudentById_(guest.UserID) || guest;
  }
  const idToken = String(p.idToken || p.firebaseIdToken || '').trim();
  if (idToken) {
    const firebaseUser = matVerifyFirebaseIdToken_(idToken);
    const user = matFindStudentById_(String(firebaseUser.localId || ''));
    if (!user) throw new Error('Registered profile not found. Call registerUser once after login.');
    matUpdateLastSeen_(user);
    return matFindStudentById_(user.UserID) || user;
  }
  throw new Error('Authentication required: send Firebase idToken or guestToken.');
}

function matGetProfile_(p) {
  const user = matAuthenticate_(p);
  return { success: true, user: matPublicProfile_(user, true) };
}

function matPresenceHeartbeat_(p) {
  const user = matAuthenticate_(p || {});
  return {
    success: true,
    userId: String(user.UserID || ''),
    lastActiveAt: String(user.LastSeenAt || matNowIso_()),
    online: true
  };
}

function matGetPublicProfile_(p) {
  const userId = String(p && (p.userId || p.uid) || '').trim();
  if (!userId || userId.length > 140) throw new Error('Valid user ID is required.');
  const user = matFindStudentById_(userId);
  if (!user) throw new Error('এই Profile পাওয়া যায়নি।');
  const showBio = String(user.ShowBio || '').toUpperCase() === 'TRUE';
  const showAddress = String(user.ShowAddress || '').toUpperCase() === 'TRUE';
  const expiresAt = String(user.ProfileNoteExpiresAt || '');
  const expiresMs = expiresAt ? new Date(expiresAt).getTime() : 0;
  const note = expiresMs > Date.now() ? String(user.ProfileNote || '') : '';
  const statusExpiresAt = String(user.ProfileStatusExpiresAt || '');
  const statusExpiresMs = statusExpiresAt ? new Date(statusExpiresAt).getTime() : 0;
  const profileStatus = !statusExpiresAt || statusExpiresMs > Date.now() ? String(user.ProfileStatus || '') : '';
  let interests = [];
  try {
    const parsed = JSON.parse(String(user.Interests || '[]'));
    interests = Array.isArray(parsed) ? parsed.map(function (item) { return matCleanText_(item, 40); }).filter(Boolean).slice(0, 12) : [];
  } catch (_) {
    interests = String(user.Interests || '').split(',').map(function (item) { return matCleanText_(item, 40); }).filter(Boolean).slice(0, 12);
  }
  const showStudySummary = String(user.ShowStudySummary || '').toUpperCase() === 'TRUE';
  let studySummary = null;
  if (showStudySummary) {
    const attempts = matReadObjects_(matGetExamSheet_()).filter(function (row) {
      return matIsExamRecord_(row) &&
        String(row.UserID || '') === String(user.UserID || '') &&
        String(row.RewardStatus || '').toUpperCase() === 'COMMITTED';
    });
    const practiceCount = attempts.filter(function (row) {
      return /practice|অনুশীলন/i.test(String(row.ExamMode || ''));
    }).length;
    const xpPoints = Math.max(0, matFiniteNumber_(user.XP, 0));
    studySummary = {
      totalPractice: practiceCount,
      completedQuizzes: attempts.length,
      earnedPoints: xpPoints
    };
  }
  return {
    success: true,
    profile: {
      userId: String(user.UserID || ''),
      name: String(user.Name || 'Medical Student'),
      accountType: String(user.AccountType || 'GUEST'),
      avatar: String(user.Avatar || ''),
      college: String(user.College || ''),
      batch: String(user.Batch || ''),
      lastActiveAt: String(user.LastSeenAt || ''),
      bio: showBio ? String(user.Bio || '') : '',
      showBio: showBio,
      address: showAddress ? String(user.Address || '') : '',
      showAddress: showAddress,
      note: note,
      noteExpiresAt: note ? expiresAt : '',
      interests: interests,
      status: profileStatus,
      statusExpiresAt: profileStatus ? statusExpiresAt : '',
      studySummary: studySummary,
      showStudySummary: showStudySummary
    }
  };
}

function matPublishProfileNote_(p) {
  const user = matAuthenticate_(p);
  const note = matCleanText_(p && p.note, 500);
  if (!note) throw new Error('Note খালি রাখা যাবে না।');
  const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
  const lock = LockService.getScriptLock();
  lock.waitLock(MAT_LOCK_WAIT_MS);
  try {
    const fresh = matFindStudentById_(user.UserID);
    if (!fresh) throw new Error('Student profile not found.');
    matUpdateObjectRow_(matGetStudentsSheet_(), fresh._rowNumber, {
      ProfileNote: matSheetSafeText_(note),
      ProfileNoteExpiresAt: expiresAt,
      UpdatedAt: matNowIso_(),
      LastSeenAt: matNowIso_()
    });
  } finally {
    lock.releaseLock();
  }
  return { success: true, note: note, noteExpiresAt: expiresAt };
}

/**
 * Return progress history for the authenticated account from the server-side
 * ExamAttempts sheet. XP/RP remain sourced from the Students sheet; browser
 * localStorage is not trusted as the canonical progress record.
 */
function matFormatTimeUsed_(value) {
  if (value == null || value === '') return '—';
  if (value instanceof Date && !isNaN(value.getTime())) {
    const clock = Utilities.formatDate(value, MAT_CONFIG.TIME_ZONE, 'H:mm');
    const parts = clock.split(':');
    return String(Number(parts[0])) + ':' + String(parts[1] || '00').padStart(2, '0');
  }
  const raw = String(value).trim();
  // Defensive compatibility for records that already contain a serialized 1899 date.
  const legacy = raw.match(/1899.*?\b(\d{1,2}):(\d{2})(?::\d{2})?/);
  if (legacy) return String(Number(legacy[1])) + ':' + legacy[2];
  const duration = raw.match(/^(\d{1,3}):(\d{2})(?::\d{2})?$/);
  if (duration) return String(Number(duration[1])) + ':' + duration[2];
  return raw;
}

function matGetProgress_(p) {
  const user = matAuthenticate_(p);
  const userId = String(user.UserID || '');
  const attempts = matReadObjects_(matGetExamSheet_())
    .filter(function (row) {
      return matIsExamRecord_(row) &&
        String(row.UserID || '') === userId &&
        String(row.RewardStatus || '').toUpperCase() === 'COMMITTED';
    })
    .sort(function (a, b) {
      return String(b.SubmittedAt || '').localeCompare(String(a.SubmittedAt || ''));
    })
    .map(function (row) {
      const correct = Math.max(0, matFiniteNumber_(row.Correct, 0));
      const wrong = Math.max(0, matFiniteNumber_(row.Wrong, 0));
      const total = Math.max(0, matFiniteNumber_(row.TotalQuestions, 0));
      const answered = correct + wrong;
      const stamp = String(row.SubmittedAt || '');
      return {
        attemptId: String(row.AttemptID || ''),
        date: stamp ? Utilities.formatDate(new Date(stamp), MAT_CONFIG.TIME_ZONE, 'yyyy-MM-dd') : '',
        mode: String(row.ExamMode || 'Exam'),
        subject: String(row.Subject || '—'),
        year: String(row.ExamYear || ''),
        score: String(matFiniteNumber_(row.Score, 0).toFixed(2)),
        total: total,
        accuracy: (answered ? correct / answered * 100 : 0).toFixed(1) + '%',
        timeUsed: matFormatTimeUsed_(row.TimeUsed),
        questionIds: (function () {
          try {
            const ids = JSON.parse(String(row.QuestionIDs || '[]'));
            return Array.isArray(ids) ? Array.from(new Set(ids.map(function (id) { return String(id || '').trim(); }).filter(Boolean))).slice(0, 1000) : [];
          } catch (_) { return []; }
        })(),
        correct: correct,
        wrong: wrong,
        submittedAt: stamp
      };
    });
  return {
    success: true,
    user: matPublicProfile_(matFindStudentById_(userId) || user, true),
    attempts: attempts,
    completedExams: attempts.length,
    source: 'Supabase operational storage + Google Drive Students profile'
  };
}

/**
 * Merge offline daily activity into the authenticated student's existing streak record.
 * The sheet keeps the canonical list of activity dates; repeat sync requests are idempotent.
 */
function matSyncStreak_(p) {
  const user = matAuthenticate_(p);
  const today = matDateKey_(matNowIso_());
  const yesterday = matOffsetDateKey_(today, -1);
  const hasSubmittedStreak = p.streak != null && String(p.streak).trim() !== '' && Number.isFinite(Number(p.streak));
  const clientStreak = hasSubmittedStreak ? Math.max(0, Math.floor(Number(p.streak))) : 0;
  const clientHighest = Math.max(0, Math.floor(matFiniteNumber_(p.highestStreak, 0)));
  const rawClientLast = String(p.lastStreakActivityDate || '').trim();
  const parsedClientLast = matParseStreakDates_([rawClientLast], today);
  let incomingLast = parsedClientLast.length ? parsedClientLast[parsedClientLast.length - 1] : '';
  let incomingDates = matParseStreakDates_(p.streakActivityDates, today);
  if (incomingLast && incomingDates.indexOf(incomingLast) < 0) incomingDates.push(incomingLast);
  incomingDates = Array.from(new Set(incomingDates)).sort().slice(-366);

  const lock = LockService.getScriptLock();
  lock.waitLock(MAT_LOCK_WAIT_MS);
  let saved;
  let streak;
  let highestStreak;
  let latestDate;
  let activityDates;
  try {
    const fresh = matFindStudentById_(user.UserID);
    if (!fresh) throw new Error('Student profile not found.');
    const oldDates = matParseStreakDates_(fresh.StreakActivityDates, today);
    const oldLastList = matParseStreakDates_([fresh.LastStreakActivityDate], today);
    const oldLast = oldLastList.length ? oldLastList[oldLastList.length - 1] : (oldDates[oldDates.length - 1] || '');
    if (!incomingLast && incomingDates.length) incomingLast = incomingDates[incomingDates.length - 1];

    activityDates = Array.from(new Set(oldDates.concat(incomingDates))).sort().slice(-366);
    latestDate = activityDates.length ? activityDates[activityDates.length - 1] : '';
    const calculatedStreak = matStreakLength_(activityDates, today);
    const incomingIsNewestAndCurrent = !!incomingLast &&
      incomingLast >= oldLast &&
      (incomingLast === today || incomingLast === yesterday) &&
      hasSubmittedStreak;
    // The current streak sent by the device is authoritative when its last
    // activity date is current/recent. This also preserves a locally tracked
    // multi-day offline streak even if its older dates predate graph tracking.
    streak = incomingIsNewestAndCurrent ? clientStreak : calculatedStreak;
    highestStreak = Math.max(
      Math.max(0, Math.floor(matFiniteNumber_(fresh.HighestStreak, 0))),
      Math.max(0, Math.floor(matFiniteNumber_(fresh.Streak, 0))),
      clientHighest,
      streak
    );
    const update = {
      Streak: streak,
      HighestStreak: highestStreak,
      LastStreakActivityDate: latestDate,
      StreakActivityDates: JSON.stringify(activityDates),
      UpdatedAt: matNowIso_(),
      LastSeenAt: matNowIso_()
    };
    matUpdateObjectRow_(matGetStudentsSheet_(), fresh._rowNumber, update);
    saved = matFindStudentById_(user.UserID);
    if (!saved) throw new Error('Streak could not be read back from the Students sheet.');
  } finally {
    lock.releaseLock();
  }
  const finalUser = matPublicProfile_(saved, true);
  return {
    success: true,
    synced: true,
    streak: streak,
    highestStreak: highestStreak,
    lastStreakActivityDate: latestDate,
    streakActivityDates: activityDates,
    user: finalUser,
    source: 'Medical Sheets API'
  };
}

function matUpdateProfile_(p) {
  const user = matAuthenticate_(p);
  const allowed = ['name', 'college', 'batch', 'avatar', 'bio', 'address', 'showBio', 'showAddress', 'interests', 'status', 'statusExpiresAt', 'showStudySummary'];
  const update = { UpdatedAt: matNowIso_(), LastSeenAt: matNowIso_() };
  if (Object.prototype.hasOwnProperty.call(p, 'name')) {
    const value = matCleanText_(p.name, 80);
    if (value.length < 2) throw new Error('Name must contain at least 2 characters.');
    update.Name = matSheetSafeText_(value);
  }
  if (Object.prototype.hasOwnProperty.call(p, 'college')) update.College = matSheetSafeText_(matCleanText_(p.college, 120));
  if (Object.prototype.hasOwnProperty.call(p, 'batch')) update.Batch = matSheetSafeText_(matCleanText_(p.batch, 40));
  if (Object.prototype.hasOwnProperty.call(p, 'bio')) update.Bio = matSheetSafeText_(matCleanText_(p.bio, 500));
  if (Object.prototype.hasOwnProperty.call(p, 'address')) update.Address = matSheetSafeText_(matCleanText_(p.address, 160));
  if (Object.prototype.hasOwnProperty.call(p, 'showBio')) update.ShowBio = p.showBio === true ? 'TRUE' : 'FALSE';
  if (Object.prototype.hasOwnProperty.call(p, 'showAddress')) update.ShowAddress = p.showAddress === true ? 'TRUE' : 'FALSE';
  if (Object.prototype.hasOwnProperty.call(p, 'interests')) {
    let interests = Array.isArray(p.interests) ? p.interests : String(p.interests || '').split(',');
    interests = Array.from(new Set(interests.map(function (item) { return matCleanText_(item, 40); }).filter(Boolean))).slice(0, 12);
    update.Interests = JSON.stringify(interests);
  }
  if (Object.prototype.hasOwnProperty.call(p, 'status')) {
    update.ProfileStatus = matSheetSafeText_(matCleanText_(p.status, 160));
    let expiresAt = String(p.statusExpiresAt || '').trim();
    if (expiresAt) {
      const expiresMs = new Date(expiresAt).getTime();
      if (!Number.isFinite(expiresMs) || expiresMs <= Date.now() || expiresMs > Date.now() + 366 * 24 * 60 * 60 * 1000) {
        throw new Error('Status expiry অবশ্যই ভবিষ্যতের তারিখ হতে হবে এবং ১ বছরের মধ্যে হতে হবে।');
      }
      expiresAt = new Date(expiresMs).toISOString();
    }
    update.ProfileStatusExpiresAt = expiresAt;
  }
  if (Object.prototype.hasOwnProperty.call(p, 'showStudySummary')) {
    update.ShowStudySummary = p.showStudySummary === true ? 'TRUE' : 'FALSE';
  }
  if (Object.prototype.hasOwnProperty.call(p, 'avatar')) {
    const avatar = String(p.avatar == null ? '' : p.avatar).trim();
    if (avatar.length > 20000) throw new Error('Avatar image is too large to sync. Choose a smaller avatar image.');
    if (avatar && !/^https:\/\//i.test(avatar) && !/^data:image\/(?:webp|png);base64,[A-Za-z0-9+/=]+$/i.test(avatar) && !/^data:image\/svg\+xml;charset=utf-8,%3Csvg/i.test(avatar)) {
      throw new Error('Unsupported avatar image source. Choose an existing avatar or upload a supported image.');
    }
    update.Avatar = matSheetSafeText_(avatar);
  }
  if (!allowed.some(function (key) { return Object.prototype.hasOwnProperty.call(p, key); })) {
    throw new Error('No editable profile fields were supplied.');
  }

  let savedProfile;
  const lock = LockService.getScriptLock();
  lock.waitLock(MAT_LOCK_WAIT_MS);
  try {
    const fresh = matFindStudentById_(user.UserID);
    if (!fresh) throw new Error('Student profile not found.');
    matUpdateObjectRow_(matGetStudentsSheet_(), fresh._rowNumber, update);
    savedProfile = matFindStudentById_(user.UserID);
    if (!savedProfile) throw new Error('Updated profile could not be read back from the Students sheet.');
    if (Object.prototype.hasOwnProperty.call(p, 'avatar')) {
      const expectedAvatar = String(update.Avatar == null ? '' : update.Avatar);
      const actualAvatar = String(savedProfile.Avatar == null ? '' : savedProfile.Avatar);
      if (actualAvatar !== expectedAvatar) {
        throw new Error('Avatar write verification failed: check that the Students sheet has an Avatar column and deploy the latest backend version.');
      }
    }
  } finally {
    lock.releaseLock();
  }
  return { success: true, user: matPublicProfile_(savedProfile, true) };
}

function matSendSignupNotification_(userId) {
  // Claim the notification so concurrent login requests do not send duplicates.
  const lock = LockService.getScriptLock();
  lock.waitLock(MAT_LOCK_WAIT_MS);
  let user;
  try {
    user = matFindStudentById_(userId);
    if (!user) return false;
    const status = String(user.SignupTelegramSent || '').toUpperCase();
    if (status === 'SENT' || status === 'NOT_APPLICABLE') return status === 'SENT';
    if (status === 'SENDING') {
      const marker = String(user.LastError || '');
      const stamp = marker.indexOf('SIGNUP_SENDING_AT:') === 0 ? marker.slice('SIGNUP_SENDING_AT:'.length) : '';
      const started = stamp ? new Date(stamp).getTime() : 0;
      if (started && Date.now() - started < 10 * 60 * 1000) return false;
      // Recover a stale in-progress status after an Apps Script execution stopped.
    }
    matUpdateObjectRow_(matGetStudentsSheet_(), user._rowNumber, {
      SignupTelegramSent: 'SENDING', UpdatedAt: matNowIso_(), LastError: 'SIGNUP_SENDING_AT:' + matNowIso_()
    });
  } finally {
    lock.releaseLock();
  }

  let succeeded = false;
  let errorText = '';
  try {
    const message = [
      '🎓 Medical Admission Tracker — New registered user',
      'Name: ' + (user.Name || 'Unknown'),
      'Email: ' + (user.Email || 'Not provided'),
      'College: ' + (user.College || 'Not provided'),
      'Batch: ' + (user.Batch || 'Not provided'),
      'User ID: ' + user.UserID,
      'Created: ' + matFormatTime_(user.CreatedAt || matNowIso_()),
      'Account: REGISTERED'
    ].join('\n');
    matTelegramSend_(message); // No activity daily limit applies here.
    succeeded = true;
  } catch (err) {
    errorText = matErrorText_(err).slice(0, 450);
  }

  const finishLock = LockService.getScriptLock();
  finishLock.waitLock(MAT_LOCK_WAIT_MS);
  try {
    const latest = matFindStudentById_(userId);
    if (latest) matUpdateObjectRow_(matGetStudentsSheet_(), latest._rowNumber, {
      SignupTelegramSent: succeeded ? 'SENT' : 'PENDING',
      UpdatedAt: matNowIso_(),
      LastError: succeeded ? '' : errorText
    });
  } finally {
    finishLock.releaseLock();
  }
  return succeeded;
}

function matUpdateLastSeen_(user) {
  if (!user || !user._rowNumber) return;
  matUpdateObjectRow_(matGetStudentsSheet_(), user._rowNumber, { LastSeenAt: matNowIso_() });
}

/* ------------------------------ Exam submission ------------------------------- */

/** Calculates the performance-tier PB bonus for exams containing at least 30 questions. */
function matCalculateWeightedExamPB_(correct, wrong, totalQuestions) {
  const correctCount = matSafeNonNegativeInt_(correct, 'correctCount');
  const wrongCount = matSafeNonNegativeInt_(wrong, 'wrongCount');
  const total = matSafeNonNegativeInt_(totalQuestions, 'totalQuestions');
  if (total < 30) throw new Error('Weighted exam PB requires at least 30 questions.');
  if (correctCount + wrongCount > total) throw new Error('Correct + wrong cannot exceed totalQuestions.');

  // Match the exam result screen: each wrong answer deducts 0.25 marks.
  const finalScore = Math.max(0, correctCount - wrongCount * 0.25);
  // The first 40% is the qualifying baseline, not a PB-earning tier.
  // Only score above 40% earns PB, weighted by the band it falls into.
  const tiers = [
    { upTo: total * 0.50, multiplier: 2 },
    { upTo: total * 0.60, multiplier: 3 },
    { upTo: total * 0.70, multiplier: 4 },
    { upTo: total * 0.79, multiplier: 5 },
    { upTo: total, multiplier: 6 }
  ];
  let weightedScore = 0;
  let previousLimit = total * 0.40;
  tiers.forEach(function (tier) {
    const tierScore = Math.max(0, Math.min(finalScore, tier.upTo) - previousLimit);
    weightedScore += tierScore * tier.multiplier;
    previousLimit = tier.upTo;
  });
  // PB is a separate performance wallet; no extra multiplier and no RP changes.
  return Math.round(weightedScore);
}

function matParsePBEntries_(value) {
  try {
    const parsed = Array.isArray(value) ? value : JSON.parse(String(value || '[]'));
    if (!Array.isArray(parsed)) return [];
    return parsed.map(function (entry) {
      return {
        amount: Math.max(0, Math.floor(matFiniteNumber_(entry.amount, 0))),
        earnedAt: Math.max(0, matFiniteNumber_(entry.earnedAt, 0)),
        // Every PB entry in this ledger is exam-earned; fixed two-hour conversion.
        // Promo/reward PB lives separately in PromoPB and never expires.
        convertsAt: Math.max(0, matFiniteNumber_(entry.earnedAt, 0)) + 2 * 60 * 60 * 1000
      };
    }).filter(function (entry) { return entry.amount > 0; });
  } catch (_) { return []; }
}

/** Move exam-earned PB to server-side RP once its two-hour holding period ends. */
function matConvertMaturedExamPBToRP_(student, nowMs, sheet) {
  if (!student || !student._rowNumber) return 0;
  const entries = matParsePBEntries_(student.PBEntries);
  const remaining = [];
  let expired = 0;
  entries.forEach(function (entry) {
    if (entry.convertsAt > 0 && entry.convertsAt <= nowMs) expired += entry.amount;
    else remaining.push(entry);
  });
  if (!expired) return 0;
  student = matPrepareRankProgress_(student, sheet || matGetStudentsSheet_());
  const currentRP = Math.max(0, matFiniteNumber_(student.RP, 0));
  const lifetimeRP = Math.max(currentRP, matFiniteNumber_(student.TotalRP, currentRP));
  const rankResult = matApplyRankProgress_(String(student.Rank || MAT_RANKS[0]), currentRP, expired);
  matUpdateObjectRow_(sheet || matGetStudentsSheet_(), student._rowNumber, {
    RP: rankResult.rp,
    TotalRP: lifetimeRP + expired + rankResult.bonusRP,
    Rank: rankResult.rank,
    PB: remaining.reduce(function (sum, entry) { return sum + entry.amount; }, 0),
    PBEntries: JSON.stringify(remaining),
    UpdatedAt: matNowIso_()
  });
  matAppendRPEvent_(student.UserID, expired, 'EXAM-PB-TO-RP-' + String(student.UserID || '') + '-' + String(student._rowNumber) + '-' + String(Math.floor(nowMs / 1000)), matNowIso_());
  if (rankResult.bonusRP > 0) matAppendRPEvent_(student.UserID, rankResult.bonusRP, 'RANK-BONUS-EXAM-PB-TO-RP-' + String(student.UserID || '') + '-' + String(Math.floor(nowMs / 1000)), matNowIso_());
  return expired;
}

/** Settle matured exam PB and sync leaderboard/top-ten changes. */
function matSettleMaturedExamPBs_() {
  const lock = LockService.getScriptLock();
  lock.waitLock(MAT_LOCK_WAIT_MS);
  try {
    const sheet = matGetStudentsSheet_();
    const students = matReadObjects_(sheet);
    const oldSnapshot = matGetTop10Snapshot_();
    const nowMs = Date.now();
    let totalExpired = 0;
    students.forEach(function (student) {
      totalExpired += matConvertMaturedExamPBToRP_(student, nowMs, sheet);
    });
    if (totalExpired > 0) {
      const eventTime = matNowIso_();
      const newSnapshot = matBuildTop10_();
      const timeKey = Utilities.formatDate(new Date(nowMs), MAT_CONFIG.TIME_ZONE, 'yyyyMMdd-HHmm');
      matEnqueueTop10Changes_(oldSnapshot, newSnapshot, eventTime, 'EXAM-PB-TO-RP-' + timeKey);
      matSaveTop10Snapshot_(newSnapshot);
    }
    return totalExpired;
  } finally {
    lock.releaseLock();
  }
}

/** Account preferences unrelated to PB reward handling. */
function matGetAccountSettings_(p) {
  const user = matAuthenticate_(p);
  const student = matFindStudentById_(user.UserID);
  if (!student) throw new Error('Student profile not found.');
  const superAdminEmail = String(matScriptProperty_('MAT_SUPER_ADMIN_EMAIL') || '').trim().toLowerCase();
  const authenticatedEmail = String(user.Email || '').trim().toLowerCase();
  return { success: true, isSuperAdmin: !!(superAdminEmail && authenticatedEmail === superAdminEmail), settings: {
    includePendingFriends: String(student.FriendsIncludePending || '').toLowerCase() === 'true'
  } };
}
function matSaveAccountSettings_(p) {
  const user = matAuthenticate_(p);
  const includePending = p.includePendingFriends === true || String(p.includePendingFriends).toLowerCase() === 'true';
  const lock = LockService.getScriptLock();
  lock.waitLock(MAT_LOCK_WAIT_MS);
  try {
    const sheet = matGetStudentsSheet_();
    const student = matFindStudentById_(user.UserID);
    if (!student) throw new Error('Student profile not found.');
    matUpdateObjectRow_(sheet, student._rowNumber, {
      FriendsIncludePending: includePending ? 'TRUE' : 'FALSE',
      UpdatedAt: matNowIso_()
    });
    const latest = matFindStudentById_(user.UserID);
    return { success: true, settings: { includePendingFriends: includePending }, user: matApiUser_(latest) };
  } finally {
    lock.releaseLock();
  }
}

function matConvertPB_(p) {
  const user = matAuthenticate_(p);
  const amount = matSafeNonNegativeInt_(p.amount, 'amount');
  const kind = String(p.kind || p.target || '').toLowerCase();
  if (amount < 1) throw new Error('PB amount must be at least 1.');
  if (kind !== 'xp' && kind !== 'rp') throw new Error('Conversion target must be xp or rp.');

  const lock = LockService.getScriptLock();
  lock.waitLock(MAT_LOCK_WAIT_MS);
  try {
    const sheet = matGetStudentsSheet_();
    let current = matFindStudentById_(user.UserID);
    if (!current) throw new Error('Student profile not found.');
    current = matPrepareRankProgress_(current, sheet);
    const oldSnapshot = matGetTop10Snapshot_();
    const nowMs = Date.now();
    const expired = matConvertMaturedExamPBToRP_(current, nowMs, sheet);
    current = matFindStudentById_(user.UserID);
    const entries = matParsePBEntries_(current.PBEntries);
    const promoAvailable = Math.max(0, matFiniteNumber_(current.PromoPB, 0));
    const available = promoAvailable + entries.reduce(function (sum, entry) { return sum + entry.amount; }, 0);

    if (amount > available) {
      if (expired > 0) {
        const updatedSnapshot = matBuildTop10_();
        matEnqueueTop10Changes_(oldSnapshot, updatedSnapshot, matNowIso_(), 'EXAM-PB-TO-RP-' + user.UserID + '-' + nowMs);
        matSaveTop10Snapshot_(updatedSnapshot);
      }
      throw new Error('Not enough PB available. Exam-earned PB converts to RP after two hours; other PB remains permanent.');
    }

    let remainingToUse = Math.max(0, amount - promoAvailable);
    const nextPromoPB = Math.max(0, promoAvailable - amount);
    const nextEntries = entries.slice().sort(function (a, b) { return a.earnedAt - b.earnedAt; }).map(function (entry) {
      const used = Math.min(entry.amount, remainingToUse);
      remainingToUse -= used;
      return { amount: entry.amount - used, earnedAt: entry.earnedAt, convertsAt: entry.convertsAt };
    }).filter(function (entry) { return entry.amount > 0; });

    const currentXP = Math.max(0, matFiniteNumber_(current.XP, 0));
    const currentRP = Math.max(0, matFiniteNumber_(current.RP, 0));
    const lifetimeRP = Math.max(currentRP, matFiniteNumber_(current.TotalRP, currentRP));
    const earnedXP = kind === 'xp' ? amount * 2 : 0;
    const earnedRP = kind === 'rp' ? amount : 0;
    const rankResult = matApplyRankProgress_(String(current.Rank || MAT_RANKS[0]), currentRP, earnedRP);
    matUpdateObjectRow_(sheet, current._rowNumber, {
      XP: currentXP + earnedXP,
      RP: rankResult.rp,
      TotalRP: lifetimeRP + earnedRP + rankResult.bonusRP,
      Rank: rankResult.rank,
      Level: matGetLevel_(currentXP + earnedXP),
      PB: nextEntries.reduce(function (sum, entry) { return sum + entry.amount; }, 0),
      PromoPB: nextPromoPB,
      PBEntries: JSON.stringify(nextEntries),
      UpdatedAt: matNowIso_()
    });
    if (earnedRP > 0) matAppendRPEvent_(user.UserID, earnedRP, 'PB-CONVERT-RP-' + String(user.UserID) + '-' + String(nowMs), matNowIso_());
    if (rankResult.bonusRP > 0) matAppendRPEvent_(user.UserID, rankResult.bonusRP, 'RANK-BONUS-PB-CONVERT-' + String(user.UserID) + '-' + String(nowMs), matNowIso_());
    const latest = matFindStudentById_(user.UserID);
    const newSnapshot = matBuildTop10_();
    matEnqueueTop10Changes_(oldSnapshot, newSnapshot, matNowIso_(), 'PB-CONVERT-' + user.UserID + '-' + nowMs);
    matSaveTop10Snapshot_(newSnapshot);
    return {
      success: true,
      convertedPB: amount,
      kind: kind,
      earnedXP: earnedXP,
      earnedRP: earnedRP,
      expiredPBToRP: expired,
      user: matApiUser_(latest)
    };
  } finally {
    lock.releaseLock();
  }
}

function matSubmitExam_(p) {
  const authenticatedUser = matAuthenticate_(p);
  const attemptId = matCleanText_(p.attemptId || p.AttemptID || p.gameId || '', 160);
  if (!attemptId) throw new Error('A unique attemptId is required.');

  const lock = LockService.getScriptLock();
  lock.waitLock(MAT_LOCK_WAIT_MS);
  let result;
  try {
    const examSheet = matGetExamSheet_();
    let existing = matFindExamByAttempt_(attemptId);

    if (existing && String(existing.UserID) !== String(authenticatedUser.UserID)) {
      throw new Error('This attempt ID is already linked to another user.');
    }

    if (existing) {
      if (String(existing.RewardStatus || '').toUpperCase() === 'PROCESSING') {
        // Recover an interrupted prior request instead of granting twice or losing it.
        result = matFinalizeProcessingExam_(existing);
      } else {
        const current = matFindStudentById_(authenticatedUser.UserID) || authenticatedUser;
        result = {
          success: true,
          duplicate: true,
          attemptId: attemptId,
          xpGained: Number(existing.XPEarned || 0),
          rankPointsDelta: Number(existing.RPEarned || 0),
          pbGained: Number(existing.PBEarned || 0),
          user: matApiUser_(current),
          message: 'Duplicate attempt ignored; rewards were not added again.'
        };
      }
    } else {
      // Recover any interrupted attempt for this account before accepting a newer one.
      const pendingForUser = matReadObjects_(examSheet).filter(function (r) {
        return matIsExamRecord_(r) && String(r.UserID || '') === String(authenticatedUser.UserID) &&
          String(r.RewardStatus || '').toUpperCase() === 'PROCESSING';
      }).sort(function (a, b) { return String(a.SubmittedAt || '').localeCompare(String(b.SubmittedAt || '')); });
      pendingForUser.forEach(function (pending) { matFinalizeProcessingExam_(pending); });

      const correct = matSafeNonNegativeInt_(p.correctCount != null ? p.correctCount : (p.correctCatches != null ? p.correctCatches : p.correct), 'correctCount');
      const wrong = matSafeNonNegativeInt_(p.wrongCount != null ? p.wrongCount : (p.wrongCatches != null ? p.wrongCatches : p.wrong), 'wrongCount');
      const total = matSafeNonNegativeInt_(p.totalQuestions != null ? p.totalQuestions : (p.total != null ? p.total : (p.catches != null ? p.catches : correct + wrong)), 'totalQuestions');
      if (total < 1) throw new Error('totalQuestions must be at least 1.');
      if (correct + wrong > total) throw new Error('Correct + wrong cannot exceed totalQuestions.');
      if (total > 1000) throw new Error('totalQuestions exceeds the allowed limit.');
      // Recalculate final score server-side: +1 per correct answer, -0.25 per wrong answer,
      // and no negative final score. Client-provided score is not trusted for rewards.
      const negativeMarks = wrong * 0.25;
      const score = Math.max(0, correct - negativeMarks);
      const examMode = matCleanText_(p.examMode || p.mode || 'Exam', 60) || 'Exam';
      const answered = correct + wrong;
      const accuracy = answered ? correct / answered : 0;

      // Base rewards use the server-calculated final score after negative marking.
      // Each final-score point grants 5 RP and 8 XP. Weighted performance bonus stays PB.
      // Never accept client-supplied XP, RP, or PB amounts.
      const calculatedXpEarned = Math.max(0, Math.round(score * 8));
      const baseRpEarned = Math.max(0, Math.round(score * 5));
      const hasWeightedExamRule = total >= 30;
      const pbEarned = hasWeightedExamRule ? matCalculateWeightedExamPB_(correct, wrong, total) : 0;
      // All exam modes, including Practice, use the same final-score base rewards.
      // Each final-score point grants 5 RP and 8 XP; weighted performance bonus stays PB.
      const xpEarned = calculatedXpEarned;
      const rpEarned = baseRpEarned;
      let freshUser = matFindStudentById_(authenticatedUser.UserID);
      if (!freshUser) throw new Error('Student profile not found.');
      freshUser = matPrepareRankProgress_(freshUser, matGetStudentsSheet_());
      const rankBefore = String(freshUser.Rank || MAT_RANKS[0]);
      const rankPreview = matApplyRankProgress_(rankBefore, Math.max(0, matFiniteNumber_(freshUser.RP, 0)), rpEarned);
      const now = matNowIso_();

      // Write an idempotency record FIRST. If execution stops later, the next request
      // resumes this row and checks LastRewardAttemptID before applying rewards again.
      matAppendObject_(examSheet, {
        RecordType: 'EXAM',
        AttemptID: attemptId,
        UserID: authenticatedUser.UserID,
        ExamMode: examMode,
        Subject: matCleanText_(p.subject || '', 80),
        ExamYear: matCleanText_(p.year || '', 40),
        TimeUsed: matCleanText_(p.timeUsed || '', 20),
        TotalQuestions: total,
        Correct: correct,
        Wrong: wrong,
        Score: score,
        XPEarned: xpEarned,
        RPEarned: rpEarned,
        PBEarned: pbEarned,
        RankBefore: rankBefore,
        RankAfter: rankPreview.rank,
        SubmittedAt: now,
        QuestionIDs: JSON.stringify(Array.isArray(p.questionIds) ? Array.from(new Set(p.questionIds.map(function (id) { return matCleanText_(id, 160); }).filter(Boolean))).slice(0, 1000) : []),
        RewardStatus: 'PROCESSING'
      });
      existing = matFindExamByAttempt_(attemptId);
      result = matFinalizeProcessingExam_(existing);
    }
  } finally {
    lock.releaseLock();
  }

  // Send what fits in today's allowance. Unsent activity stays queued in the sheet.
  try { matDrainActivityQueue_(); } catch (err) { Logger.log('Activity queue will retry: ' + matErrorText_(err)); }
  return result;
}

/** Completes a logged PROCESSING exam and safely recovers interrupted executions. */
function matFinalizeProcessingExam_(attempt) {
  if (!attempt || !attempt._rowNumber) throw new Error('Pending exam record was not found.');
  const attemptId = String(attempt.AttemptID || '');
  const userId = String(attempt.UserID || '');
  if (!attemptId || !userId) throw new Error('Pending exam record is incomplete.');

  let current = matFindStudentById_(userId);
  if (!current) throw new Error('Student profile not found while recovering exam.');
  current = matPrepareRankProgress_(current, matGetStudentsSheet_());
  const alreadyApplied = String(current.LastRewardAttemptID || '') === attemptId;
  const oldSnapshot = matGetTop10Snapshot_();
  let rankBefore = String(attempt.RankBefore || current.Rank || MAT_RANKS[0]);
  let rankAfter = String(attempt.RankAfter || rankBefore);

  if (!alreadyApplied) {
    const xpEarned = Math.max(0, matFiniteNumber_(attempt.XPEarned, 0));
    const rpEarned = Math.max(0, matFiniteNumber_(attempt.RPEarned, 0));
    const pbEarned = Math.max(0, matFiniteNumber_(attempt.PBEarned, 0));
    const currentRank = String(current.Rank || MAT_RANKS[0]);
    rankBefore = currentRank;
    const rankResult = matApplyRankProgress_(currentRank, Math.max(0, matFiniteNumber_(current.RP, 0)), rpEarned);
    rankAfter = rankResult.rank;
    const currentXP = Math.max(0, matFiniteNumber_(current.XP, 0));
    const lifetimeRP = Math.max(Math.max(0, matFiniteNumber_(current.RP, 0)), matFiniteNumber_(current.TotalRP, matFiniteNumber_(current.RP, 0)));
    const nowMs = Date.now();
    const pbEntries = matParsePBEntries_(current.PBEntries);
    if (pbEarned > 0) {
      const convertsAt = nowMs + 2 * 60 * 60 * 1000;
      pbEntries.push({ amount: pbEarned, earnedAt: nowMs, convertsAt: convertsAt });
    }
    matUpdateObjectRow_(matGetStudentsSheet_(), current._rowNumber, {
      XP: currentXP + xpEarned,
      RP: rankResult.rp,
      PB: pbEntries.reduce(function (sum, entry) { return sum + entry.amount; }, 0),
      PBEntries: JSON.stringify(pbEntries),
      TotalRP: lifetimeRP + rpEarned + rankResult.bonusRP,
      Level: matGetLevel_(currentXP + xpEarned),
      Rank: rankAfter,
      UpdatedAt: matNowIso_(),
      LastSeenAt: matNowIso_(),
      LastError: '',
      LastRewardAttemptID: attemptId
    });
    if (rankResult.bonusRP > 0) matAppendRPEvent_(userId, rankResult.bonusRP, 'RANK-BONUS-EXAM-' + String(userId) + '-' + String(attemptId), matNowIso_());
  }

  matUpdateObjectRow_(matGetExamSheet_(), attempt._rowNumber, {
    RewardStatus: 'COMMITTED',
    RankBefore: rankBefore,
    RankAfter: rankAfter,
    LastError: ''
  });

  // The committed exam now contributes to both period ledgers. Reconcile its
  // full-tier promotion before returning the canonical profile and Top 10 state.
  const committedStudent = matFindStudentById_(userId) || current;
  const weeklyRPByUser = matGetWeeklyRPByUser_();
  const monthlyRPByUser = matGetMonthlyRPByUser_();
  matApplyPeriodRankPromotion_(committedStudent, weeklyRPByUser[userId], monthlyRPByUser[userId]);

  const latest = matFindStudentById_(userId) || committedStudent;
  rankAfter = String(latest.Rank || rankAfter);
  matUpdateObjectRow_(matGetExamSheet_(), attempt._rowNumber, { RankAfter: rankAfter });

  // Snapshot after the promotion so the rank label remains synchronized.
  const newSnapshot = matBuildTop10_();
  matEnqueueTop10Changes_(oldSnapshot, newSnapshot, String(attempt.SubmittedAt || matNowIso_()), attemptId);
  matSaveTop10Snapshot_(newSnapshot);
  return {
    success: true,
    duplicate: alreadyApplied,
    attemptId: attemptId,
    xpGained: Math.max(0, matFiniteNumber_(attempt.XPEarned, 0)),
    rankPointsDelta: Math.max(0, matFiniteNumber_(attempt.RPEarned, 0)),
    pbGained: Math.max(0, matFiniteNumber_(attempt.PBEarned, 0)),
    rankChanged: rankBefore !== rankAfter,
    rankBefore: rankBefore,
    rankAfter: rankAfter,
    totalRP: matNormaliseStudent_(latest).TotalRP,
    user: matApiUser_(latest),
    message: alreadyApplied ? 'Recovered previously applied reward without adding it twice.' : 'Medical exam reward saved.'
  };
}

function matRankPromotionCost_(rankIndex) {
  if (rankIndex < 0 || rankIndex >= MAT_RANKS.length - 1) return 0;
  // Preserve the existing promotion-cost curve; each cost is a Tier milestone delta.
  let requirement = 500;
  for (let step = 1; step <= rankIndex; step++) requirement = Math.max(5, Math.round((500 + requirement * 0.2) / 5) * 5);
  return requirement;
}

function matRankTierStartIndex_(rankIndex) {
  const safeIndex = Math.max(0, Math.min(MAT_RANKS.length - 1, Math.floor(Number(rankIndex) || 0)));
  return Math.floor(safeIndex / 5) * 5;
}

function matRankMilestoneCap_(targetRankIndex) {
  const index = Math.max(0, Math.min(MAT_RANKS.length - 1, Math.floor(Number(targetRankIndex) || 0)));
  const tierStart = matRankTierStartIndex_(index);
  let cap = 0;
  for (let i = tierStart; i < index; i++) cap += matRankPromotionCost_(i);
  return cap;
}

function matRankTierCap_(rankIndex) {
  const tierStart = matRankTierStartIndex_(rankIndex);
  const tierEnd = Math.min(tierStart + 4, MAT_RANKS.length - 1);
  let cap = 0;
  for (let i = tierStart; i < tierEnd; i++) cap += matRankPromotionCost_(i);
  if (tierEnd < MAT_RANKS.length - 1) cap += matRankPromotionCost_(tierEnd);
  return cap;
}

// One-time migration from old sub-rank-local RP to Tier-cumulative RP.
// TotalRP is the cumulative Lifetime RP earned by the account across its entire life.
// It is never replaced by weekly/monthly RP and is preserved by the weekly hard reset.
function matPrepareRankProgress_(source, sheet) {
  const student = Object.assign({}, source || {});
  if (Number(student.RankProgressVersion) >= MAT_RANK_PROGRESS_VERSION) return student;
  let rankIndex = MAT_RANKS.indexOf(String(student.Rank || MAT_RANKS[0]));
  if (rankIndex < 0) rankIndex = 0;
  const migratedRP = matRankMilestoneCap_(rankIndex) + Math.max(0, matFiniteNumber_(student.RP, 0));
  student.RP = migratedRP;
  student.RankProgressVersion = MAT_RANK_PROGRESS_VERSION;
  if (student._rowNumber) {
    matUpdateObjectRow_(sheet || matGetStudentsSheet_(), student._rowNumber, {
      RP: migratedRP,
      RankProgressVersion: MAT_RANK_PROGRESS_VERSION
    });
  }
  return student;
}

function matRankSafeZoneThreshold_(rankIndex) {
  if (rankIndex < 0 || rankIndex >= MAT_RANKS.length) return 0;
  const cost = rankIndex >= MAT_RANKS.length - 1 ? matRankPromotionCost_(rankIndex - 1) : matRankPromotionCost_(rankIndex);
  return Math.ceil(cost * 0.30);
}

function matRankTierCumulativeCap_(rankIndex) {
  const tierStart = matRankTierStartIndex_(rankIndex);
  const tierEnd = Math.min(tierStart + 5, MAT_RANKS.length);
  let cap = 0;
  for (let index = 0; index < tierEnd; index++) cap += matRankPromotionCost_(index);
  return cap;
}

function matRankPromotionZoneThreshold_(rankIndex) {
  if (rankIndex < 0 || rankIndex >= MAT_RANKS.length - 1) return 0;
  const tierRequiredRP = matMainRankRequiredRP_(rankIndex);
  const tierStartRP = Math.max(0, matRankTierCumulativeCap_(rankIndex) - tierRequiredRP);
  return tierStartRP + Math.ceil(tierRequiredRP * 0.70);
}

function matGetRankProgress_(rank, currentRP) {
  let index = MAT_RANKS.indexOf(String(rank || ''));
  if (index < 0) index = 0;
  const rp = Math.max(0, matFiniteNumber_(currentRP, 0));
  const isFinalRank = index >= MAT_RANKS.length - 1;
  const tierStart = matRankTierStartIndex_(index);
  const tierEnd = Math.min(tierStart + 4, MAT_RANKS.length - 1);
  const currentMilestoneRP = matRankMilestoneCap_(index);
  const nextIndex = isFinalRank ? -1 : index + 1;
  const isTierTransition = !isFinalRank && matRankTierStartIndex_(nextIndex) !== tierStart;
  const milestoneCapRP = isFinalRank
    ? currentMilestoneRP
    : (isTierTransition ? matRankTierCap_(index) : matRankMilestoneCap_(nextIndex));
  const previousMilestoneRP = index === 0 ? 0 : (index % 5 === 0 ? matRankTierCap_(index - 1) : matRankMilestoneCap_(index - 1));
  const trophyDeltaRP = Math.max(0, currentMilestoneRP - previousMilestoneRP);
  return {
    currentRP: rp,
    tierName: MAT_RANKS[tierStart].split(' ')[0],
    tierStartRank: MAT_RANKS[tierStart],
    tierEndRank: MAT_RANKS[tierEnd],
    tierCapRP: matRankTierCap_(index),
    weeklyPromotionZoneThreshold: isFinalRank ? 0 : matRankPromotionZoneThreshold_(index),
    currentRankMilestoneRP: currentMilestoneRP,
    previousMilestoneRP: previousMilestoneRP,
    previousSubrankName: index === 0 ? '' : (index >= MAT_RANKS.length - 1 || index % 5 === 0 ? MAT_RANKS[index - 1] : MAT_RANKS[index]),
    previousSubrankCompleted: index > 0,
    nextRankName: isFinalRank ? '' : MAT_RANKS[nextIndex],
    milestoneCapRP: milestoneCapRP,
    promotionRequiredRP: milestoneCapRP,
    trophyRP: isFinalRank ? trophyDeltaRP : Math.max(0, milestoneCapRP - currentMilestoneRP),
    progressPercent: isFinalRank || milestoneCapRP <= 0 ? 100 : Math.min(100, Math.round((rp / milestoneCapRP) * 1000) / 10),
    isTierTransition: isTierTransition,
    isFinalRank: isFinalRank
  };
}

function matApplyRankProgress_(rank, currentRP, earnedRP) {
  let index = MAT_RANKS.indexOf(String(rank || ''));
  if (index < 0) index = 0;
  let rp = Math.max(0, matFiniteNumber_(currentRP, 0)) + Math.max(0, matFiniteNumber_(earnedRP, 0));
  const before = MAT_RANKS[index];
  let promoted = 0;
  let bonusRP = 0;
  let tierReset = false;

  // A single reward/reconciliation pass advances at most one sub-rank.
  // Reaching 100% of the next milestone promotes immediately. Every rank
  // change sets RP to the target rank's Basic RP, without any extra bonus.
  if (index < MAT_RANKS.length - 1) {
    const nextIndex = index + 1;
    const sameTier = matRankTierStartIndex_(nextIndex) === matRankTierStartIndex_(index);
    const requiredRP = sameTier ? matRankMilestoneCap_(nextIndex) : matRankTierCap_(index);
    if (requiredRP > 0 && rp >= requiredRP) {
      index = nextIndex;
      promoted = 1;
      // Basic RP is the target rank's milestone baseline (zero at a new Tier).
      rp = matRankMilestoneCap_(index);
      if (!sameTier) tierReset = true;
    }
  }
  return { rank: MAT_RANKS[index], rp: rp, before: before, promoted: promoted, bonusRP: bonusRP, tierReset: tierReset };
}

function matApplyPeriodRankPromotion_(student, weeklyRP, monthlyRP) {
  if (!student) return {weekly:{promoted:0,rank:MAT_RANKS[0],rp:0},monthly:{promoted:0,rank:MAT_RANKS[0],rp:0}};
  const weekStart = matWeekStartKey_();
  const monthStart = matMonthStartKey_();
  const weeklyCurrentRank = String(student.WeeklyRankPeriodStart || '') === weekStart
    ? String(student.WeeklyRank || MAT_RANKS[0]) : MAT_RANKS[0];
  const weeklyCurrentRP = String(student.WeeklyRankPeriodStart || '') === weekStart
    ? Math.max(0,matFiniteNumber_(student.WeeklyRankRP,0)) : 0;
  const weekly = matPeriodRankPromotion_(weeklyCurrentRank, weeklyCurrentRP,
    Math.max(0,matFiniteNumber_(weeklyRP,0)));

  let monthlyIndex = String(student.MonthlyRankPeriodStart || '') === monthStart
    ? MAT_RANKS.indexOf(String(student.MonthlyRank || MAT_RANKS[0])) : 0;
  if (monthlyIndex < 0) monthlyIndex = 0;
  let monthlyRank = MAT_RANKS[monthlyIndex];
  const monthlyEarned = Math.max(0,matFiniteNumber_(monthlyRP,0));
  let monthlyPromoted = 0;
  // Monthly promotion is immediate when the current Main Rank Promotion Zone
  // is reached. The weekly review remains responsible only for Safe Zone review.
  while (monthlyIndex < MAT_RANKS.length - 1) {
    const mainStart = Math.floor(monthlyIndex / 5) * 5;
    const promotionThreshold = matRankPromotionZoneThreshold_(mainStart);
    if (promotionThreshold <= 0 || monthlyEarned < promotionThreshold) break;
    const nextMainStart = Math.min(MAT_RANKS.length - 1, mainStart + 5);
    if (nextMainStart <= monthlyIndex) break;
    monthlyIndex = nextMainStart;
    monthlyRank = MAT_RANKS[monthlyIndex];
    monthlyPromoted++;
  }
  const monthly = {
    rank: monthlyRank,
    rp: monthlyPromoted ? matRankMilestoneCap_(monthlyIndex) : monthlyEarned,
    promoted: monthlyPromoted
  };

  if (student._rowNumber) {
    matUpdateObjectRow_(matGetStudentsSheet_(),student._rowNumber,{
      WeeklyRank:weekly.rank,WeeklyRankRP:weekly.rp,WeeklyRankPeriodStart:weekStart,
      MonthlyRank:monthly.rank,MonthlyRankRP:monthly.rp,MonthlyRankPeriodStart:monthStart,
      UpdatedAt:matNowIso_()
    });
  }
  student.WeeklyRank=weekly.rank; student.WeeklyRankRP=weekly.rp; student.WeeklyRankPeriodStart=weekStart;
  student.MonthlyRank=monthly.rank; student.MonthlyRankRP=monthly.rp; student.MonthlyRankPeriodStart=monthStart;
  return {weekly:weekly,monthly:monthly};
}

function matPeriodRankPromotion_(rank, currentRP, periodEarnedRP) {
  let index=MAT_RANKS.indexOf(String(rank||MAT_RANKS[0]));
  if(index<0) index=0;
  // periodEarnedRP is the authoritative time-window total, not an increment.
  // Re-evaluating a daily review therefore never adds the same events twice.
  let rp=Math.max(0,matFiniteNumber_(periodEarnedRP,0));
  let promoted=0;
  while(index<MAT_RANKS.length-1) {
    const target=Math.min(MAT_RANKS.length-1,matRankTierStartIndex_(index)+5);
    const required=matRankTierCumulativeCap_(index);
    if(required<=0||rp<required) break;
    index=target; promoted++;
    rp=matRankMilestoneCap_(index);
  }
  return {rank:MAT_RANKS[index],rp:rp,promoted:promoted};
}

function processMonthlyRankHardReset() {
  const lock=LockService.getScriptLock();
  lock.waitLock(MAT_LOCK_WAIT_MS);
  try {
    const sheet=matGetStudentsSheet_();
    const monthStart=matMonthStartKey_();
    const now=matNowIso_();
    const students=matReadObjects_(sheet);
    let reset=0,alreadyReset=0;
    students.forEach(function(s){
      if(!s.UserID||!s._rowNumber) return;
      if(String(s.LastMonthlyRankResetMonth||'')===monthStart){alreadyReset++;return;}
      // A current-month RP event may arrive between 00:00 and the scheduled
      // 01:00 reset. Its immediate promotion must not be erased by this trigger.
      const alreadyInCurrentMonth = String(s.MonthlyRankPeriodStart||'')===monthStart;
      const update = {
        MonthlyRankPeriodStart:monthStart,
        LastMonthlyRankResetMonth:monthStart,
        LastMonthlyRankReviewWeek:'',
        UpdatedAt:now
      };
      if(!alreadyInCurrentMonth){
        update.MonthlyRank=MAT_RANKS[0];
        update.MonthlyRankRP=0;
        reset++;
      } else {
        alreadyReset++;
      }
      matUpdateObjectRow_(sheet,s._rowNumber,update);
    });
    return {success:true,monthStart:monthStart,reset:reset,alreadyReset:alreadyReset,
      message:'Monthly RP and Monthly Rank progression reset. Weekly progression and lifetime RP were preserved.'};
  } finally {lock.releaseLock();}
}

function matLevelRequiredXP_(level) {
  const safeLevel = Math.max(1, Math.floor(matFiniteNumber_(level, 1)));
  // Approved smooth progression curve: XP required from this level to the next.
  return Math.round(150 + 18 * safeLevel + 4.5 * Math.pow(safeLevel, 1.5));
}

function matGetLevelProgress_(totalXP) {
  let remainingXP = Math.max(0, matFiniteNumber_(totalXP, 0));
  let level = 1;
  let requiredXP = matLevelRequiredXP_(level);
  // XP is cumulative. Each level consumes only its own threshold; extra XP carries over.
  while (remainingXP >= requiredXP && level < 100000) {
    remainingXP -= requiredXP;
    level += 1;
    requiredXP = matLevelRequiredXP_(level);
  }
  return {
    level: level,
    xpIntoLevel: remainingXP,
    xpRequiredForNextLevel: requiredXP,
    xpRemaining: Math.max(0, requiredXP - remainingXP),
    progressPercent: requiredXP > 0 ? Math.min(100, Math.round((remainingXP / requiredXP) * 1000) / 10) : 0
  };
}

function matGetLevel_(xp) {
  return matGetLevelProgress_(xp).level;
}

/* -------------------------- Leaderboard and Top 10 ---------------------------- */

function matGetLeaderboard_(period, userIds, includeUserIds) {
  const requestedPeriod = String(period || 'monthly').toLowerCase();
  const safePeriod = requestedPeriod === 'weekly' ? 'weekly' : 'monthly';
  const requestedIds = Array.isArray(userIds)
    ? userIds.map(function (id) { return String(id || '').trim(); }).filter(Boolean)
    : String(userIds || '').split(',').map(function (id) { return String(id || '').trim(); }).filter(Boolean);
  const requestedIdSet = new Set(requestedIds);
  const includeIds = Array.isArray(includeUserIds)
    ? includeUserIds.map(function (id) { return String(id || '').trim(); }).filter(Boolean)
    : String(includeUserIds || '').split(',').map(function (id) { return String(id || '').trim(); }).filter(Boolean);
  const includeIdSet = new Set(includeIds);
  const allStudents = matReadObjects_(matGetStudentsSheet_());
  const students = requestedIdSet.size ? allStudents.filter(function (s) { return requestedIdSet.has(s.UserID); }) : allStudents;
  const weeklyByUser = matGetWeeklyRPByUser_();
  const monthlyByUser = matGetMonthlyRPByUser_();
  const historicalHighestByUser = matGetHighestWeeklyRPByUser_();
  const historicalHighestMonthlyByUser = matGetHighestMonthlyRPByUser_();
  const examStatsByUser = matGetExamStatsByUser_();
  const rows = students.map(function (s) {
    const weeklyRP = Math.max(0, Number(weeklyByUser[s.UserID] || 0));
    const monthlyRP = Math.max(0, Number(monthlyByUser[s.UserID] || 0));
    // Leaderboard reads must never promote the canonical Main Rank; only committed reward/review flows may do that.
    const highestWeeklyRP = Math.max(
      0, matFiniteNumber_(s.HighestWeeklyRP, 0),
      matFiniteNumber_(historicalHighestByUser[s.UserID], 0), weeklyRP
    );
    if (highestWeeklyRP > matFiniteNumber_(s.HighestWeeklyRP, 0) && s._rowNumber) {
      matUpdateObjectRow_(matGetStudentsSheet_(), s._rowNumber, { HighestWeeklyRP: highestWeeklyRP });
      s.HighestWeeklyRP = highestWeeklyRP;
    }
    const highestMonthlyRP = Math.max(0, matFiniteNumber_(s.HighestMonthlyRP, 0), matFiniteNumber_(historicalHighestMonthlyByUser[s.UserID], 0), monthlyRP);
    if (highestMonthlyRP > matFiniteNumber_(s.HighestMonthlyRP, 0) && s._rowNumber) {
      matUpdateObjectRow_(matGetStudentsSheet_(), s._rowNumber, { HighestMonthlyRP: highestMonthlyRP });
      s.HighestMonthlyRP = highestMonthlyRP;
    }
    const examStats = examStatsByUser[s.UserID] || { matches: 0, correct: 0, wrong: 0, accuracy: 0 };
    const showBio = String(s.ShowBio || '').toUpperCase() === 'TRUE';
    const showAddress = String(s.ShowAddress || '').toUpperCase() === 'TRUE';
    return {
      userId: s.UserID, playerId: s.UserID, uid: s.UserID,
      username: s.Name || 'Medical Student', name: s.Name || 'Medical Student',
      accountType: s.AccountType || 'GUEST', lastActiveAt: String(s.LastSeenAt || ''), isAdmin: String(s.AccountType || '').toUpperCase() === 'REGISTERED' && matPromoIsAdmin_(s), isGoldName: matPromoHasGoldName_(s), showGoldName: String(s.ShowGoldName == null || s.ShowGoldName === '' ? 'TRUE' : s.ShowGoldName).toUpperCase() !== 'FALSE', college: s.College || '', batch: s.Batch || '',
      guestAutoDeletionAt: matGuestAutoDeletionAt_(s, weeklyRP),
      guestDeletionPending: String(s.GuestDeletionScheduledAt || '').trim() !== '',
      guestDeletionScheduledAt: String(s.GuestDeletionScheduledAt || ''),
      guestDeletionReason: String(s.GuestDeletionReason || ''),
      avatar: String(s.Avatar || ''),
    lastActiveAt: String(s.LastSeenAt || ''),
    // Public leaderboard payloads must not leak owner-hidden profile fields.
    bio: showBio ? String(s.Bio || '') : '',
    address: showAddress ? String(s.Address || '') : '',
    showBio: showBio,
    showAddress: showAddress, Avatar: String(s.Avatar || ''),
      xp: Number(s.XP || 0), level: Number(s.Level || 1),
      // Weekly and Monthly rank progression are independent period states.
      rank: safePeriod === 'weekly'
        ? (String(s.WeeklyRankPeriodStart || '') === matWeekStartKey_() ? (s.WeeklyRank || MAT_RANKS[0]) : MAT_RANKS[0])
        : (String(s.MonthlyRankPeriodStart || '') === matMonthStartKey_() ? (s.MonthlyRank || MAT_RANKS[0]) : MAT_RANKS[0]),
      rankPoints: safePeriod === 'weekly'
        ? (String(s.WeeklyRankPeriodStart || '') === matWeekStartKey_() ? Math.max(0,matFiniteNumber_(s.WeeklyRankRP,0)) : 0)
        : (String(s.MonthlyRankPeriodStart || '') === matMonthStartKey_() ? Math.max(0,matFiniteNumber_(s.MonthlyRankRP,0)) : 0),
      rp: safePeriod === 'weekly'
        ? (String(s.WeeklyRankPeriodStart || '') === matWeekStartKey_() ? Math.max(0,matFiniteNumber_(s.WeeklyRankRP,0)) : 0)
        : (String(s.MonthlyRankPeriodStart || '') === matMonthStartKey_() ? Math.max(0,matFiniteNumber_(s.MonthlyRankRP,0)) : 0),
      // Lifetime RP is cumulative across all time; never substitute weekly/monthly RP.
      totalRP: Math.max(0, matFiniteNumber_(s.TotalRP, 0), matFiniteNumber_(s.RP, 0)),
      lifetimeRP: Math.max(0, matFiniteNumber_(s.TotalRP, 0), matFiniteNumber_(s.RP, 0)),
      TotalRP: Math.max(0, matFiniteNumber_(s.TotalRP, 0), matFiniteNumber_(s.RP, 0)),
      rankProgress: matGetRankProgress_(safePeriod === 'weekly' ? (String(s.WeeklyRankPeriodStart || '') === matWeekStartKey_() ? s.WeeklyRank : MAT_RANKS[0]) : (String(s.MonthlyRankPeriodStart || '') === matMonthStartKey_() ? s.MonthlyRank : MAT_RANKS[0]), safePeriod === 'weekly' ? (String(s.WeeklyRankPeriodStart || '') === matWeekStartKey_() ? s.WeeklyRankRP : 0) : (String(s.MonthlyRankPeriodStart || '') === matMonthStartKey_() ? s.MonthlyRankRP : 0)),
      leaderboardRequiredRPMultiplier: safePeriod === 'monthly' ? 5 : 1,
      levelProgress: matGetLevelProgress_(s.XP),
      monthlyRP: monthlyRP,
      monthlyRankPoints: monthlyRP,
      highestWeeklyRP: highestWeeklyRP,
      highestMonthlyRP: highestMonthlyRP,
      weeklyRP: weeklyRP, weeklyRankPoints: weeklyRP,
      rankScore: safePeriod === 'weekly' ? weeklyRP : monthlyRP,
      score: safePeriod === 'weekly' ? weeklyRP : monthlyRP,
      matches: Number(examStats.matches || 0), completedExams: Number(examStats.matches || 0),
      correctCount: Number(examStats.correct || 0), wrongCount: Number(examStats.wrong || 0),
      accuracy: Number(examStats.accuracy || 0),
      streak: (s.Streak != null && String(s.Streak).trim() !== '' && Number.isFinite(Number(s.Streak)))
        ? Math.max(0, Math.floor(Number(s.Streak))) : Number(examStats.streak || 0),
      highestStreak: Math.max(
        (s.Streak != null && String(s.Streak).trim() !== '' && Number.isFinite(Number(s.Streak)))
          ? Math.max(0, Math.floor(Number(s.Streak))) : Number(examStats.streak || 0),
        Math.max(0, Math.floor(matFiniteNumber_(s.HighestStreak, 0)))
      ),
    };
  });
  rows.sort(function (a, b) {
    const primaryA = safePeriod === 'weekly' ? a.weeklyRP : a.monthlyRP;
    const primaryB = safePeriod === 'weekly' ? b.weeklyRP : b.monthlyRP;
    return primaryB - primaryA || b.xp - a.xp || String(a.name).localeCompare(String(b.name));
  });
  rows.forEach(function (row, index) { row.position = index + 1; });
  let visibleRows;
  if (requestedIdSet.size) {
    visibleRows = rows.slice(0, requestedIdSet.size);
  } else if (includeIdSet.size) {
    const visibleIds = new Set(rows.slice(0, MAT_CONFIG.LEADERBOARD_SIZE).map(function (row) { return String(row.userId); }));
    includeIdSet.forEach(function (id) { visibleIds.add(id); });
    visibleRows = rows.filter(function (row) { return visibleIds.has(String(row.userId)); });
  } else {
    visibleRows = rows.slice(0, MAT_CONFIG.LEADERBOARD_SIZE);
  }
  const response = {
    success: true, period: safePeriod, scope: safePeriod,
    weekly: safePeriod === 'weekly', monthly: safePeriod === 'monthly',
    weekStart: matWeekStartKey_(), monthStart: matMonthStartKey_(),
    entries: visibleRows, users: visibleRows
  };
  if (safePeriod === 'weekly') response.weeklyEntries = visibleRows;
  else response.monthlyEntries = visibleRows;
  return response;
}

function matWeekStartKeyForDate_(dateKey) {
  const parts = String(dateKey || '').split('-').map(Number);
  if (parts.length !== 3 || !parts.every(Number.isFinite)) return '';
  const utc = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]));
  const daysSinceSaturday = (utc.getUTCDay() + 1) % 7;
  utc.setUTCDate(utc.getUTCDate() - daysSinceSaturday);
  return Utilities.formatDate(utc, 'UTC', 'yyyy-MM-dd');
}

// Backfill the all-time weekly record from existing exam and RP event history,
// so the new profile stat does not start at zero for accounts with older data.
function matGetHighestWeeklyRPByUser_(endExclusive) {
  const weekEnd = String(endExclusive || '');
  const totalsByWeek = {};
  matReadObjects_(matGetExamSheet_()).forEach(function (row) {
    const recordType = String(row.RecordType || '').toUpperCase();
    if (!matIsExamRecord_(row) && recordType !== 'RP_EVENT') return;
    const rewardStatus = String(row.RewardStatus || '').toUpperCase();
    if (rewardStatus && rewardStatus !== 'COMMITTED') return;
    const dateKey = matDateKey_(row.SubmittedAt);
    if (!dateKey || (weekEnd && dateKey >= weekEnd)) return;
    const userId = String(row.UserID || '');
    const weekKey = matWeekStartKeyForDate_(dateKey);
    if (!userId || !weekKey) return;
    if (!totalsByWeek[weekKey]) totalsByWeek[weekKey] = {};
    totalsByWeek[weekKey][userId] = (totalsByWeek[weekKey][userId] || 0) +
      Math.max(0, matFiniteNumber_(row.RPEarned, 0));
  });
  const highestByUser = {};
  Object.keys(totalsByWeek).forEach(function (weekKey) {
    Object.keys(totalsByWeek[weekKey]).forEach(function (userId) {
      highestByUser[userId] = Math.max(
        highestByUser[userId] || 0,
        totalsByWeek[weekKey][userId]
      );
    });
  });
  return highestByUser;
}

function matGetWeeklyRPByUser_(startInclusive, endExclusive) {
  const weekStart = String(startInclusive || matWeekStartKey_());
  const weekEnd = String(endExclusive || '');
  const exams = matReadObjects_(matGetExamSheet_());
  const totals = {};
  exams.forEach(function (r) {
    const recordType = String(r.RecordType || '').toUpperCase();
    if (!matIsExamRecord_(r) && recordType !== 'RP_EVENT') return;
    const rewardStatus = String(r.RewardStatus || '').toUpperCase();
    if (rewardStatus && rewardStatus !== 'COMMITTED') return;
    const dateKey = matDateKey_(r.SubmittedAt);
    if (!dateKey || dateKey < weekStart || (weekEnd && dateKey >= weekEnd)) return;
    const uid = String(r.UserID || '');
    if (!uid) return;
    totals[uid] = (totals[uid] || 0) + Math.max(0, matFiniteNumber_(r.RPEarned, 0));
  });
  return totals;
}

function matGetMonthlyRPByUser_(startInclusive, endExclusive) {
  // Monthly RP always follows the Bangladesh calendar month (Asia/Dhaka).
  // The end boundary is exclusive: next month's first day at 00:00 Asia/Dhaka.
  const monthStart = String(startInclusive || matMonthStartKey_());
  const monthEnd = String(endExclusive || matOffsetMonthStartKey_(monthStart, 1));
  const totals = {};
  matReadObjects_(matGetExamSheet_()).forEach(function (row) {
    const recordType = String(row.RecordType || '').toUpperCase();
    if (!matIsExamRecord_(row) && recordType !== 'RP_EVENT' && recordType !== 'MONTHLY_START') return;
    const rewardStatus = String(row.RewardStatus || '').toUpperCase();
    if (rewardStatus && rewardStatus !== 'COMMITTED') return;
    const dateKey = matDateKey_(row.SubmittedAt);
    if (!dateKey || dateKey < monthStart || (monthEnd && dateKey >= monthEnd)) return;
    const userId = String(row.UserID || '');
    if (!userId) return;
    totals[userId] = (totals[userId] || 0) + Math.max(0, matFiniteNumber_(row.RPEarned, 0));
  });
  return totals;
}

// Backfill the all-time highest monthly RP from committed exam and RP-event history.
function matGetHighestMonthlyRPByUser_(endExclusive) {
  const monthEnd = String(endExclusive || '');
  const totalsByMonth = {};
  matReadObjects_(matGetExamSheet_()).forEach(function (row) {
    const recordType = String(row.RecordType || '').toUpperCase();
    if (!matIsExamRecord_(row) && recordType !== 'RP_EVENT' && recordType !== 'MONTHLY_START') return;
    const rewardStatus = String(row.RewardStatus || '').toUpperCase();
    if (rewardStatus && rewardStatus !== 'COMMITTED') return;
    const dateKey = matDateKey_(row.SubmittedAt);
    if (!dateKey || (monthEnd && dateKey >= monthEnd)) return;
    const userId = String(row.UserID || '');
    const monthKey = dateKey.slice(0, 7);
    if (!userId || !monthKey) return;
    if (!totalsByMonth[monthKey]) totalsByMonth[monthKey] = {};
    totalsByMonth[monthKey][userId] = (totalsByMonth[monthKey][userId] || 0) +
      Math.max(0, matFiniteNumber_(row.RPEarned, 0));
  });
  const highestByUser = {};
  Object.keys(totalsByMonth).forEach(function (monthKey) {
    Object.keys(totalsByMonth[monthKey]).forEach(function (userId) {
      highestByUser[userId] = Math.max(highestByUser[userId] || 0, totalsByMonth[monthKey][userId]);
    });
  });
  return highestByUser;
}

function matMainRankRequiredRP_(rankIndex) {
  const start = Math.floor(Math.max(0, Number(rankIndex) || 0) / 5) * 5;
  const end = Math.min(start + 5, MAT_RANKS.length);
  let required = 0;
  for (let index = start; index < end; index++) required += matRankPromotionCost_(index);
  return required;
}

function matMainRankSafeZoneThreshold_(rankIndex) {
  if (rankIndex < 0 || rankIndex >= MAT_RANKS.length - 1) return 0;
  const tierRequiredRP = matMainRankRequiredRP_(rankIndex);
  const tierStartRP = Math.max(0, matRankTierCumulativeCap_(rankIndex) - tierRequiredRP);
  return tierStartRP + Math.ceil(tierRequiredRP * 0.30);
}

function matAppendRPEvent_(userId, amount, eventId, timestamp) {
  const uid = String(userId || '').trim();
  const points = Math.max(0, matFiniteNumber_(amount, 0));
  const id = String(eventId || '').trim();
  if (!uid || !id || points <= 0) return false;
  const sheet = matGetExamSheet_();
  const exists = matReadObjects_(sheet).some(function (row) {
    return String(row.RecordType || '').toUpperCase() === 'RP_EVENT' && String(row.AttemptID || '') === id;
  });
  if (exists) return false;
  matAppendObject_(sheet, {
    RecordType: 'RP_EVENT', AttemptID: id, UserID: uid, RPEarned: points,
    SubmittedAt: timestamp || matNowIso_(), RewardStatus: 'COMMITTED'
  });
  const student = matFindStudentById_(uid);
  if (student) {
    const weeklyRPByUser = matGetWeeklyRPByUser_();
    const monthlyRPByUser = matGetMonthlyRPByUser_();
    matApplyPeriodRankPromotion_(student, weeklyRPByUser[uid], monthlyRPByUser[uid]);
  }
  return true;
}

function matGetExamStatsByUser_() {
  const totals = {};
  matReadObjects_(matGetExamSheet_()).forEach(function (record) {
    if (!matIsExamRecord_(record)) return;
    const status = String(record.RewardStatus || '').toUpperCase();
    if (status && status !== 'COMMITTED') return;
    const uid = String(record.UserID || '');
    if (!uid) return;
    if (!totals[uid]) totals[uid] = { matches: 0, correct: 0, wrong: 0, accuracy: 0, dates: {} };
    const stat = totals[uid];
    stat.matches += 1;
    stat.correct += Math.max(0, matFiniteNumber_(record.Correct, 0));
    stat.wrong += Math.max(0, matFiniteNumber_(record.Wrong, 0));
    const dateKey = matDateKey_(record.SubmittedAt);
    if (dateKey) stat.dates[dateKey] = true;
  });
  const today = matDateKey_(matNowIso_());
  const yesterday = matOffsetDateKey_(today, -1);
  Object.keys(totals).forEach(function (uid) {
    const stat = totals[uid];
    const answered = stat.correct + stat.wrong;
    stat.accuracy = answered ? Math.round((stat.correct / answered) * 1000) / 10 : 0;
    // A day counts once even if the student takes multiple exams that day.
    // A streak remains active through today or yesterday, using Dhaka-local dates.
    const dates = stat.dates || {};
    const latest = Object.keys(dates).sort().pop() || '';
    let cursor = latest && (latest === today || latest === yesterday) ? latest : '';
    let streak = 0;
    while (cursor && dates[cursor]) {
      streak += 1;
      cursor = matOffsetDateKey_(cursor, -1);
    }
    stat.streak = streak;
    delete stat.dates;
  });
  return totals;
}

function matBuildTop10_() {
  const monthlyRPByUser = matGetMonthlyRPByUser_();
  const rows = matReadObjects_(matGetStudentsSheet_()).map(matNormaliseStudent_).map(function (student) {
    student.MonthlyRP = Math.max(0, Number(monthlyRPByUser[String(student.UserID || '')] || 0));
    return student;
  });
  rows.sort(function (a, b) {
    return Number(b.MonthlyRP || 0) - Number(a.MonthlyRP || 0) ||
      Number(b.XP || 0) - Number(a.XP || 0) ||
      String(a.Name || '').localeCompare(String(b.Name || ''));
  });
  return rows.slice(0, MAT_CONFIG.TOP_ACTIVITY_SIZE).map(function (r, i) {
    return {
      userId: String(r.UserID),
      name: String(r.Name || 'Medical Student'),
      monthlyRP: Number(r.MonthlyRP || 0),
      monthStart: matMonthStartKey_(),
      rank: String(r.Rank || MAT_RANKS[0]),
      position: i + 1
    };
  });
}

function matInitializeTop10Snapshot_() {
  const props = PropertiesService.getScriptProperties();
  if (!props.getProperty(MAT_TOP10_PROPERTY)) matSaveTop10Snapshot_(matBuildTop10_());
}

function matGetTop10Snapshot_() {
  const raw = PropertiesService.getScriptProperties().getProperty(MAT_TOP10_PROPERTY);
  if (raw) {
    try {
      const arr = JSON.parse(raw);
      const currentMonth = matMonthStartKey_();
      if (Array.isArray(arr) && arr.every(function (row) { return row && Object.prototype.hasOwnProperty.call(row, 'monthlyRP') && String(row.monthStart || '') === currentMonth; })) return arr;
    } catch (_) {}
  }
  const baseline = matBuildTop10_();
  matSaveTop10Snapshot_(baseline);
  return baseline;
}

function matSaveTop10Snapshot_(snapshot) {
  PropertiesService.getScriptProperties().setProperty(MAT_TOP10_PROPERTY, JSON.stringify(snapshot || []));
}

function matEnqueueTop10Changes_(oldRows, newRows, eventTime, sourceAttemptId) {
  const oldList = Array.isArray(oldRows) ? oldRows : [];
  const newList = Array.isArray(newRows) ? newRows : [];
  const oldMap = {};
  const newMap = {};
  oldList.forEach(function (r) { oldMap[String(r.userId)] = r; });
  newList.forEach(function (r) { newMap[String(r.userId)] = r; });
  const events = [];

  newList.forEach(function (current) {
    const id = String(current.userId);
    const previous = oldMap[id];
    if (!previous) {
      events.push({
        userId: id,
        message: '🏆 Medical Top 10: ' + current.name + ' entered at #' + current.position +
          ' with ' + current.monthlyRP + ' Monthly RP. Event time: ' + matFormatTime_(eventTime) + '.'
      });
      return;
    }
    if (current.position >= previous.position) return;

    const crossed = oldList.filter(function (other) {
      if (String(other.userId) === id || Number(other.position) >= Number(previous.position)) return false;
      const theirNew = newMap[String(other.userId)];
      return !theirNew || Number(theirNew.position) > Number(current.position);
    }).map(function (other) {
      const theirNew = newMap[String(other.userId)];
      const gap = Number(current.monthlyRP || 0) - Number(other.monthlyRP || 0);
      return other.name + ' (now ' + (theirNew ? '#' + theirNew.position : 'outside Top 10') +
        ', gap ' + gap + ' RP)';
    });

    const message = crossed.length
      ? '📊 Medical leaderboard activity: ' + current.name + ' climbed #' + previous.position +
        ' → #' + current.position + ' and passed ' + crossed.join('; ') +
        '. Event time: ' + matFormatTime_(eventTime) + '.'
      : '📈 Medical leaderboard activity: ' + current.name + ' climbed #' + previous.position +
        ' → #' + current.position + ' (' + current.monthlyRP + ' Monthly RP). Event time: ' + matFormatTime_(eventTime) + '.';
    events.push({ userId: id, message: message });
  });

  if (!events.length) return;
  const sheet = matGetExamSheet_();
  const source = String(sourceAttemptId || eventTime || 'unknown-event');
  const existingIds = new Set(matReadObjects_(sheet).filter(function (r) {
    return String(r.RecordType || '').toUpperCase() === 'ACTIVITY';
  }).map(function (r) { return String(r.ActivityID || ''); }));
  events.forEach(function (event) {
    const activityId = source + ':TOP10:' + event.userId;
    if (existingIds.has(activityId)) return;
    matAppendObject_(sheet, {
      RecordType: 'ACTIVITY',
      ActivityID: activityId,
      ActivityCreatedAt: eventTime,
      ActivityMessage: event.message,
      NotificationStatus: 'PENDING',
      SentAt: '',
      RetryCount: 0,
      LastError: ''
    });
    existingIds.add(activityId);
  });
}

/* -------------------------- Persistent FIFO notifications --------------------- */

function matDrainActivityQueue_() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) return { sent: 0, remaining: 'queued' };
  let sent = 0;
  try {
    const sheet = matGetExamSheet_();
    const all = matReadObjects_(sheet);
    const today = matDateKey_(matNowIso_());
    let sentToday = all.filter(function (r) {
      return String(r.RecordType || '').toUpperCase() === 'ACTIVITY' &&
        String(r.NotificationStatus || '').toUpperCase() === 'SENT' &&
        matDateKey_(r.SentAt) === today;
    }).length;

    // FIFO by the original activity timestamp; no pending notification expires.
    const pending = all.filter(function (r) {
      return String(r.RecordType || '').toUpperCase() === 'ACTIVITY' &&
        String(r.NotificationStatus || '').toUpperCase() !== 'SENT';
    }).sort(function (a, b) {
      return String(a.ActivityCreatedAt || '').localeCompare(String(b.ActivityCreatedAt || '')) ||
        String(a.ActivityID || '').localeCompare(String(b.ActivityID || ''));
    });

    for (let i = 0; i < pending.length && sentToday < MAT_CONFIG.ACTIVITY_DAILY_LIMIT; i++) {
      const item = pending[i];
      const rowStatus = String(item.NotificationStatus || '').toUpperCase();
      if (rowStatus === 'SENDING') {
        const marker = String(item.LastError || '');
        const stamp = marker.indexOf('SENDING_AT:') === 0 ? marker.slice('SENDING_AT:'.length) : '';
        const started = stamp ? new Date(stamp).getTime() : 0;
        if (started && Date.now() - started < 10 * 60 * 1000) break; // Preserve FIFO while a send may still be running.
        // Recover a stale claim after a timed-out/terminated Apps Script execution.
      }
      matUpdateObjectRow_(sheet, item._rowNumber, {
        NotificationStatus: 'SENDING',
        LastError: 'SENDING_AT:' + matNowIso_()
      });
      try {
        matTelegramSend_(String(item.ActivityMessage || 'Medical leaderboard activity'));
        matUpdateObjectRow_(sheet, item._rowNumber, {
          NotificationStatus: 'SENT',
          SentAt: matNowIso_(),
          RetryCount: Math.max(0, matFiniteNumber_(item.RetryCount, 0)),
          LastError: ''
        });
        sent += 1;
        sentToday += 1;
      } catch (err) {
        matUpdateObjectRow_(sheet, item._rowNumber, {
          NotificationStatus: 'PENDING',
          RetryCount: Math.max(0, matFiniteNumber_(item.RetryCount, 0)) + 1,
          LastError: matErrorText_(err).slice(0, 450)
        });
        // Preserve FIFO: don't pass a failed older notification to send a newer one.
        break;
      }
    }

    const nowRows = matReadObjects_(sheet);
    const remaining = nowRows.filter(function (r) {
      return String(r.RecordType || '').toUpperCase() === 'ACTIVITY' &&
        String(r.NotificationStatus || '').toUpperCase() !== 'SENT';
    }).length;
    return { sent: sent, sentToday: sentToday, dailyLimit: MAT_CONFIG.ACTIVITY_DAILY_LIMIT, pending: remaining };
  } finally {
    lock.releaseLock();
  }
}

function matTelegramSendPhoto_(base64, mimeType, fileName, caption) {
  const botToken = matScriptProperty_('TELEGRAM_BOT_TOKEN');
  const chatId = matScriptProperty_('TELEGRAM_OWNER_CHAT_ID');
  if (!botToken || !chatId) throw new Error('Existing Telegram bot is not configured in Script Properties.');
  const allowed = ['image/png', 'image/jpeg', 'image/webp'];
  if (allowed.indexOf(String(mimeType || '')) < 0) throw new Error('Screenshot must be PNG, JPG, or WebP.');
  const bytes = Utilities.base64Decode(String(base64 || ''));
  if (!bytes.length || bytes.length > 3 * 1024 * 1024) throw new Error('Screenshot must be 3 MB or smaller.');
  const blob = Utilities.newBlob(bytes, mimeType, String(fileName || 'MAT-issue-screenshot').replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 100));
  const response = UrlFetchApp.fetch('https://api.telegram.org/bot' + botToken + '/sendPhoto', {
    method: 'post',
    payload: { chat_id: chatId, caption: String(caption || '').slice(0, 1024), photo: blob },
    muteHttpExceptions: true
  });
  let body = {};
  try { body = JSON.parse(response.getContentText() || '{}'); } catch (_) {}
  if (response.getResponseCode() < 200 || response.getResponseCode() >= 300 || body.ok !== true) {
    throw new Error('Telegram screenshot delivery failed: ' + String(body.description || response.getResponseCode()));
  }
  return body;
}

function matSubmitIssueReport_(p) {
  const message = String(p.message || '').trim().slice(0, 3500);
  if (!message) throw new Error('Write a short description of the issue.');
  const details = [
    '🛠️ Medical Admission Tracker — New issue report',
    'Name: ' + String(p.name || 'Website visitor').slice(0, 100),
    'Email: ' + String(p.email || 'Not provided').slice(0, 180),
    'Phone: ' + String(p.phone || 'Not provided').slice(0, 40),
    'Rating: ' + (Number(p.rating) >= 1 && Number(p.rating) <= 4 ? Number(p.rating) + '/4' : 'Not provided'),
    'Page: ' + String(p.pageUrl || 'Medical Admission Tracker').slice(0, 300),
    '',
    'Issue:',
    message
  ].join('\n');
  const screenshot = String(p.screenshotBase64 || '');
  let screenshotAttached = false;
  let screenshotError = '';
  if (screenshot) {
    // Keep the issue report deliverable even if Telegram rejects the optional
    // image. The text report includes the exact image-upload failure for follow-up.
    try {
      matTelegramSendPhoto_(
        screenshot,
        String(p.screenshotMimeType || ''),
        String(p.screenshotName || 'MAT-issue-screenshot'),
        'New MAT issue report screenshot attached.'
      );
      screenshotAttached = true;
    } catch (photoError) {
      screenshotError = matErrorText_(photoError);
    }
  }
  const reportText = details + (screenshotError
    ? '\n\n⚠️ Screenshot upload failed: ' + screenshotError
    : '');
  matTelegramSend_(reportText);
  return {
    success: true,
    delivered: true,
    screenshotAttached: screenshotAttached,
    screenshotError: screenshotError
  };
}

function matTelegramSend_(message) {
  const botToken = matScriptProperty_('TELEGRAM_BOT_TOKEN');
  const chatId = matScriptProperty_('TELEGRAM_OWNER_CHAT_ID');
  if (!botToken || !chatId) throw new Error('Set TELEGRAM_BOT_TOKEN and TELEGRAM_OWNER_CHAT_ID in Script Properties.');
  const url = 'https://api.telegram.org/bot' + botToken + '/sendMessage';
  const response = UrlFetchApp.fetch(url, {
    method: 'post',
    contentType: 'application/json',
    payload: JSON.stringify({ chat_id: chatId, text: String(message || '').slice(0, 3900), disable_web_page_preview: true }),
    muteHttpExceptions: true
  });
  let body = {};
  try { body = JSON.parse(response.getContentText() || '{}'); } catch (_) {}
  if (response.getResponseCode() < 200 || response.getResponseCode() >= 300 || body.ok !== true) {
    throw new Error('Telegram send failed: ' + String(body.description || response.getResponseCode()));
  }
  return body;
}


/* ------------------------ Public student profile statistics --------------------- */
function matPublicStudentDirectoryEntry_(student, weeklyByUser, examStatsByUser) {
  const profile = matPublicProfile_(student, false);
  const uid = String(student.UserID || '');
  const weeklyRP = Math.max(0, matFiniteNumber_(weeklyByUser && weeklyByUser[uid], 0));
  const stats = (examStatsByUser && examStatsByUser[uid]) || { matches: 0, correct: 0, wrong: 0, accuracy: 0, streak: 0 };
  profile.weeklyRP = weeklyRP;
  profile.weeklyRankPoints = weeklyRP;
  profile.matches = Math.max(0, matFiniteNumber_(stats.matches, 0));
  profile.completedExams = profile.matches;
  profile.correctCount = Math.max(0, matFiniteNumber_(stats.correct, 0));
  profile.wrongCount = Math.max(0, matFiniteNumber_(stats.wrong, 0));
  profile.accuracy = Math.max(0, matFiniteNumber_(stats.accuracy, 0));
  profile.streak = Math.max(0, matFiniteNumber_(stats.streak, 0));
  return profile;
}

/* ---------------------------- Authenticated student search --------------------- */
/**
 * Search the student directory without returning private email/token fields.
 * Only authenticated students can query it.
 */
function matSearchStudents_(p) {
  p = p || {};
  const viewer = matAuthenticate_(p);
  const query = matCleanText_(p.query || p.term || p.q || '', 80).toLowerCase();
  if (query.length < 2) return { success: true, query: query, count: 0, entries: [], users: [] };

  const tokens = query.split(/\s+/).filter(Boolean);
  const requestedLimit = Number(p.limit);
  const limit = Number.isFinite(requestedLimit)
    ? Math.min(20, Math.max(1, Math.floor(requestedLimit)))
    : 12;
  const matched = matReadObjects_(matGetStudentsSheet_()).map(matNormaliseStudent_).filter(function (student) {
    if (String(student.UserID || '') === String(viewer.UserID || '')) return false;
    const searchable = [student.Name, student.College, student.Batch].join(' ').toLowerCase();
    return tokens.every(function (token) { return searchable.indexOf(token) >= 0; });
  });
  matched.sort(function (a, b) {
    const nameA = String(a.Name || '').toLowerCase();
    const nameB = String(b.Name || '').toLowerCase();
    const prefixA = nameA.indexOf(query) === 0 ? 0 : 1;
    const prefixB = nameB.indexOf(query) === 0 ? 0 : 1;
    return prefixA - prefixB || nameA.localeCompare(nameB);
  });
  const weeklyByUser = matGetWeeklyRPByUser_();
  const examStatsByUser = matGetExamStatsByUser_();
  const entries = matched.slice(0, limit).map(function (student) {
    return matPublicStudentDirectoryEntry_(student, weeklyByUser, examStatsByUser);
  });
  return { success: true, query: query, count: matched.length, entries: entries, users: entries };
}

/* -------------------------- Google Sheets friendships -------------------------- */
function matFriendAuthenticate_(p) {
  // Firebase users and persistent Google Sheets guest sessions can both use Friends.
  // matAuthenticate_ validates the Firebase ID token or the unguessable guest token
  // and returns only the account represented by that credential.
  return matAuthenticate_(p || {});
}

function matFriendRows_() {
  return matReadObjects_(matGetFriendsSheet_());
}

function matFriendPublicRequest_(row, incoming) {
  const fromStudent = matFindStudentById_(String(row.FromUserID || ''));
  const toStudent = matFindStudentById_(String(row.ToUserID || ''));
  return {
    id: String(row.RecordID || ''),
    fromUid: String(row.FromUserID || ''),
    toUid: String(row.ToUserID || ''),
    fromName: String(row.FromName || 'Student'),
    fromIsGoldName: fromStudent ? matPromoHasGoldName_(fromStudent) : false,
    fromShowGoldName: !fromStudent || String(fromStudent.ShowGoldName == null || fromStudent.ShowGoldName === '' ? 'TRUE' : fromStudent.ShowGoldName).toUpperCase() !== 'FALSE',
    fromCollege: String(row.FromCollege || ''),
    fromBatch: String(row.FromBatch || ''),
    toName: String(row.ToName || 'Student'),
    toIsGoldName: toStudent ? matPromoHasGoldName_(toStudent) : false,
    toShowGoldName: !toStudent || String(toStudent.ShowGoldName == null || toStudent.ShowGoldName === '' ? 'TRUE' : toStudent.ShowGoldName).toUpperCase() !== 'FALSE',
    status: String(row.Status || 'pending'),
    direction: incoming ? 'incoming' : 'outgoing',
    createdAt: String(row.CreatedAt || '')
  };
}

function matFriendConnections_(p) {
  const user = matFriendAuthenticate_(p);
  const uid = String(user.UserID);
  const rows = matFriendRows_();
  const friendIds = new Set();
  const incoming = [];
  const outgoing = [];
  rows.forEach(function (row) {
    const kind = String(row.RecordType || '').toUpperCase();
    const status = String(row.Status || '').toLowerCase();
    if (kind === 'FRIENDSHIP' && status === 'accepted') {
      const a = String(row.UserA || ''), b = String(row.UserB || '');
      if (a === uid && b) friendIds.add(b);
      else if (b === uid && a) friendIds.add(a);
    }
    if (kind !== 'REQUEST' || status !== 'pending') return;
    if (String(row.ToUserID || '') === uid) incoming.push(matFriendPublicRequest_(row, true));
    if (String(row.FromUserID || '') === uid) outgoing.push(matFriendPublicRequest_(row, false));
  });
  const studentById = {};
  matReadObjects_(matGetStudentsSheet_()).forEach(function (student) {
    const id = String(student.UserID || '');
    if (id) studentById[id] = matNormaliseStudent_(student);
  });
  const weeklyByUser = matGetWeeklyRPByUser_();
  const examStatsByUser = matGetExamStatsByUser_();
  const friends = Array.from(friendIds).map(function (id) {
    return studentById[id] ? matPublicStudentDirectoryEntry_(studentById[id], weeklyByUser, examStatsByUser) : null;
  }).filter(Boolean).sort(function (a, b) {
    return String(a.name || '').localeCompare(String(b.name || ''));
  });
  return { success: true, friendIds: Array.from(friendIds), friends: friends, incoming: incoming, outgoing: outgoing };
}

function matSendFriendRequest_(p) {
  const user = matFriendAuthenticate_(p);
  const uid = String(user.UserID);
  const targetId = String(p.targetUserId || '').trim();
  if (!targetId || targetId === uid) throw new Error('নিজের account-এ friend request পাঠানো যাবে না।');
  const target = matFindStudentById_(targetId);
  if (!target) {
    throw new Error('এই student-কে পাওয়া যায়নি। আবার search করে চেষ্টা করুন।');
  }
  // Guest profiles are valid targets too; do not allow sending to an unknown ID.
  // Existing-request and self-request checks below still prevent duplicates and self-links.
  const lock = LockService.getScriptLock();
  lock.waitLock(MAT_LOCK_WAIT_MS);
  try {
    const rows = matFriendRows_();
    const relation = rows.find(function (r) {
      const status = String(r.Status || '').toLowerCase();
      if (status !== 'pending' && status !== 'accepted') return false;
      const kind = String(r.RecordType || '').toUpperCase();
      if (kind === 'FRIENDSHIP') return status === 'accepted' &&
        [String(r.UserA), String(r.UserB)].includes(uid) &&
        [String(r.UserA), String(r.UserB)].includes(targetId);
      if (kind === 'REQUEST') return (String(r.FromUserID) === uid && String(r.ToUserID) === targetId) ||
        (String(r.FromUserID) === targetId && String(r.ToUserID) === uid);
      return false;
    });
    if (relation) {
      const kind = String(relation.RecordType || '').toUpperCase();
      if (kind === 'FRIENDSHIP') throw new Error('এই student ইতিমধ্যে আপনার friend।');
      if (String(relation.FromUserID) === targetId) throw new Error('এই student-এর request আগে থেকেই এসেছে। Accept বা Reject করুন।');
      throw new Error('Friend request ইতিমধ্যে পাঠানো হয়েছে।');
    }
    const now = matNowIso_();
    matAppendObject_(matGetFriendsSheet_(), {
      RecordID: Utilities.getUuid(),
      RecordType: 'REQUEST',
      FromUserID: uid,
      ToUserID: targetId,
      FromName: matSheetSafeText_(matCleanText_(user.Name || 'Student', 80)),
      FromCollege: matSheetSafeText_(matCleanText_(user.College || '', 120)),
      FromBatch: matSheetSafeText_(matCleanText_(user.Batch || '', 40)),
      ToName: matSheetSafeText_(matCleanText_(target.Name || 'Student', 80)),
      Status: 'pending',
      CreatedAt: now,
      UpdatedAt: now
    });
  } finally {
    lock.releaseLock();
  }
  return matFriendConnections_(p);
}

function matResolveFriendRequest_(p, nextStatus) {
  const user = matFriendAuthenticate_(p);
  const uid = String(user.UserID);
  const requestId = String(p.requestId || '').trim();
  if (!requestId) throw new Error('Friend request ID প্রয়োজন।');
  const lock = LockService.getScriptLock();
  lock.waitLock(MAT_LOCK_WAIT_MS);
  try {
    const sheet = matGetFriendsSheet_();
    const rows = matReadObjects_(sheet);
    const request = rows.find(function (r) {
      return String(r.RecordID || '') === requestId &&
        String(r.RecordType || '').toUpperCase() === 'REQUEST' &&
        String(r.Status || '').toLowerCase() === 'pending';
    });
    if (!request) throw new Error('এই request আর pending নেই।');
    const from = String(request.FromUserID || ''), to = String(request.ToUserID || '');
    if (nextStatus === 'accepted') {
      if (to !== uid) throw new Error('শুধু request পাওয়া student এটি accept করতে পারবেন।');
      if (!from || from === uid) throw new Error('Friend request-টি সঠিক নয়।');
      const existing = rows.some(function (r) {
        return String(r.RecordType || '').toUpperCase() === 'FRIENDSHIP' &&
          String(r.Status || '').toLowerCase() === 'accepted' &&
          [String(r.UserA), String(r.UserB)].includes(uid) &&
          [String(r.UserA), String(r.UserB)].includes(from);
      });
      if (!existing) {
        const pair = [uid, from].sort();
        matAppendObject_(sheet, {
          RecordID: Utilities.getUuid(), RecordType: 'FRIENDSHIP',
          UserA: pair[0], UserB: pair[1], Status: 'accepted',
          CreatedAt: matNowIso_(), UpdatedAt: matNowIso_()
        });
      }
    } else if (nextStatus === 'rejected' && to !== uid) {
      throw new Error('শুধু request পাওয়া student এটি reject করতে পারবেন।');
    } else if (nextStatus === 'cancelled' && from !== uid) {
      throw new Error('শুধু request পাঠানো student এটি cancel করতে পারবেন।');
    }
    matUpdateObjectRow_(sheet, request._rowNumber, { Status: nextStatus, UpdatedAt: matNowIso_() });
  } finally {
    lock.releaseLock();
  }
  return matFriendConnections_(p);
}

function matRemoveFriend_(p) {
  const user = matFriendAuthenticate_(p);
  const uid = String(user.UserID);
  const targetId = String(p.targetUserId || '').trim();
  if (!targetId || targetId === uid) throw new Error('Friend ID সঠিক নয়।');
  const lock = LockService.getScriptLock();
  lock.waitLock(MAT_LOCK_WAIT_MS);
  try {
    const sheet = matGetFriendsSheet_();
    const rows = matReadObjects_(sheet);
    let removed = false;
    rows.forEach(function (row) {
      if (String(row.RecordType || '').toUpperCase() !== 'FRIENDSHIP' ||
          String(row.Status || '').toLowerCase() !== 'accepted') return;
      const a = String(row.UserA || ''), b = String(row.UserB || '');
      if ((a === uid && b === targetId) || (b === uid && a === targetId)) {
        matUpdateObjectRow_(sheet, row._rowNumber, { Status: 'removed', UpdatedAt: matNowIso_() });
        removed = true;
      }
    });
    if (!removed) throw new Error('এই student এখন আপনার friend নয়।');
  } finally {
    lock.releaseLock();
  }
  return matFriendConnections_(p);
}

/* --------------------------- Account deletion ---------------------------------- */
/**
 * Remove the authenticated account's Medical Sheets data. This validates Firebase
 * directly so cleanup can be retried if a client-side deletion step fails later.
 */
function matRequestGuestDeletion_(p) {
  const user = matAuthenticate_(p);
  if (String(user.AccountType || '').toUpperCase() !== 'GUEST') throw new Error('This flow is only for Guest accounts.');
  const lock = LockService.getScriptLock();
  lock.waitLock(MAT_LOCK_WAIT_MS);
  try {
    const latest = matFindStudentById_(user.UserID);
    if (!latest || String(latest.AccountType || '').toUpperCase() !== 'GUEST') throw new Error('Guest account not found.');
    if (latest.GuestDeletionScheduledAt) {
      const scheduled = Date.parse(String(latest.GuestDeletionScheduledAt));
      if (Number.isFinite(scheduled) && scheduled > Date.now()) {
        return { success: true, pending: true, requestedAt: String(latest.GuestDeletionRequestedAt || ''), scheduledAt: String(latest.GuestDeletionScheduledAt), user: matPublicProfile_(latest, true) };
      }
    }
    const now = Date.now();
    const requestedAt = new Date(now).toISOString();
    const scheduledAt = new Date(now + 72 * 60 * 60 * 1000).toISOString();
    matUpdateObjectRow_(matGetStudentsSheet_(), latest._rowNumber, {
      GuestDeletionRequestedAt: requestedAt,
      GuestDeletionScheduledAt: scheduledAt,
      GuestDeletionReason: '',
      LastSeenAt: requestedAt,
      UpdatedAt: requestedAt
    });
    const updated = matFindStudentById_(user.UserID);
    matGuestDeletionAudit_(user.UserID,'SELF_DELETION_REQUESTED',user,'',scheduledAt,'Guest initiated deletion');
    return { success: true, pending: true, requestedAt: requestedAt, scheduledAt: scheduledAt, user: matPublicProfile_(updated, true) };
  } finally {
    lock.releaseLock();
  }
}

function matCancelGuestDeletion_(p) {
  const user = matAuthenticate_(p);
  if (String(user.AccountType || '').toUpperCase() !== 'GUEST') throw new Error('This flow is only for Guest accounts.');
  const lock = LockService.getScriptLock();
  lock.waitLock(MAT_LOCK_WAIT_MS);
  try {
    const latest = matFindStudentById_(user.UserID);
    if (!latest || String(latest.AccountType || '').toUpperCase() !== 'GUEST') throw new Error('Guest account not found.');
    const scheduled = Date.parse(String(latest.GuestDeletionScheduledAt || ''));
    if (!Number.isFinite(scheduled) || !latest.GuestDeletionScheduledAt || scheduled <= Date.now()) {
      throw new Error('The deletion window has ended or no deletion is pending.');
    }
    matUpdateObjectRow_(matGetStudentsSheet_(), latest._rowNumber, {
      GuestDeletionRequestedAt: '',
      GuestDeletionScheduledAt: '',
      GuestDeletionReason: '',
      LastSeenAt: matNowIso_(),
      UpdatedAt: matNowIso_()
    });
    const updated = matFindStudentById_(user.UserID);
    matGuestDeletionAudit_(user.UserID,'SELF_DELETION_CANCELLED',user,String(latest.GuestDeletionScheduledAt||''),'','Guest cancelled own deletion');
    return { success: true, pending: false, user: matPublicProfile_(updated, true) };
  } finally {
    lock.releaseLock();
  }
}

function matDeleteAccount_(p) {
  p = p || {};
  const idToken = String(p.idToken || p.firebaseIdToken || '').trim();
  if (!idToken) throw new Error('Firebase ID token is required to delete an account.');
  const firebaseUser = matVerifyFirebaseIdToken_(idToken);
  const userId = String(firebaseUser.localId || '');
  if (!userId) throw new Error('Firebase identity could not be verified for account deletion.');
  const superAdminEmail = String(matScriptProperty_('MAT_SUPER_ADMIN_EMAIL') || '').trim().toLowerCase();
  const authenticatedEmail = String(firebaseUser.email || '').trim().toLowerCase();
  if (superAdminEmail && authenticatedEmail && authenticatedEmail === superAdminEmail) {
    throw new Error('Super Admin account deletion is permanently disabled.');
  }

  const lock = LockService.getScriptLock();
  lock.waitLock(MAT_LOCK_WAIT_MS);
  let result;
  try {
    const studentsSheet = matGetStudentsSheet_();
    const student = matFindStudentById_(userId);
    if (student && String(student.AccountType || '').toUpperCase() === 'GUEST') {
      throw new Error('A registered Firebase account is required for password-verified account deletion.');
    }

    const friendsSheet = matGetFriendsSheet_();
    const friendRows = matReadObjects_(friendsSheet);
    const friendRowNumbers = friendRows.filter(function (row) {
      const kind = String(row.RecordType || '').toUpperCase();
      if (kind === 'REQUEST') {
        return String(row.FromUserID || '') === userId || String(row.ToUserID || '') === userId;
      }
      if (kind === 'FRIENDSHIP') {
        return String(row.UserA || '') === userId || String(row.UserB || '') === userId;
      }
      return false;
    }).map(function (row) { return row._rowNumber; });
    const deletedFriendRows = matDeleteRows_(friendsSheet, friendRowNumbers);

    const examSheet = matGetExamSheet_();
    const examRows = matReadObjects_(examSheet);
    const activitySourceMarker = 'MAT-' + userId + '-';
    const top10TargetMarker = ':TOP10:' + userId;
    const examRowNumbers = examRows.filter(function (row) {
      // Remove every row owned by this UID, not only visible exam rows. This
      // includes RP_EVENT / MONTHLY_START ledger entries and queued activity
      // notifications, so deleted users cannot reappear in weekly/monthly boards.
      if (String(row.UserID || '') === userId) return true;
      if (String(row.RecordType || '').toUpperCase() !== 'ACTIVITY') return false;
      const activityId = String(row.ActivityID || '');
      return activityId.indexOf(activitySourceMarker) >= 0 || activityId.endsWith(top10TargetMarker);
    }).map(function (row) { return row._rowNumber; });
    const deletedExamAndActivityRows = matDeleteRows_(examSheet, examRowNumbers);

    let deletedProfile = false;
    if (student && student._rowNumber) {
      matSupabaseDeleteUserOperationalData_(userId);
      studentsSheet.deleteRow(student._rowNumber);
      deletedProfile = true;
    }
    matSaveTop10Snapshot_(matBuildTop10_());

    result = {
      success: true,
      deleted: true,
      userId: userId,
      deletedProfile: deletedProfile,
      deletedFriendRows: deletedFriendRows,
      deletedExamAndActivityRows: deletedExamAndActivityRows,
      message: 'Medical account data deleted. Finish deleting the Firebase account in the client.'
    };
  } finally {
    lock.releaseLock();
  }
  return result;
}

/* ---------------------------- Spreadsheet helpers ---------------------------- */

function matDeleteRows_(sheet, rowNumbers) {
  const rows = Array.from(new Set((rowNumbers || []).map(Number).filter(function (row) {
    return Number.isInteger(row) && row >= 2;
  }))).sort(function (a, b) { return b - a; });
  rows.forEach(function (rowNumber) { sheet.deleteRow(rowNumber); });
  return rows.length;
}

function matGetStudentsSheet_() {
  return matEnsureSheet_(MAT_CONFIG.PROFILE_SPREADSHEET_ID, MAT_CONFIG.PROFILE_TAB,
    MAT_STUDENT_HEADERS, ['UserID', 'Name']);
}

function matGetFriendsSheet_() {
  return matEnsureSheet_(MAT_CONFIG.PROFILE_SPREADSHEET_ID, MAT_FRIENDS_TAB,
    MAT_FRIEND_HEADERS, ['RecordID', 'RecordType']);
}

function matGetExamSheet_() {
  const sheet = matEnsureSheet_(MAT_CONFIG.EXAM_SPREADSHEET_ID, MAT_CONFIG.EXAM_TAB,
    MAT_EXAM_HEADERS, ['AttemptID', 'UserID']);
  matNormalizeExamSheetFormats_(sheet);
  return sheet;
}

/**
 * Prevent Google Sheets from interpreting an exam duration such as "1:30"
 * as a clock time. Older rows that were auto-converted to a Date (1899) are
 * restored to the original minutes:seconds display before being stored as text.
 */
function matNormalizeExamSheetFormats_(sheet) {
  const headers = matHeaders_(sheet);
  const timeCol = headers.indexOf('TimeUsed') + 1;
  const submittedCol = headers.indexOf('SubmittedAt') + 1;
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return;

  if (timeCol > 0) {
    const range = sheet.getRange(2, timeCol, lastRow - 1, 1);
    const values = range.getValues();
    let changed = false;
    values.forEach(function (row, i) {
      const value = row[0];
      if (value instanceof Date && !isNaN(value.getTime())) {
        // The legacy "m:ss" value was auto-parsed as a clock time. Its hour
        // and minute components correspond to the original minutes/seconds.
        const clock = Utilities.formatDate(value, sheet.getParent().getSpreadsheetTimeZone(), 'H:mm');
        const parts = clock.split(':');
        row[0] = String(Number(parts[0])) + ':' + String(parts[1] || '00').padStart(2, '0');
        changed = true;
      } else if (typeof value === 'number' && Number.isFinite(value) && value >= 0 && value < 1) {
        // A legacy "m:ss" clock parse stores the first field as hours and
        // the second as minutes. Restore those components as minutes:seconds.
        const totalMinutes = Math.round(value * 24 * 60);
        row[0] = Math.floor(totalMinutes / 60) + ':' + String(totalMinutes % 60).padStart(2, '0');
        changed = true;
      }
    });
    range.setNumberFormat('@');
    if (changed) range.setValues(values);
  }

  if (submittedCol > 0) {
    sheet.getRange(2, submittedCol, lastRow - 1, 1).setNumberFormat('dd mmm yyyy, hh:mm AM/PM');
  }
}

function matEnsureSheet_(spreadsheetId, desiredName, requiredHeaders, identityHeaders) {
  const ss = SpreadsheetApp.openById(spreadsheetId);
  const sheets = ss.getSheets();
  let sheet = ss.getSheetByName(desiredName);

  // If the user already made the columns on Sheet1, reuse that sheet by headers.
  if (!sheet) {
    sheet = sheets.find(function (candidate) {
      const lastCol = candidate.getLastColumn();
      if (!lastCol) return false;
      const headers = candidate.getRange(1, 1, 1, lastCol).getDisplayValues()[0].map(function (x) { return String(x).trim(); });
      return identityHeaders.every(function (h) { return headers.indexOf(h) !== -1; });
    }) || null;
  }

  // Rename only a truly blank sole default tab. Never overwrite an unfamiliar sheet.
  if (!sheet) {
    const blank = sheets.find(function (candidate) { return candidate.getLastRow() === 0 && candidate.getLastColumn() === 0; });
    if (blank && sheets.length === 1) {
      blank.setName(desiredName);
      sheet = blank;
    } else {
      sheet = ss.insertSheet(desiredName);
    }
  }

  let lastCol = sheet.getLastColumn();
  let headers = lastCol > 0
    ? sheet.getRange(1, 1, 1, lastCol).getDisplayValues()[0].map(function (x) { return String(x).trim(); })
    : [];
  while (headers.length && !headers[headers.length - 1]) headers.pop();

  if (!headers.length) {
    sheet.getRange(1, 1, 1, requiredHeaders.length).setValues([requiredHeaders]);
    sheet.setFrozenRows(1);
    return sheet;
  }

  const missing = requiredHeaders.filter(function (h) { return headers.indexOf(h) === -1; });
  if (missing.length) {
    sheet.getRange(1, headers.length + 1, 1, missing.length).setValues([missing]);
  }
  sheet.setFrozenRows(1);
  return sheet;
}

function matHeaders_(sheet) {
  const width = sheet.getLastColumn();
  if (!width) throw new Error('Missing header row in sheet ' + sheet.getName());
  return sheet.getRange(1, 1, 1, width).getDisplayValues()[0].map(function (h) { return String(h).trim(); });
}

function matReadObjects_(sheet) {
  const lastRow = sheet.getLastRow();
  const headers = matHeaders_(sheet);
  if (lastRow < 2) return [];
  const values = sheet.getRange(2, 1, lastRow - 1, headers.length).getValues();
  return values.map(function (row, i) {
    const obj = { _rowNumber: i + 2 };
    headers.forEach(function (header, j) { if (header) obj[header] = row[j]; });
    return obj;
  }).filter(function (obj) {
    return headers.some(function (header) { return header && obj[header] !== '' && obj[header] != null; });
  });
}

function matAppendObject_(sheet, obj) {
  const headers = matHeaders_(sheet);
  const row = headers.map(function (header) {
    return Object.prototype.hasOwnProperty.call(obj, header) ? obj[header] : '';
  });
  const rowNumber = sheet.getLastRow() + 1;
  sheet.getRange(rowNumber, 1, 1, headers.length).setValues([row]);
  return rowNumber;
}

function matUpdateObjectRow_(sheet, rowNumber, obj) {
  if (!rowNumber || rowNumber < 2) throw new Error('Invalid spreadsheet row.');
  const headers = matHeaders_(sheet);
  const range = sheet.getRange(rowNumber, 1, 1, headers.length);
  const values = range.getValues()[0];
  headers.forEach(function (header, i) {
    if (header && Object.prototype.hasOwnProperty.call(obj, header)) values[i] = obj[header];
  });
  range.setValues([values]);
}

function matFindStudentById_(userId) {
  const target = String(userId || '');
  return matReadObjects_(matGetStudentsSheet_()).find(function (r) {
    return String(r.UserID || '') === target;
  }) || null;
}

function matFindExamByAttempt_(attemptId) {
  const target = String(attemptId || '');
  return matReadObjects_(matGetExamSheet_()).find(function (r) {
    return matIsExamRecord_(r) && String(r.AttemptID || '') === target;
  }) || null;
}

function matNormaliseStudent_(r) {
  const row = Object.assign({}, r || {});
  row.UserID = String(row.UserID || '');
  row.Name = String(row.Name || (String(row.AccountType).toUpperCase() === 'GUEST' ? 'Guest Student' : 'Medical Student'));
  row.XP = Math.max(0, matFiniteNumber_(row.XP, 0));
  row.RP = Math.max(0, matFiniteNumber_(row.RP, 0));
  row.PB = Math.max(0, matFiniteNumber_(row.PB, 0));
  row.PBEntries = JSON.stringify(matParsePBEntries_(row.PBEntries));
  row.TotalRP = Math.max(row.RP, matFiniteNumber_(row.TotalRP, row.RP));
  row.HighestWeeklyRP = Math.max(0, matFiniteNumber_(row.HighestWeeklyRP, 0));
  row.HighestMonthlyRP = Math.max(0, matFiniteNumber_(row.HighestMonthlyRP, 0));
  // Recalculate level from authoritative cumulative XP using the current progression curve.
  row.Level = matGetLevel_(row.XP);
  const storedRank = String(row.Rank || '').trim();
  if (/^Immortal(?:\s+[VIX]+)?$/i.test(storedRank)) row.Rank = 'Immortal';
  else if (MAT_RANKS.indexOf(storedRank) === -1) row.Rank = MAT_RANKS[0];
  return row;
}

function matReconcileStoredRankProgress_(source) {
  let student = matNormaliseStudent_(source);
  student = matPrepareRankProgress_(student, matGetStudentsSheet_());
  // Persist legacy Immortal V/IV/III/II/I records as the single canonical Immortal rank.
  if (source && source._rowNumber && /^Immortal(?:\s+[VIX]+)?$/i.test(String(source.Rank || '').trim()) &&
      String(source.Rank || '').trim() !== 'Immortal') {
    student.UpdatedAt = matNowIso_();
    matUpdateObjectRow_(matGetStudentsSheet_(), source._rowNumber, {
      Rank: 'Immortal',
      UpdatedAt: student.UpdatedAt
    });
  }
  const rankIndex = MAT_RANKS.indexOf(String(student.Rank || MAT_RANKS[0]));
  if (rankIndex < 0 || rankIndex >= MAT_RANKS.length - 1) return student;

  // Repair accounts that already had enough RP before immediate promotion was
  // deployed, so profile/leaderboard reads cannot leave them stuck in an old rank.
  const rankResult = matApplyRankProgress_(student.Rank, student.RP, 0);
  if (rankResult.promoted <= 0) return student;

  student.Rank = rankResult.rank;
  student.RP = rankResult.rp;
  student.TotalRP = Math.max(student.TotalRP, student.RP) + rankResult.bonusRP;
  student.UpdatedAt = matNowIso_();
  if (student._rowNumber) {
    matUpdateObjectRow_(matGetStudentsSheet_(), student._rowNumber, {
      Rank: student.Rank,
      RP: student.RP,
      TotalRP: student.TotalRP,
      RankProgressVersion: MAT_RANK_PROGRESS_VERSION,
      UpdatedAt: student.UpdatedAt
    });
    if (rankResult.bonusRP > 0) {
      matAppendRPEvent_(student.UserID, rankResult.bonusRP, 'RANK-BONUS-REPAIR-' + String(student.UserID) + '-' + String(student.UpdatedAt), student.UpdatedAt);
    }
  }
  return student;
}

function matGuestAutoDeletionAt_(student, weeklyRP) {
  const s = student || {};
  if (String(s.AccountType || '').toUpperCase() !== 'GUEST') return '';
  const deadlines = [];
  const scheduled = Date.parse(String(s.GuestDeletionScheduledAt || ''));
  if (Number.isFinite(scheduled) && scheduled > 0) deadlines.push(scheduled);

  const lastSeen = Date.parse(String(s.LastSeenAt || s.CreatedAt || ''));
  const currentWeeklyRP = Math.max(0, matFiniteNumber_(weeklyRP, 0));
  if (Number.isFinite(lastSeen) && lastSeen > 0) {
    if (currentWeeklyRP === 0) {
      const zeroRP = Date.parse(String(s.GuestZeroRPAt || ''));
      const inactivityAnchor = Number.isFinite(zeroRP) && zeroRP > 0
        ? Math.max(zeroRP, lastSeen)
        : lastSeen;
      deadlines.push(inactivityAnchor + 21 * 86400000);
    } else {
      deadlines.push(lastSeen + 90 * 86400000);
    }
  }
  return deadlines.length ? new Date(Math.min.apply(null, deadlines)).toISOString() : '';
}

function matPublicProfile_(r, includeEmail) {
  const s = matReconcileStoredRankProgress_(r);
  const monthlyRPByUser = matGetMonthlyRPByUser_();
  const highestMonthlyRPByUser = matGetHighestMonthlyRPByUser_();
  const weeklyRPByUser = matGetWeeklyRPByUser_();
  const weeklyRP = Math.max(0, Number(weeklyRPByUser[String(s.UserID || '')] || 0));
  const monthlyRP = Math.max(0, Number(monthlyRPByUser[String(s.UserID || '')] || 0));
  // Profile reads are observational; keep the stored Main Rank unchanged.
  const guestAutoDeletionAt = matGuestAutoDeletionAt_(s, weeklyRP);
  const highestMonthlyRP = Math.max(0, matFiniteNumber_(s.HighestMonthlyRP, 0), Number(highestMonthlyRPByUser[String(s.UserID || '')] || 0), monthlyRP);
  const result = {
    userId: s.UserID,
    uid: s.UserID,
    playerId: s.UserID,
    name: s.Name,
    username: s.Name,
    accountType: String(s.AccountType || 'GUEST'),
    // Public-safe deletion status: show scheduled deletion for any account type
    // when a deadline exists; automatic inactivity expiry applies to Guests.
    accountDeletionPending: !!String(s.GuestDeletionScheduledAt || '').trim(),
    accountDeletionScheduledAt: String(s.GuestDeletionScheduledAt || ''),
    accountDeletionReason: String(s.GuestDeletionReason || ''),
    autoDeletionAt: String(s.AccountType || '').toUpperCase() === 'GUEST' ? guestAutoDeletionAt : '',
    isAdmin: String(s.AccountType || '').toUpperCase() === 'REGISTERED' && matPromoIsAdmin_(s),
    isGoldName: matPromoHasGoldName_(s),
    showGoldName: String(s.ShowGoldName == null || s.ShowGoldName === '' ? 'TRUE' : s.ShowGoldName).toUpperCase() !== 'FALSE',
    college: String(s.College || ''),
    batch: String(s.Batch || ''),
    avatar: String(s.Avatar || ''),
    xp: s.XP,
    rankPoints: s.RP,
    rp: s.RP,
    pb: Math.max(0, matFiniteNumber_(s.PB, 0)) + Math.max(0, matFiniteNumber_(s.PromoPB, 0)),
    pendingPB: Math.max(0, matFiniteNumber_(s.PB, 0)) + Math.max(0, matFiniteNumber_(s.PromoPB, 0)),
    promoPB: Math.max(0, matFiniteNumber_(s.PromoPB, 0)),
    totalRP: Math.max(0, matFiniteNumber_(s.TotalRP, 0), matFiniteNumber_(s.RP, 0)),
    lifetimeRP: Math.max(0, matFiniteNumber_(s.TotalRP, 0), matFiniteNumber_(s.RP, 0)),
    weeklyRP: weeklyRP,
    weeklyRankPoints: weeklyRP,
    currentWeekStart: matWeekStartKey_(),
    monthlyRP: monthlyRP,
    monthlyRankPoints: monthlyRP,
    highestWeeklyRP: s.HighestWeeklyRP,
    highestMonthlyRP: highestMonthlyRP,
    level: s.Level,
    levelProgress: matGetLevelProgress_(s.XP),
    rank: s.Rank,
    rankProgress: matGetRankProgress_(s.Rank, s.RP),
    streak: (s.Streak != null && String(s.Streak).trim() !== '' && Number.isFinite(Number(s.Streak))) ? Math.max(0, Math.floor(Number(s.Streak))) : 0,
    highestStreak: Math.max(
      (s.Streak != null && String(s.Streak).trim() !== '' && Number.isFinite(Number(s.Streak))) ? Math.max(0, Math.floor(Number(s.Streak))) : 0,
      Math.max(0, Math.floor(matFiniteNumber_(s.HighestStreak, 0)))
    ),
    createdAt: String(s.CreatedAt || ''),
  };
  if (includeEmail) {
    // Private account-management fields are returned only to the authenticated account owner.
    result.email = String(s.Email || '');
    result.guestDeletionPending = String(s.AccountType || '').toUpperCase() === 'GUEST' && !!s.GuestDeletionScheduledAt;
    result.guestDeletionReason = String(s.GuestDeletionReason || '');
    result.guestDeletionRequestedAt = String(s.GuestDeletionRequestedAt || '');
    result.guestDeletionScheduledAt = String(s.GuestDeletionScheduledAt || '');
    result.guestAutoDeletionAt = guestAutoDeletionAt;
    result.streakActivityDates = matParseStreakDates_(s.StreakActivityDates, matDateKey_(matNowIso_()));
    result.lastStreakActivityDate = String(s.LastStreakActivityDate || '');
    result.includePendingFriends = String(s.FriendsIncludePending || '').toLowerCase() === 'true';
    // The authenticated owner needs the complete saved values to edit private
    // fields without losing them. This block is never returned by public leaderboard
    // or public-directory responses, which use matPublicProfile_(..., false).
    result.bio = String(s.Bio || '');
    result.address = String(s.Address || '');
    result.showBio = String(s.ShowBio || '').toUpperCase() === 'TRUE';
    result.showAddress = String(s.ShowAddress || '').toUpperCase() === 'TRUE';
    result.interests = (function () {
      try {
        const list = JSON.parse(String(s.Interests || '[]'));
        return Array.isArray(list) ? list.map(function (item) { return matCleanText_(item, 40); }).filter(Boolean).slice(0, 12) : [];
      } catch (_) {
        return String(s.Interests || '').split(',').map(function (item) { return matCleanText_(item, 40); }).filter(Boolean).slice(0, 12);
      }
    })();
    result.status = String(s.ProfileStatus || '');
    result.statusExpiresAt = String(s.ProfileStatusExpiresAt || '');
    result.showStudySummary = String(s.ShowStudySummary || '').toUpperCase() === 'TRUE';
    const noteExpiresAt = String(s.ProfileNoteExpiresAt || '');
    const noteExpiresMs = noteExpiresAt ? new Date(noteExpiresAt).getTime() : 0;
    result.note = noteExpiresMs > Date.now() ? String(s.ProfileNote || '') : '';
    result.noteExpiresAt = result.note ? noteExpiresAt : '';
    result.updatedAt = String(s.UpdatedAt || '');
  }
  return result;
}

function matApiUser_(r) {
  return matPublicProfile_(r, false);
}

/* -------------------------------- Small helpers ------------------------------- */

function matScriptProperty_(key) {
  return String(PropertiesService.getScriptProperties().getProperty(key) || '').trim();
}

function matApiHealth_() {
  return {
    success: true,
    service: 'Medical Admission Tracker API',
    status: 'ok',
    apiVersion: MAT_API_VERSION,
    capabilities: MAT_API_CAPABILITIES.slice()
  };
}

function matJson_(payload) {
  return ContentService.createTextOutput(JSON.stringify(payload)).setMimeType(ContentService.MimeType.JSON);
}

function matSha256_(text) {
  const bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(text), Utilities.Charset.UTF_8);
  return bytes.map(function (b) { return ('0' + ((b + 256) % 256).toString(16)).slice(-2); }).join('');
}

function matNowIso_() {
  return new Date().toISOString();
}

function matFormatTime_(value) {
  const d = value instanceof Date ? value : new Date(value || Date.now());
  if (isNaN(d.getTime())) return String(value || 'Unknown time');
  return Utilities.formatDate(d, MAT_CONFIG.TIME_ZONE, 'yyyy-MM-dd HH:mm:ss') + ' (Asia/Dhaka)';
}

function matDateKey_(value) {
  if (!value) return '';
  const d = value instanceof Date ? value : new Date(value);
  if (isNaN(d.getTime())) return '';
  return Utilities.formatDate(d, MAT_CONFIG.TIME_ZONE, 'yyyy-MM-dd');
}

function matParseStreakDates_(value, today) {
  let list = [];
  if (Array.isArray(value)) {
    list = value;
  } else if (typeof value === 'string' && value.trim()) {
    try {
      const parsed = JSON.parse(value);
      list = Array.isArray(parsed) ? parsed : [value];
    } catch (_) {
      list = value.split(',');
    }
  }
  const upperBound = String(today || matDateKey_(matNowIso_()));
  const unique = new Set();
  list.forEach(function (item) {
    let key = '';
    if (item instanceof Date) key = Utilities.formatDate(item, MAT_CONFIG.TIME_ZONE, 'yyyy-MM-dd');
    else key = String(item == null ? '' : item).trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(key) || key > upperBound) return;
    const parts = key.split('-').map(Number);
    const date = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]));
    if (date.getUTCFullYear() !== parts[0] || date.getUTCMonth() + 1 !== parts[1] || date.getUTCDate() !== parts[2]) return;
    unique.add(key);
  });
  return Array.from(unique).sort().slice(-366);
}

function matStreakLength_(dates, today) {
  const set = new Set(Array.isArray(dates) ? dates : []);
  const currentDate = String(today || matDateKey_(matNowIso_()));
  const yesterday = matOffsetDateKey_(currentDate, -1);
  let cursor = set.has(currentDate) ? currentDate : (set.has(yesterday) ? yesterday : '');
  let count = 0;
  while (cursor && set.has(cursor) && count < 366) {
    count += 1;
    cursor = matOffsetDateKey_(cursor, -1);
  }
  return count;
}

function matWeekStartKey_() {
  // Weekly leaderboard runs Saturday through Friday in Asia/Dhaka.
  // matDateKey_ converts the current instant to the Dhaka-local calendar date;
  // UTC is used below only for safe calendar-day arithmetic on that date key.
  const today = matDateKey_(matNowIso_());
  const parts = today.split('-').map(Number);
  const utc = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]));
  const weekday = utc.getUTCDay(); // Sunday=0
  const daysSinceSaturday = (weekday + 1) % 7;
  utc.setUTCDate(utc.getUTCDate() - daysSinceSaturday);
  return Utilities.formatDate(utc, 'UTC', 'yyyy-MM-dd');
}


function matMonthStartKey_() {
  const today = matDateKey_(matNowIso_());
  return today.slice(0, 7) + '-01';
}

function matOffsetMonthStartKey_(monthStart, offsetMonths) {
  const parts = String(monthStart || '').split('-').map(Number);
  if (parts.length !== 3 || !parts.every(Number.isFinite)) throw new Error('Invalid month key for monthly review.');
  const utc = new Date(Date.UTC(parts[0], parts[1] - 1 + Number(offsetMonths || 0), 1));
  return Utilities.formatDate(utc, 'UTC', 'yyyy-MM-dd');
}

function matOffsetDateKey_(dateKey, offsetDays) {
  const parts = String(dateKey || '').split('-').map(Number);
  if (parts.length !== 3 || !parts.every(Number.isFinite)) throw new Error('Invalid date key for weekly review.');
  const utc = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]));
  utc.setUTCDate(utc.getUTCDate() + Number(offsetDays || 0));
  return Utilities.formatDate(utc, 'UTC', 'yyyy-MM-dd');
}

function matSafeNonNegativeInt_(value, label) {
  const n = Number(value == null || value === '' ? 0 : value);
  if (!Number.isFinite(n) || n < 0 || Math.floor(n) !== n) throw new Error(label + ' must be a non-negative integer.');
  return n;
}

function matFiniteNumber_(value, fallback) {
  const n = Number(value);
  return Number.isFinite(n) ? n : (fallback == null ? 0 : fallback);
}

function matCleanText_(value, maxLength) {
  return String(value == null ? '' : value)
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .trim()
    .slice(0, maxLength || 120);
}

function matSheetSafeText_(value) {
  const text = String(value == null ? '' : value);
  return /^[=+@-]/.test(text) ? "'" + text : text;
}

function matIsExamRecord_(r) {
  const kind = String(r.RecordType || '').toUpperCase();
  return kind === 'EXAM' || (!kind && !!r.AttemptID && !!r.UserID);
}

function matErrorText_(err) {
  return String(err && err.message ? err.message : err || 'Unknown error').slice(0, 700);
}


/* MAT_PROMO_SYSTEM_V1 — promo PB is held separately from expiring PB. */
function matPromoFixedCode_(){return matScriptProperty_('MAT_PROMO_FIXED_CODE');}
const MAT_PROMO_TZ_='Asia/Dhaka';
function matPromoDate_(){return Utilities.formatDate(new Date(),MAT_PROMO_TZ_,'yyyy-MM-dd');}
function matPromoOffset_(key,n){const a=key.split('-').map(Number),d=new Date(Date.UTC(a[0],a[1]-1,a[2]));d.setUTCDate(d.getUTCDate()+n);return Utilities.formatDate(d,'UTC','yyyy-MM-dd');}
function matPromoPublic_(){
 const key=matPromoDate_(),a=key.split('-').map(Number),d=new Date(Date.UTC(a[0],a[1]-1,a[2])),w=d.getUTCDay();
 if(w===6){const e=matPromoOffset_(key,6).split('-').map(Number),m=['JAN','FEB','MAR','APR','MAY','JUN','JUL','AUG','SEP','OCT','NOV','DEC'];return {code:'WEEK '+String(a[2]).padStart(2,'0')+' '+m[a[1]-1]+' - '+String(e[2]).padStart(2,'0')+' '+m[e[1]-1],type:'weekly',period:key,reward:800};}
 return {code:'DAILY '+String(a[2]).padStart(2,'0')+'-'+String(a[1]).padStart(2,'0')+'-'+a[0],type:'daily',period:key,reward:200};
}
function matPromoSheets_(){
 const ss=SpreadsheetApp.openById(MAT_CONFIG.PROFILE_SPREADSHEET_ID);
 function get(n,h){let sh=ss.getSheetByName(n);if(!sh)sh=ss.insertSheet(n);if(!sh.getLastRow()){sh.getRange(1,1,1,h.length).setValues([h]);sh.setFrozenRows(1);}else{const old=matHeaders_(sh),miss=h.filter(x=>!old.includes(x));if(miss.length)sh.getRange(1,old.length+1,1,miss.length).setValues([miss]);}return sh;}
 return {admins:get('PromoAdmins',['Email','Role','Status','AddedAt','AddedBy','SuspendedUntil','UpdatedAt','UpdatedBy']),redemptions:get('PromoRedemptions',['RedemptionID','UserID','Code','Type','PeriodKey','RewardPB','RedeemedAt']),guestDeletionRequests:get('AdminGuestDeletionRequests',['RequestID','TargetUserID','Status','RequestedBy','RequestedAt','Reason','ReviewedBy','ReviewedAt','Decision']),guestDeletionAudit:get('GuestDeletionAudit',['EventID','TargetUserID','Event','ActorEmail','ActorRole','EventAt','PreviousDeadline','NewDeadline','Notes'])};
}
function matPromoEmail_(u){return String(u&&u.Email||'').trim().toLowerCase();}
var MAT_PROMO_ADMIN_EMAIL_LOOKUP_ = null;
var MAT_PROMO_GOLD_NAME_EMAIL_LOOKUP_ = null;
function matPromoAdminEmailLookup_(){
 if(MAT_PROMO_ADMIN_EMAIL_LOOKUP_)return MAT_PROMO_ADMIN_EMAIL_LOOKUP_;
 const lookup=Object.create(null),root=String(matScriptProperty_('MAT_SUPER_ADMIN_EMAIL')||'').trim().toLowerCase();
 if(root)lookup[root]=true;
 try{
  matReadObjects_(matPromoSheets_().admins).forEach(function(row){
   const email=String(row.Email||'').trim().toLowerCase();
   const status=String(row.Status||'').trim().toUpperCase(),until=Date.parse(String(row.SuspendedUntil||''));
   if(email&&(status==='ACTIVE'||(status==='SUSPENDED'&&Number.isFinite(until)&&until<=Date.now())))lookup[email]=true;
  });
 }catch(error){Logger.log('Promo admin badge lookup unavailable: '+error);}
 MAT_PROMO_ADMIN_EMAIL_LOOKUP_=lookup;
 return lookup;
}
function matPromoIsAdmin_(u){
 const email=matPromoEmail_(u);
 return !!(email&&matPromoAdminEmailLookup_()[email]);
}
function matPremiumNameAccessSheet_(){
 const ss=SpreadsheetApp.openById(MAT_CONFIG.PROFILE_SPREADSHEET_ID);
 let sh=ss.getSheetByName('PremiumNameAccess');
 if(!sh){sh=ss.insertSheet('PremiumNameAccess');sh.getRange(1,1,1,8).setValues([['UserID','Email','Name','Status','GrantedAt','GrantedBy','UpdatedAt','UpdatedBy']]);sh.setFrozenRows(1);}
 else {
  const old=matHeaders_(sh),missing=['UserID','Email','Name','Status','GrantedAt','GrantedBy','UpdatedAt','UpdatedBy'].filter(function(h){return old.indexOf(h)<0;});
  if(missing.length)sh.getRange(1,old.length+1,1,missing.length).setValues([missing]);
 }
 return sh;
}
function matPremiumNameAccessLookup_(){
 if(MAT_PROMO_GOLD_NAME_EMAIL_LOOKUP_)return MAT_PROMO_GOLD_NAME_EMAIL_LOOKUP_;
 const lookup=Object.create(null);
 try{
  matReadObjects_(matPremiumNameAccessSheet_()).forEach(function(row){
   if(String(row.Status||'').trim().toUpperCase()!=='ACTIVE')return;
   const userId=String(row.UserID||'').trim(),email=String(row.Email||'').trim().toLowerCase();
   if(userId)lookup['uid:'+userId]=true;
   if(email)lookup['email:'+email]=true;
  });
 }catch(error){Logger.log('Premium name access lookup unavailable: '+error);}
 MAT_PROMO_GOLD_NAME_EMAIL_LOOKUP_=lookup;
 return lookup;
}
function matPromoHasGoldName_(u){
 if(!u||String(u.AccountType||'').toUpperCase()!=='REGISTERED')return false;
 if(matPromoIsAdmin_(u))return true;
 const lookup=matPremiumNameAccessLookup_(),userId=String(u.UserID||u.userId||'').trim(),email=matPromoEmail_(u);
 return !!((userId&&lookup['uid:'+userId])||(email&&lookup['email:'+email]));
}
function matPromoRequireSuperAdmin_(p){
 const actor=matPromoRequireAdmin_(p),root=String(matScriptProperty_('MAT_SUPER_ADMIN_EMAIL')||'').trim().toLowerCase();
 if(!root||matPromoEmail_(actor)!==root)throw new Error('Only Super Admin can manage Premium Name access.');
 return actor;
}
function matAdminListPremiumNameAccess_(p){
 matPromoRequireSuperAdmin_(p);
 const latestByUser=Object.create(null);
 matReadObjects_(matPremiumNameAccessSheet_()).forEach(function(row){
  const id=String(row.UserID||'').trim();
  if(!id)return;
  if(!latestByUser[id]||Number(row._rowNumber||0)>Number(latestByUser[id]._rowNumber||0))latestByUser[id]=row;
 });
 const access=Object.keys(latestByUser).map(function(id){
  const row=latestByUser[id];if(String(row.Status||'').trim().toUpperCase()!=='ACTIVE')return null;
  const current=matFindStudentById_(id);
  return {userId:id,name:String(current&&current.Name||row.Name||''),email:String(current&&current.Email||row.Email||''),grantedAt:String(row.GrantedAt||''),status:'ACTIVE'};
 }).filter(Boolean);
 return {success:true,access:access};
}
function matAdminSetPremiumNameAccess_(p){
 const actor=matPromoRequireSuperAdmin_(p),userId=String(p&&p.userId||'').trim(),enabled=p&&p.enabled===true;
 if(!userId)throw new Error('Select a registered member.');
 const target=matFindStudentById_(userId);
 if(!target||String(target.AccountType||'').toUpperCase()!=='REGISTERED')throw new Error('Only registered members can receive Premium Name access.');
 const email=String(target.Email||'').trim().toLowerCase();
 if(!email)throw new Error('Member email is not available.');
 if(matPromoIsAdmin_(target))throw new Error('Admin members already have automatic Golden Name access.');
 const lock=LockService.getScriptLock();lock.waitLock(MAT_LOCK_WAIT_MS);
 let result;
 try{
  const sh=matPremiumNameAccessSheet_(),rows=matReadObjects_(sh),matches=rows.filter(function(row){return String(row.UserID||'').trim()===userId||String(row.Email||'').trim().toLowerCase()===email;});
  const old=matches.reduce(function(best,row){return !best||Number(row._rowNumber||0)>Number(best._rowNumber||0)?row:best;},null);
  const now=matNowIso_(),actorEmail=matPromoEmail_(actor);
  const values=enabled
   ? {UserID:userId,Email:email,Name:String(target.Name||''),Status:'ACTIVE',GrantedAt:old&&old.GrantedAt||now,GrantedBy:old&&old.GrantedBy||actorEmail,UpdatedAt:now,UpdatedBy:actorEmail}
   : {UserID:userId,Email:email,Name:String(target.Name||''),Status:'REVOKED',UpdatedAt:now,UpdatedBy:actorEmail};
  if(matches.length){matches.forEach(function(row){matUpdateObjectRow_(sh,row._rowNumber,values);});}
  else if(enabled){matAppendObject_(sh,values);}
  SpreadsheetApp.flush();
  const verified=matReadObjects_(sh).filter(function(row){return String(row.UserID||'').trim()===userId||String(row.Email||'').trim().toLowerCase()===email;});
  const latest=verified.reduce(function(best,row){return !best||Number(row._rowNumber||0)>Number(best._rowNumber||0)?row:best;},null);
  const actual=!!(latest&&String(latest.Status||'').trim().toUpperCase()==='ACTIVE');
  if(actual!==!!enabled)throw new Error('Golden Name access write verification failed. Please refresh and retry.');
  result={success:true,verified:true,enabled:actual,userId:userId,email:email};
 }finally{lock.releaseLock();}
 MAT_PROMO_GOLD_NAME_EMAIL_LOOKUP_=null;
 return result;
}
function matSetGoldNameVisibility_(p) {
  const user = matAuthenticate_(p);
  if (String(user.AccountType || '').toUpperCase() !== 'REGISTERED' || !matPromoHasGoldName_(user)) {
    throw new Error('Golden Name access required.');
  }
  const visible = p.showGoldName !== false && String(p.showGoldName).toLowerCase() !== 'false';
  matUpdateObjectRow_(matGetStudentsSheet_(), user._rowNumber, {
    ShowGoldName: visible ? 'TRUE' : 'FALSE',
    UpdatedAt: matNowIso_()
  });
  const updated = matFindStudentById_(user.UserID) || user;
  return { success: true, showGoldName: visible, user: matPublicProfile_(updated, true) };
}
function matPromoRequireAdmin_(p){const token=String(p&& (p.idToken||p.firebaseIdToken)||'').trim();if(!token)throw new Error('Registered Admin sign-in required.');const identity=matVerifyFirebaseIdToken_(token);if(identity.emailVerified!==true)throw new Error('Admin account email must be verified in Firebase.');const u=matAuthenticate_(p);u.Email=String(identity.email||'').trim().toLowerCase();if(String(u.AccountType).toUpperCase()!=='REGISTERED'||!matPromoIsAdmin_(u))throw new Error('Admin access required.');return u;}
function matAdminBootstrapStatus_(p){const u=matAuthenticate_(p);let verifiedEmail='';const token=String(p&&(p.idToken||p.firebaseIdToken)||'').trim();if(token){const identity=matVerifyFirebaseIdToken_(token);if(identity.emailVerified===true)verifiedEmail=String(identity.email||'').trim().toLowerCase();}u.Email=verifiedEmail;return {success:true,configured:!!matScriptProperty_('MAT_SUPER_ADMIN_EMAIL'),isAdmin:!!verifiedEmail&&String(u.AccountType).toUpperCase()==='REGISTERED'&&matPromoIsAdmin_(u)};}
function matSetInitialPromoSuperAdmin(email){const e=String(email||'').trim().toLowerCase();if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e))throw new Error('Valid email required.');const p=PropertiesService.getScriptProperties();if(p.getProperty('MAT_SUPER_ADMIN_EMAIL'))throw new Error('Super Admin already configured.');p.setProperty('MAT_SUPER_ADMIN_EMAIL',e);return 'Super Admin configured.';}

/* --------------------- Guest account deletion approval --------------------- */
// Request rows deliberately contain no Guest name, token, email, or profile data.
function matAdminGuestProfileData_(row) {
  row = row || {};
  const userId = String(row.UserID || '');
  const weeklyRPByUser = matGetWeeklyRPByUser_();
  const weeklyRP = Math.max(0, Number(
    row.WeeklyRP || row.WeeklyRankPoints || weeklyRPByUser[userId] || 0
  ) || 0);
  return {
    userId: userId,
    name: String(row.Name || row.DisplayName || 'Guest Student'),
    college: String(row.College || row.CollegeName || ''),
    batch: String(row.Batch || row.Class || row.HSCBatch || ''),
    rank: String(row.Rank || row.CurrentRank || 'Bronze'),
    level: Number(row.Level || 1),
    xp: Number(row.XP || row.TotalXP || 0),
    totalRP: Number(row.TotalRP || row.LifetimeRP || 0),
    weeklyRP: weeklyRP,
    monthlyRP: Number(row.MonthlyRP || 0),
    quizzes: Number(row.Quizzes || row.TotalQuizzes || 0),
    accuracy: Number(row.Accuracy || 0),
    accountType: String(row.AccountType || 'GUEST'),
    guestDeletionPending: !!row.GuestDeletionScheduledAt,
    guestDeletionRequestedAt: String(row.GuestDeletionRequestedAt || ''),
    guestDeletionScheduledAt: String(row.GuestDeletionScheduledAt || ''),
    guestDeletionReason: String(row.GuestDeletionReason || ''),
    guestAutoDeletionAt: matGuestAutoDeletionAt_(row, weeklyRP)
  };
}
function matAdminListGuestDeletionTargets_(p) {
  matPromoRequireAdmin_(p);
  const students = matReadObjects_(matGetStudentsSheet_()).filter(function (row) {
    return String(row.AccountType || '').toUpperCase() === 'GUEST';
  });
  return {success:true,guests:students.map(function (row) {
    const profile = matAdminGuestProfileData_(row);
    return Object.assign(profile, {deletionPending:!!row.GuestDeletionScheduledAt,requestedAt:String(row.GuestDeletionRequestedAt||''),scheduledAt:String(row.GuestDeletionScheduledAt||'')});
  })};
}
function matAdminCreateGuestDeletionRequest_(p) {
  const actor = matPromoRequireAdmin_(p), userId = String(p.userId || '').trim(), reason=String(p.reason||'').trim();
  if (!userId) throw new Error('Select a Guest account.');
  if(reason.length<5||reason.length>500)throw new Error('কারণ ৫ থেকে ৫০০ অক্ষরের মধ্যে লিখুন।');
  const lock = LockService.getScriptLock(); lock.waitLock(MAT_LOCK_WAIT_MS);
  try {
    const target = matFindStudentById_(userId);
    if (!target || String(target.AccountType || '').toUpperCase() !== 'GUEST') throw new Error('Guest account not found.');
    if (target.GuestDeletionScheduledAt) throw new Error('This Guest already has a deletion scheduled.');
    const sh = matPromoSheets_().guestDeletionRequests, rows = matReadObjects_(sh);
    const duplicate = rows.find(function (row) {
      return String(row.TargetUserID || '') === userId && String(row.Status || '').toUpperCase() === 'PENDING';
    });
    if (duplicate) { SpreadsheetApp.flush(); const verified=matReadObjects_(sh).some(function(row){return String(row.RequestID||'')===String(duplicate.RequestID) && String(row.Status||'').trim().toUpperCase()==='PENDING';}); if(!verified) throw new Error('Existing pending request could not be verified.'); return {success:true,requestId:String(duplicate.RequestID),status:'PENDING',existing:true,verified:true}; }
    const id = Utilities.getUuid(), now = matNowIso_();
    matAppendObject_(sh,{RequestID:id,TargetUserID:userId,Status:'PENDING',RequestedBy:matPromoEmail_(actor),RequestedAt:now,Reason:reason,ReviewedBy:'',ReviewedAt:'',Decision:''});
    SpreadsheetApp.flush();
    const saved = matReadObjects_(sh).find(function(row){return String(row.RequestID||'')===id && String(row.Status||'').trim().toUpperCase()==='PENDING';});
    if(!saved) throw new Error('Request could not be verified in the Super Admin approval queue. Please retry; no success was recorded.');
    matGuestDeletionAudit_(userId,'ADMIN_DELETION_REQUESTED',actor,'','','Request '+id);
    return {success:true,requestId:id,status:'PENDING',verified:true};
  } finally { lock.releaseLock(); }
}
function matAdminListGuestDeletionRequests_(p) {
  const actor = matPromoRequireAdmin_(p);
  const root = String(matScriptProperty_('MAT_SUPER_ADMIN_EMAIL') || '').trim().toLowerCase();
  if (!root || matPromoEmail_(actor) !== root) throw new Error('Only Super Admin can view Guest deletion requests.');
  SpreadsheetApp.flush();
  const rows = matReadObjects_(matPromoSheets_().guestDeletionRequests);
  return {success:true,requests:rows.filter(function(row){return String(row.Status||'').trim().toUpperCase()==='PENDING' && String(row.RequestID||'').trim();}).map(function(row){
    const userId = String(row.TargetUserID || '');
    const target = matFindStudentById_(userId);
    return {requestId:String(row.RequestID||''),userId:userId,name:target?String(target.Name||target.DisplayName||'Guest Student'):'Account unavailable',profile:target?matAdminGuestProfileData_(target):null,requestedAt:String(row.RequestedAt||''),requestedBy:String(row.RequestedBy||''),reason:String(row.Reason||'')};
  })};
}
function matAdminResolveGuestDeletionRequest_(p) {
  const actor = matPromoRequireAdmin_(p);
  const root = String(matScriptProperty_('MAT_SUPER_ADMIN_EMAIL') || '').trim().toLowerCase();
  if (!root || matPromoEmail_(actor) !== root) throw new Error('Only Super Admin can approve or reject Guest deletion.');
  const requestId = String(p.requestId || '').trim(), decision = String(p.decision || '').trim().toUpperCase();
  if (!requestId || ['APPROVE','REJECT'].indexOf(decision) < 0) throw new Error('Invalid approval decision.');
  const lock = LockService.getScriptLock(); lock.waitLock(MAT_LOCK_WAIT_MS);
  try {
    const sh = matPromoSheets_().guestDeletionRequests, row = matReadObjects_(sh).find(function(item){return String(item.RequestID||'')===requestId;});
    if (!row || String(row.Status||'').toUpperCase()!=='PENDING') throw new Error('Request is no longer pending.');
    const now = matNowIso_(), userId = String(row.TargetUserID||'');
    if (decision === 'APPROVE') {
      const target = matFindStudentById_(userId);
      if (!target || String(target.AccountType||'').toUpperCase()!=='GUEST') throw new Error('Guest account no longer exists.');
      // The existing scheduled Guest cleanup trigger performs the full Sheets cleanup.
      const scheduledAt = new Date(Date.now() + 72 * 60 * 60 * 1000).toISOString();
      matUpdateObjectRow_(matGetStudentsSheet_(),target._rowNumber,{GuestDeletionRequestedAt:now,GuestDeletionScheduledAt:scheduledAt,GuestDeletionReason:String(row.Reason||''),UpdatedAt:now});
    }
    matUpdateObjectRow_(sh,row._rowNumber,{Status:decision==='APPROVE'?'APPROVED':'REJECTED',ReviewedBy:matPromoEmail_(actor),ReviewedAt:now,Decision:decision});
    const latestTarget=matFindStudentById_(userId);
    matGuestDeletionAudit_(userId,decision==='APPROVE'?'ADMIN_DELETION_APPROVED':'ADMIN_DELETION_REJECTED',actor,'',latestTarget&&latestTarget.GuestDeletionScheduledAt||'', 'Request '+requestId);
    return {success:true,status:decision==='APPROVE'?'APPROVED':'REJECTED'};
  } finally { lock.releaseLock(); }
}


function matGuestDeletionAudit_(userId,event,actor,previousDeadline,newDeadline,notes){
  const email=matPromoEmail_(actor),root=String(matScriptProperty_('MAT_SUPER_ADMIN_EMAIL')||'').trim().toLowerCase();
  matAppendObject_(matPromoSheets_().guestDeletionAudit,{EventID:Utilities.getUuid(),TargetUserID:String(userId||''),Event:String(event||''),ActorEmail:email,ActorRole:email===root?'SUPER_ADMIN':'ADMIN',EventAt:matNowIso_(),PreviousDeadline:String(previousDeadline||''),NewDeadline:String(newDeadline||''),Notes:String(notes||'')});
}
function matAdminListGuestDeletionAudit_(p){
  const actor=matPromoRequireAdmin_(p),root=String(matScriptProperty_('MAT_SUPER_ADMIN_EMAIL')||'').trim().toLowerCase();
  if(!root||matPromoEmail_(actor)!==root)throw new Error('Only Super Admin can view deletion audit history.');
  const rows=matReadObjects_(matPromoSheets_().guestDeletionAudit);
  return {success:true,events:rows.slice(-100).reverse().map(function(row){return {eventId:String(row.EventID||''),userId:String(row.TargetUserID||''),event:String(row.Event||''),actor:String(row.ActorEmail||''),role:String(row.ActorRole||''),at:String(row.EventAt||''),previousDeadline:String(row.PreviousDeadline||''),newDeadline:String(row.NewDeadline||''),notes:String(row.Notes||'')};})};
}
function matAdminDeleteGuestDeletionAudit_(p){
  const actor=matPromoRequireAdmin_(p),root=String(matScriptProperty_('MAT_SUPER_ADMIN_EMAIL')||'').trim().toLowerCase();
  if(!root||matPromoEmail_(actor)!==root)throw new Error('Only Super Admin can remove deletion audit records.');
  const ids=Array.isArray(p.eventIds)?Array.from(new Set(p.eventIds.map(function(id){return String(id||'').trim();}).filter(Boolean))):[];
  if(!ids.length||ids.length>100)throw new Error('Select between 1 and 100 audit records.');
  const lock=LockService.getScriptLock();lock.waitLock(MAT_LOCK_WAIT_MS);
  try{
    const sheet=matPromoSheets_().guestDeletionAudit,values=sheet.getDataRange().getValues(),headers=values.length?values[0].map(String):[],idColumn=headers.indexOf('EventID');
    if(idColumn<0)throw new Error('Audit EventID column is missing.');
    const wanted=Object.create(null);ids.forEach(function(id){wanted[id]=true;});
    const rowsToDelete=[];
    for(let i=1;i<values.length;i++){const id=String(values[i][idColumn]||'').trim();if(id&&wanted[id])rowsToDelete.push(i+1);}
    if(rowsToDelete.length!==ids.length)throw new Error('One or more selected audit records were not found. Refresh the history and try again.');
    rowsToDelete.sort(function(a,b){return b-a;}).forEach(function(rowNumber){sheet.deleteRow(rowNumber);});
    SpreadsheetApp.flush();
    return {success:true,removed:rowsToDelete.length};
  }finally{lock.releaseLock();}
}
function matAdminCancelGuestDeletion_(p){
  const actor=matPromoRequireAdmin_(p),root=String(matScriptProperty_('MAT_SUPER_ADMIN_EMAIL')||'').trim().toLowerCase();
  if(!root||matPromoEmail_(actor)!==root)throw new Error('Only Super Admin can cancel an admin-approved Guest deletion.');
  const userId=String(p.userId||'').trim();if(!userId)throw new Error('Guest account required.');
  const lock=LockService.getScriptLock();lock.waitLock(MAT_LOCK_WAIT_MS);
  try{
    const target=matFindStudentById_(userId);
    if(!target||String(target.AccountType||'').toUpperCase()!=='GUEST')throw new Error('Guest account not found.');
    const old=String(target.GuestDeletionScheduledAt||'');if(!old||Date.parse(old)<=Date.now())throw new Error('No cancellable deletion is pending.');
    matUpdateObjectRow_(matGetStudentsSheet_(),target._rowNumber,{GuestDeletionRequestedAt:'',GuestDeletionScheduledAt:'',GuestDeletionReason:'',UpdatedAt:matNowIso_()});
    matGuestDeletionAudit_(userId,'ADMIN_DELETION_CANCELLED',actor,old,'','Cancelled by Super Admin');
    return {success:true,cancelled:true,userId:userId};
  }finally{lock.releaseLock();}
}
function matAdminExtendGuestDeletion_(p){
  const actor=matPromoRequireAdmin_(p),userId=String(p.userId||'').trim(),extensionMinutes=Math.round(Number(p.extensionMinutes)),reason=String(p.reason||'').trim();
  if(!userId||!Number.isSafeInteger(extensionMinutes)||extensionMinutes<1||extensionMinutes>525600)throw new Error('Choose an extension from 1 minute to 365 days.');
  if(!reason)throw new Error('Reason is required to extend a Guest deletion deadline.');
  if(reason.length>1000)throw new Error('Reason must be 1000 characters or fewer.');
  const lock=LockService.getScriptLock();lock.waitLock(MAT_LOCK_WAIT_MS);
  try{
    const target=matFindStudentById_(userId);
    if(!target||String(target.AccountType||'').toUpperCase()!=='GUEST')throw new Error('Guest account not found.');
    const old=String(target.GuestDeletionScheduledAt||''),oldMs=Date.parse(old);
    if(!old||!Number.isFinite(oldMs)||oldMs<=Date.now())throw new Error('Only an active pending deletion can be extended.');
    const next=new Date(oldMs+extensionMinutes*60000).toISOString();
    if(Date.parse(next)<=oldMs)throw new Error('A deadline cannot be shortened.');
    matUpdateObjectRow_(matGetStudentsSheet_(),target._rowNumber,{GuestDeletionScheduledAt:next,UpdatedAt:matNowIso_()});
    const durationLabel=extensionMinutes%1440===0?(extensionMinutes/1440)+' day(s)':extensionMinutes%60===0?(extensionMinutes/60)+' hour(s)':extensionMinutes+' minute(s)';
    matGuestDeletionAudit_(userId,'DEADLINE_EXTENDED',actor,old,next,'Extension: '+durationLabel+'. Reason: '+reason);
    return {success:true,userId:userId,previousDeadline:old,scheduledAt:next,extensionMinutes:extensionMinutes,reason:reason};
  }finally{lock.releaseLock();}
}

function matAdminListMembers_(p){
 const actor=matPromoRequireAdmin_(p),root=String(matScriptProperty_('MAT_SUPER_ADMIN_EMAIL')||'').trim().toLowerCase(),now=Date.now();
 const students=matReadObjects_(matGetStudentsSheet_()).filter(function(row){return String(row.AccountType||'').trim().toUpperCase()==='REGISTERED';}),byEmail=Object.create(null);
 students.forEach(function(row){const email=String(row.Email||'').trim().toLowerCase();if(email)byEmail[email]=row;});
 function memberRecord(email,role,status,until){
  const key=String(email||'').trim().toLowerCase(),student=byEmail[key]||null,profile=student?matPublicProfile_(student,false):null;
  return {email:matPromoEmail_(actor)===root?key:'',role:role,status:status,suspendedUntil:status==='SUSPENDED'?until:'',userId:student?String(student.UserID||''):'',websiteName:profile?String(profile.name||''):'',profile:profile};
 }
 const admins=matReadObjects_(matPromoSheets_().admins).filter(function(row){
  return String(row.Status||'').trim().toUpperCase()!=='REMOVED';
 }).map(function(row){
  const status=String(row.Status||'').trim().toUpperCase(),until=String(row.SuspendedUntil||''),untilMs=Date.parse(until),effective=status==='SUSPENDED'&&Number.isFinite(untilMs)&&untilMs<=now?'ACTIVE':status;
  return memberRecord(row.Email,'ADMIN',effective,until);
 });
 return {success:true,canManage:matPromoEmail_(actor)===root,members:[memberRecord(root,'SUPER_ADMIN','ACTIVE','')].concat(admins)};
}
function matAdminAddMember_(p){const actor=matPromoRequireAdmin_(p),root=String(matScriptProperty_('MAT_SUPER_ADMIN_EMAIL')||'').trim().toLowerCase();if(matPromoEmail_(actor)!==root)throw new Error('Only Super Admin can manage Admin Members.');const e=String(p.email||'').trim().toLowerCase();if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e))throw new Error('Valid registered email required.');const registered=matReadObjects_(matGetStudentsSheet_()).some(x=>String(x.AccountType||'').toUpperCase()==='REGISTERED'&&String(x.Email||'').trim().toLowerCase()===e);if(!registered)throw new Error('এই email দিয়ে আগে website-এ একবার sign in করতে হবে।');if(e===root)throw new Error('Already Super Admin.');const sh=matPromoSheets_().admins,rows=matReadObjects_(sh),r=rows.find(x=>String(x.Email||'').toLowerCase()===e);if(r)matUpdateObjectRow_(sh,r._rowNumber,{Status:'ACTIVE',SuspendedUntil:'',UpdatedAt:matNowIso_(),UpdatedBy:root});else matAppendObject_(sh,{Email:e,Role:'ADMIN',Status:'ACTIVE',AddedAt:matNowIso_(),AddedBy:root});MAT_PROMO_ADMIN_EMAIL_LOOKUP_=null;return matAdminListMembers_(p);}
function matAdminRemoveMember_(p){
  const actor=matPromoRequireAdmin_(p);
  const root=String(matScriptProperty_('MAT_SUPER_ADMIN_EMAIL')||'').trim().toLowerCase();
  if(matPromoEmail_(actor)!==root)throw new Error('Only Super Admin can manage Admin Members.');
  const email=String(p.email||'').trim().toLowerCase();
  if(!email||email===root)throw new Error('Super Admin cannot be removed.');
  const lock=LockService.getScriptLock();
  lock.waitLock(MAT_LOCK_WAIT_MS);
  try{
    const sheet=matPromoSheets_().admins;
    const member=matReadObjects_(sheet).find(row=>String(row.Email||'').trim().toLowerCase()===email);
    if(!member)throw new Error('Admin Member not found or already removed.');
    if(String(member.Status||'').trim().toUpperCase()==='REMOVED')throw new Error('Admin Member is already removed.');
    matUpdateObjectRow_(sheet,member._rowNumber,{
      Status:'REMOVED',SuspendedUntil:'',UpdatedAt:matNowIso_(),UpdatedBy:root
    });
    SpreadsheetApp.flush();
    const verified=matReadObjects_(sheet).find(row=>String(row.Email||'').trim().toLowerCase()===email);
    if(!verified||String(verified.Status||'').trim().toUpperCase()!=='REMOVED'){
      throw new Error('Admin access removal could not be verified. Refresh and try again.');
    }
    MAT_PROMO_ADMIN_EMAIL_LOOKUP_=null;
  }finally{
    lock.releaseLock();
  }
  const refreshed=matAdminListMembers_(p);
  return Object.assign({},refreshed,{removed:true,email:email,status:'REMOVED',verified:true});
}
function matAdminSuspendMember_(p){const actor=matPromoRequireAdmin_(p),root=String(matScriptProperty_('MAT_SUPER_ADMIN_EMAIL')||'').trim().toLowerCase();if(matPromoEmail_(actor)!==root)throw new Error('Only Super Admin can suspend Admin Members.');const e=String(p.email||'').trim().toLowerCase(),minutes=Math.round(Number(p.durationMinutes));if(!e||e===root)throw new Error('Super Admin cannot be suspended.');if(!Number.isSafeInteger(minutes)||minutes<1||minutes>525600)throw new Error('Suspension must be between 1 minute and 365 days.');const sh=matPromoSheets_().admins,r=matReadObjects_(sh).find(x=>String(x.Email||'').toLowerCase()===e);if(!r||String(r.Status||'').toUpperCase()==='REMOVED')throw new Error('Active Admin Member not found.');const until=new Date(Date.now()+minutes*60000).toISOString();matUpdateObjectRow_(sh,r._rowNumber,{Status:'SUSPENDED',SuspendedUntil:until,UpdatedAt:matNowIso_(),UpdatedBy:root});MAT_PROMO_ADMIN_EMAIL_LOOKUP_=null;return {success:true,email:e,status:'SUSPENDED',suspendedUntil:until};}
function matAdminReactivateMember_(p){const actor=matPromoRequireAdmin_(p),root=String(matScriptProperty_('MAT_SUPER_ADMIN_EMAIL')||'').trim().toLowerCase();if(matPromoEmail_(actor)!==root)throw new Error('Only Super Admin can reactivate Admin Members.');const e=String(p.email||'').trim().toLowerCase();if(!e||e===root)throw new Error('Invalid Admin Member.');const sh=matPromoSheets_().admins,r=matReadObjects_(sh).find(x=>String(x.Email||'').toLowerCase()===e);if(!r||String(r.Status||'').toUpperCase()==='REMOVED')throw new Error('Admin Member not found or already removed.');matUpdateObjectRow_(sh,r._rowNumber,{Status:'ACTIVE',SuspendedUntil:'',UpdatedAt:matNowIso_(),UpdatedBy:root});MAT_PROMO_ADMIN_EMAIL_LOOKUP_=null;return {success:true,email:e,status:'ACTIVE'};}
function matGetPromoInfo_(p){
 const c=matPromoPublic_();
 let u=null;
 // The public Daily/Weekly code is read-only information. A Visitor or an
 // expired/invalid Guest session may read it, but receives no private balance,
 // assigned code, or Admin data.
 try{u=matAuthenticate_(p||{});}catch(_){
  return {success:true,visitor:true,publicCode:c.code,publicType:c.type,rewardPB:c.reward,promoPB:null,isAdmin:false,adminCode:''};
 }
 let verifiedEmail='',isAdmin=false;
 const token=String(p&&(p.idToken||p.firebaseIdToken)||'').trim();
 if(token){
  const identity=matVerifyFirebaseIdToken_(token);
  if(identity.emailVerified===true)verifiedEmail=String(identity.email||'').trim().toLowerCase();
 }
 if(verifiedEmail&&String(u.AccountType).toUpperCase()==='REGISTERED'){
  u.Email=verifiedEmail;
  isAdmin=matPromoIsAdmin_(u);
 }
 return {success:true,visitor:false,publicCode:c.code,publicType:c.type,rewardPB:c.reward,promoPB:Math.max(0,matFiniteNumber_(u.PromoPB,0)),isAdmin,adminCode:isAdmin&&matScriptProperty_('MAT_PROMO_FIXED_ENABLED')!=='FALSE'?matPromoFixedCode_():''};
}
function matRedeemPromoCode_(p){
 const u=matAuthenticate_(p),input=String(p.code||'').trim().toUpperCase();if(!input)throw new Error('Promo Code লিখুন।');
 const lock=LockService.getScriptLock();lock.waitLock(MAT_LOCK_WAIT_MS);
 try{const sh=matPromoSheets_().redemptions,c=matPromoPublic_(),now=matNowIso_();let type,period,reward;
 if(input===matPromoFixedCode_() && matScriptProperty_('MAT_PROMO_FIXED_ENABLED')!=='FALSE'){type='unlimited';period='';reward=100000;}
 else if(input===c.code.toUpperCase()){type=c.type;period=c.period;reward=c.reward;}
 else throw new Error('এই Promo Code এখন valid নয়।');
 const rows=matReadObjects_(sh);if(type!=='unlimited'&&rows.some(r=>String(r.UserID)===String(u.UserID)&&String(r.Type)===type&&String(r.PeriodKey)===period))throw new Error('এই period-এর code আপনি ইতিমধ্যে redeem করেছেন।');
 const ss=matGetStudentsSheet_(),current=matFindStudentById_(u.UserID);if(!current)throw new Error('Student profile not found.');
 const balance=Math.max(0,matFiniteNumber_(current.PromoPB,0))+reward;
 matUpdateObjectRow_(ss,current._rowNumber,{PromoPB:balance,UpdatedAt:now});
 matAppendObject_(sh,{RedemptionID:Utilities.getUuid(),UserID:u.UserID,Code:input,Type:type,PeriodKey:period,RewardPB:reward,RedeemedAt:now});
 return {success:true,rewardPB:reward,promoPB:balance,user:matApiUser_(matFindStudentById_(u.UserID))};
 }finally{lock.releaseLock();}
}
function matAdminPromoStatus_(p){matPromoRequireAdmin_(p);const c=matPromoPublic_(),r=matReadObjects_(matPromoSheets_().redemptions);return {success:true,publicCode:c.code,publicType:c.type,publicRewardPB:c.reward,redemptions:r.length,unlimitedEnabled:matScriptProperty_('MAT_PROMO_FIXED_ENABLED')!=='FALSE'};}
function matAdminSetUnlimitedEnabled_(p){
 const actor=matPromoRequireAdmin_(p),root=String(matScriptProperty_('MAT_SUPER_ADMIN_EMAIL')||'').trim().toLowerCase();
 if(!root||matPromoEmail_(actor)!==root)throw new Error('Only Super Admin can change this setting.');
 const enabled=p.enabled===true||String(p.enabled).toLowerCase()==='true';
 const lock=LockService.getScriptLock();lock.waitLock(MAT_LOCK_WAIT_MS);
 try{
  PropertiesService.getScriptProperties().setProperty('MAT_PROMO_FIXED_ENABLED',enabled?'TRUE':'FALSE');
  const verified=matScriptProperty_('MAT_PROMO_FIXED_ENABLED')===(enabled?'TRUE':'FALSE');
  if(!verified)throw new Error('Admin-only Promo Code status save verification failed.');
  return {success:true,verified:true,enabled:verified&&enabled};
 }finally{lock.releaseLock();}
}
function matAdminSaveFixedPromoCode_(p){
 const actor=matPromoRequireAdmin_(p),root=String(matScriptProperty_('MAT_SUPER_ADMIN_EMAIL')||'').trim().toLowerCase();
 if(!root||matPromoEmail_(actor)!==root)throw new Error('Only Super Admin can change the Admin-only Promo Code settings.');
 const code=String(p.code||'').trim().toUpperCase();
 if(code.length<3||code.length>80||/^DAILY \d{2}-\d{2}-\d{4}$/.test(code)||/^WEEK \d{2} [A-Z]{3} - \d{2} [A-Z]{3}$/.test(code))throw new Error('Admin-only Promo Code must be 3–80 characters and cannot use a reserved Daily/Weekly format.');
 const reward=matSafeNonNegativeInt_(p.rewardPB,'Master Admin Reward PB');
 const limit=matSafeNonNegativeInt_(p.limitCount,'Master Admin redemption limit');
 const rawPeriod=String(p.limitPeriod||'').trim().toUpperCase();
 if(['DAILY','WEEKLY','MONTHLY','UNLIMITED'].indexOf(rawPeriod)<0)throw new Error('Choose a valid redemption limit period.');
 const period=rawPeriod;
 const enabled=p.enabled===false||String(p.enabled).toLowerCase()==='false'?'FALSE':'TRUE';
 const lock=LockService.getScriptLock();lock.waitLock(MAT_LOCK_WAIT_MS);
 try{
  const props=PropertiesService.getScriptProperties();
  props.setProperties({MAT_PROMO_FIXED_CODE:code,MAT_PROMO_FIXED_REWARD_PB:String(reward),MAT_PROMO_FIXED_LIMIT_COUNT:String(limit),MAT_PROMO_FIXED_LIMIT_PERIOD:period,MAT_PROMO_FIXED_ENABLED:enabled},false);
  const verified=matScriptProperty_('MAT_PROMO_FIXED_CODE')===code&&Number(matScriptProperty_('MAT_PROMO_FIXED_REWARD_PB'))===reward&&Number(matScriptProperty_('MAT_PROMO_FIXED_LIMIT_COUNT'))===limit&&matPromoNormalizePeriod_(matScriptProperty_('MAT_PROMO_FIXED_LIMIT_PERIOD'))===period&&matScriptProperty_('MAT_PROMO_FIXED_ENABLED')===enabled;
  if(!verified)throw new Error('Master Promo Settings save verification failed.');
  return {success:true,verified:true,code:code,rewardPB:reward,limitCount:limit,limitPeriod:period,enabled:enabled==='TRUE'};
 }finally{lock.releaseLock();}
}
function matPromoConfigSheets_() {
  const ss = SpreadsheetApp.openById(MAT_CONFIG.PROFILE_SPREADSHEET_ID);
  function ensure(name, headers) {
    let sh = ss.getSheetByName(name);
    if (!sh) sh = ss.insertSheet(name);
    if (!sh.getLastRow()) { sh.getRange(1,1,1,headers.length).setValues([headers]); sh.setFrozenRows(1); }
    else {
      const old = matHeaders_(sh), missing = headers.filter(h => old.indexOf(h) < 0);
      if (missing.length) sh.getRange(1, old.length + 1, 1, missing.length).setValues([missing]);
    }
    return sh;
  }
  return {
    global: ensure('PromoGlobalSettings', ['Key','Code','RewardPB','LimitCount','LimitPeriod','Enabled','UpdatedAt','UpdatedBy']),
    members: ensure('PromoMemberSettings', ['UserID','Name','Email','Code','RewardPB','LimitCount','LimitPeriod','Enabled','UpdatedAt','UpdatedBy','AdminCode','AdminRewardPB','AdminLimitCount','AdminLimitPeriod','AdminEnabled'])
  };
}
function matPromoNormalizePeriod_(value) {
  const p = String(value || '').trim().toUpperCase();
  return ['DAILY','WEEKLY','MONTHLY','UNLIMITED'].indexOf(p) >= 0 ? p : 'DAILY';
}
function matPromoWindowKey_(period, now) {
  const date = Utilities.formatDate(now || new Date(), MAT_CONFIG.TIME_ZONE, 'yyyy-MM-dd');
  if (period === 'UNLIMITED') return 'ALL';
  if (period === 'MONTHLY') return date.slice(0,7);
  if (period === 'WEEKLY') {
    const d = new Date(date + 'T12:00:00+06:00');
    const day = Number(Utilities.formatDate(d, MAT_CONFIG.TIME_ZONE, 'u'));
    d.setDate(d.getDate() - ((day + 1) % 7)); // Saturday is the week start.
    return Utilities.formatDate(d, MAT_CONFIG.TIME_ZONE, 'yyyy-MM-dd');
  }
  return date;
}
function matPromoReadConfig_() {
  const sh = matPromoConfigSheets_(), gs = matReadObjects_(sh.global), ms = matReadObjects_(sh.members);
  const g = gs.find(x => String(x.Key || '') === 'GLOBAL') || {};
  return { global:g, members:ms };
}
function matPromoEffectiveConfig_(user, kind, publicCode) {
  const all = matPromoReadConfig_(), own = all.members.find(x => String(x.UserID) === String(user.UserID)) || {};
  const global = all.global;
  const code = String(own.Code || '').trim() || String(global.Code || '').trim() || publicCode;
  const ownEnabled = String(own.Enabled || '').toUpperCase();
  const globalEnabled = String(global.Enabled || '').toUpperCase();
  const enabled = ownEnabled ? ownEnabled !== 'FALSE' : (globalEnabled ? globalEnabled !== 'FALSE' : true);
  const rewardRaw = own.RewardPB !== '' && own.RewardPB != null ? own.RewardPB : (global.RewardPB !== '' && global.RewardPB != null ? global.RewardPB : null);
  const reward = rewardRaw == null ? null : matSafeNonNegativeInt_(rewardRaw, 'Reward PB');
  const limitRaw = own.LimitCount !== '' && own.LimitCount != null ? own.LimitCount : (global.LimitCount !== '' && global.LimitCount != null ? global.LimitCount : null);
  const limitCount = limitRaw == null ? (kind === 'unlimited' ? 0 : 1) : matSafeNonNegativeInt_(limitRaw, 'Redemption limit');
  const periodRaw = String(own.LimitPeriod || '').trim() || String(global.LimitPeriod || '').trim();
  const limitPeriod = periodRaw ? matPromoNormalizePeriod_(periodRaw) : (kind === 'weekly' ? 'WEEKLY' : kind === 'daily' ? 'DAILY' : 'UNLIMITED');
  return { code:code, enabled:enabled, rewardPB:reward == null ? null : reward, limitCount:limitCount, limitPeriod:limitPeriod, hasMemberOverride:!!Object.keys(own).length, member:own, global:global };
}
function matPromoAdminMemberConfig_(row, code) {
  row = row || {};
  // A member-specific Admin override wins; otherwise use Super Admin's shared master settings.
  const configuredReward = matScriptProperty_('MAT_PROMO_FIXED_REWARD_PB');
  const rewardDefault = matSafeNonNegativeInt_(configuredReward === '' ? 100000 : configuredReward, 'Master Admin Reward PB');
  const limitDefault = matSafeNonNegativeInt_(matScriptProperty_('MAT_PROMO_FIXED_LIMIT_COUNT') || 0, 'Master Admin redemption limit');
  const periodDefault = matPromoNormalizePeriod_(matScriptProperty_('MAT_PROMO_FIXED_LIMIT_PERIOD') || 'UNLIMITED');
  const reward = row.AdminRewardPB === '' || row.AdminRewardPB == null ? rewardDefault : matSafeNonNegativeInt_(row.AdminRewardPB, 'Admin Reward PB');
  const count = row.AdminLimitCount === '' || row.AdminLimitCount == null ? limitDefault : matSafeNonNegativeInt_(row.AdminLimitCount, 'Admin redemption limit');
  const period = String(row.AdminLimitPeriod || '').trim() ? matPromoNormalizePeriod_(row.AdminLimitPeriod) : periodDefault;
  return {code:String(code || row.AdminCode || '').trim().toUpperCase(),enabled:String(row.AdminEnabled || 'TRUE').toUpperCase() !== 'FALSE',rewardPB:reward,limitCount:count,limitPeriod:period};
}
function matPromoCountForLimit_(rows, userId, code, period, windowKey) {
  // Limits apply to the specific code and member, not to unrelated codes the
  // member may have redeemed in the same period.
  const targetCode = String(code || '').trim().toUpperCase();
  return rows.filter(function (row) {
    if (String(row.UserID || '').trim() !== String(userId || '').trim()) return false;
    if (String(row.Code || '').trim().toUpperCase() !== targetCode) return false;
    const redeemedAt = row.RedeemedAt ? new Date(row.RedeemedAt) : null;
    if (redeemedAt && !isNaN(redeemedAt.getTime())) {
      return matPromoWindowKey_(period, redeemedAt) === windowKey;
    }
    // Backward-compatible fallback for ledger rows without a usable timestamp.
    return String(row.LimitPeriod || 'UNLIMITED').toUpperCase() === period &&
      String(row.LimitWindow || 'ALL') === windowKey;
  }).length;
}
function matAdminGetPromoConfig_(p) {
  const actor = matPromoRequireAdmin_(p), all = matPromoReadConfig_();
  const root = String(matScriptProperty_('MAT_SUPER_ADMIN_EMAIL') || '').trim().toLowerCase();
  const canManage = !!root && matPromoEmail_(actor) === root;
  const g = all.global;
  const fixedRewardRaw = matScriptProperty_('MAT_PROMO_FIXED_REWARD_PB');
  return {success:true, canManage:canManage, global:{
    code:String(g.Code || ''), rewardPB:g.RewardPB === '' || g.RewardPB == null ? '' : Number(g.RewardPB),
    limitCount:g.LimitCount === '' || g.LimitCount == null ? '' : Number(g.LimitCount),
    limitPeriod:String(g.LimitPeriod || 'DAILY'), enabled:String(g.Enabled || 'TRUE') !== 'FALSE'
  }, fixedCode:canManage ? matPromoFixedCode_() : '',
  fixedRewardPB:canManage ? matSafeNonNegativeInt_(fixedRewardRaw === '' ? 100000 : fixedRewardRaw, 'Master Admin Reward PB') : null,
  fixedLimitCount:canManage ? matSafeNonNegativeInt_(matScriptProperty_('MAT_PROMO_FIXED_LIMIT_COUNT') || 0, 'Master Admin redemption limit') : null,
  fixedLimitPeriod:canManage ? matPromoNormalizePeriod_(matScriptProperty_('MAT_PROMO_FIXED_LIMIT_PERIOD') || 'UNLIMITED') : '',
  fixedEnabled:matScriptProperty_('MAT_PROMO_FIXED_ENABLED') !== 'FALSE'};
}
function matAdminSavePromoConfig_(p) {
  const actor = matPromoRequireAdmin_(p);
  const code = String(p.code || '').trim().toUpperCase();
  matPromoValidateCustomCode_(code);

  const reward = p.rewardPB === '' || p.rewardPB == null ? '' : matSafeNonNegativeInt_(p.rewardPB, 'Reward PB');
  const count = p.limitCount === '' || p.limitCount == null ? '' : matSafeNonNegativeInt_(p.limitCount, 'Redemption limit');
  const period = matPromoNormalizePeriod_(p.limitPeriod);
  const enabled = p.enabled === false || String(p.enabled).toLowerCase() === 'false' ? 'FALSE' : 'TRUE';
  const expected = {Key:'GLOBAL',Code:code,RewardPB:reward,LimitCount:count,LimitPeriod:period,Enabled:enabled};
  const lock = LockService.getScriptLock();
  lock.waitLock(MAT_LOCK_WAIT_MS);
  try {
    const sh = matPromoConfigSheets_().global;
    const row = matReadObjects_(sh).find(x => String(x.Key) === 'GLOBAL');
    const values = Object.assign({}, expected, {UpdatedAt:matNowIso_(),UpdatedBy:matPromoEmail_(actor)});
    if (row) matUpdateObjectRow_(sh,row._rowNumber,values); else matAppendObject_(sh,values);
    SpreadsheetApp.flush();

    const saved = matReadObjects_(sh).find(x => String(x.Key) === 'GLOBAL');
    const verified = !!saved &&
      String(saved.Code || '') === expected.Code &&
      String(saved.RewardPB == null ? '' : saved.RewardPB) === String(expected.RewardPB) &&
      String(saved.LimitCount == null ? '' : saved.LimitCount) === String(expected.LimitCount) &&
      matPromoNormalizePeriod_(saved.LimitPeriod) === expected.LimitPeriod &&
      String(saved.Enabled || '').toUpperCase() === expected.Enabled;
    if (!verified) throw new Error('Global Promo Settings write could not be verified in Google Sheets. Nothing was reported as saved.');
    return {success:true,verified:true,global:{code:code,rewardPB:reward,limitCount:count,limitPeriod:period,enabled:enabled === 'TRUE'}};
  } finally {
    lock.releaseLock();
  }
}
function matAdminListPromoTargets_(p) {
  matPromoRequireAdmin_(p);
  const students = matReadObjects_(matGetStudentsSheet_()).filter(x => String(x.AccountType || '').toUpperCase() === 'REGISTERED');
  const settings = matPromoReadConfig_().members;
  const root = String(matScriptProperty_('MAT_SUPER_ADMIN_EMAIL') || '').trim().toLowerCase();
  const canManage = !!root && matPromoEmail_(matPromoRequireAdmin_(p)) === root;
  return {success:true,members:students.map(x => {
    const cfg = settings.find(y => String(y.UserID) === String(x.UserID)) || {};
    const adminTarget = matPromoIsAdmin_(x);
    const reveal = !adminTarget || canManage;
    return {userId:String(x.UserID),name:String(x.Name || ''),email:String(x.Email || ''),isAdmin:adminTarget,
      code:reveal ? String(adminTarget ? cfg.AdminCode || '' : cfg.Code || '') : '',
      rewardPB:reveal ? (adminTarget ? cfg.AdminRewardPB == null ? '' : cfg.AdminRewardPB : cfg.RewardPB == null ? '' : cfg.RewardPB) : '',
      limitCount:reveal ? (adminTarget ? cfg.AdminLimitCount == null ? '' : cfg.AdminLimitCount : cfg.LimitCount == null ? '' : cfg.LimitCount) : '',
      limitPeriod:reveal ? String(adminTarget ? cfg.AdminLimitPeriod || '' : cfg.LimitPeriod || '') : '',
      enabled:reveal ? String((adminTarget ? cfg.AdminEnabled : cfg.Enabled) || 'TRUE') !== 'FALSE' : true,
      hasOverride:reveal && !!(adminTarget ? cfg.AdminCode || cfg.AdminRewardPB != null || cfg.AdminLimitCount != null || cfg.AdminLimitPeriod || cfg.AdminEnabled : cfg.Code || cfg.RewardPB != null || cfg.LimitCount != null || cfg.LimitPeriod || cfg.Enabled)};
  })};
}
function matAdminSaveMemberPromo_(p) {
  const actor = matPromoRequireAdmin_(p);
  const userId = String(p.userId || '').trim();
  if (!userId) throw new Error('Select a registered member.');
  const code = String(p.code || '').trim().toUpperCase();
  matPromoValidateCustomCode_(code);

  const reward = p.rewardPB === '' || p.rewardPB == null ? '' : matSafeNonNegativeInt_(p.rewardPB, 'Reward PB');
  const count = p.limitCount === '' || p.limitCount == null ? '' : matSafeNonNegativeInt_(p.limitCount, 'Redemption limit');
  const period = String(p.limitPeriod || '').trim() ? matPromoNormalizePeriod_(p.limitPeriod) : '';
  const enabled = p.enabled === false || String(p.enabled).toLowerCase() === 'false' ? 'FALSE' : 'TRUE';
  const lock = LockService.getScriptLock();
  lock.waitLock(MAT_LOCK_WAIT_MS);
  try {
    const target = matFindStudentById_(userId);
    if (!target || String(target.AccountType || '').toUpperCase() !== 'REGISTERED') throw new Error('Registered member not found.');
    const adminTarget = matPromoIsAdmin_(target);
    // Only Super Admin may change promo settings for another Admin account.
    if (adminTarget) {
      const root = String(matScriptProperty_('MAT_SUPER_ADMIN_EMAIL') || '').trim().toLowerCase();
      if (!root || matPromoEmail_(actor) !== root) throw new Error('Only Super Admin can edit Admin-only Promo Code settings.');
    }

    const sh = matPromoConfigSheets_().members;
    const old = matReadObjects_(sh).find(x => String(x.UserID) === userId);
    const expected = adminTarget
      ? {UserID:userId,Name:String(target.Name || ''),Email:String(target.Email || ''),AdminCode:code,AdminRewardPB:reward,AdminLimitCount:count,AdminLimitPeriod:period,AdminEnabled:enabled}
      : {UserID:userId,Name:String(target.Name || ''),Email:String(target.Email || ''),Code:code,RewardPB:reward,LimitCount:count,LimitPeriod:period,Enabled:enabled};
    const values = Object.assign({}, expected, {UpdatedAt:matNowIso_(),UpdatedBy:matPromoEmail_(actor)});
    if (old) matUpdateObjectRow_(sh,old._rowNumber,values); else matAppendObject_(sh,values);
    SpreadsheetApp.flush();

    const saved = matReadObjects_(sh).find(x => String(x.UserID) === userId);
    const fields = Object.keys(expected);
    const verified = !!saved && fields.every(function (key) {
      const actual = saved[key] == null ? '' : saved[key];
      const wanted = expected[key] == null ? '' : expected[key];
      return String(actual) === String(wanted);
    });
    if (!verified) throw new Error('Member Promo Override write could not be verified in Google Sheets. Nothing was reported as saved.');
    return {success:true,verified:true,userId:userId,isAdmin:adminTarget};
  } finally {
    lock.releaseLock();
  }
}
function matAdminDeleteMemberPromo_(p) {
  const actor = matPromoRequireAdmin_(p);
  const userId = String(p.userId || '').trim();
  if (!userId) throw new Error('Select a registered member.');
  const lock = LockService.getScriptLock();
  lock.waitLock(MAT_LOCK_WAIT_MS);
  try {
    const target = matFindStudentById_(userId);
    if (target && matPromoIsAdmin_(target)) {
      const root = String(matScriptProperty_('MAT_SUPER_ADMIN_EMAIL') || '').trim().toLowerCase();
      if (!root || matPromoEmail_(actor) !== root) throw new Error('Only Super Admin can remove an Admin member promo override.');
    }
    const sh = matPromoConfigSheets_().members;
    const row = matReadObjects_(sh).find(x => String(x.UserID) === userId);
    if (row && target && matPromoIsAdmin_(target)) {
      matUpdateObjectRow_(sh,row._rowNumber,{AdminCode:'',AdminRewardPB:'',AdminLimitCount:'',AdminLimitPeriod:'',AdminEnabled:'',UpdatedAt:matNowIso_(),UpdatedBy:matPromoEmail_(actor)});
    } else if (row) {
      sh.deleteRow(row._rowNumber);
    }
    SpreadsheetApp.flush();
    const remaining = matReadObjects_(sh).find(x => String(x.UserID) === userId);
    if (remaining && target && matPromoIsAdmin_(target)) {
      const cleared = ['AdminCode','AdminRewardPB','AdminLimitCount','AdminLimitPeriod','AdminEnabled'].every(key => remaining[key] === '' || remaining[key] == null);
      if (!cleared) throw new Error('Admin Promo Override removal could not be verified in Google Sheets.');
    } else if (remaining) {
      throw new Error('Member Promo Override deletion could not be verified in Google Sheets.');
    }
    return {success:true,verified:true,userId:userId};
  } finally {
    lock.releaseLock();
  }
}
// Override the legacy endpoint so Admin-only code details are returned only to a verified Admin.
function matGetPromoInfo_(p) {
  const u = matAuthenticate_(p), c = matPromoPublic_();
  let admin = false, fixedCode = '', adminCodeEnabled = false, adminRewardPB = 100000;
  const token = String(p && (p.idToken || p.firebaseIdToken) || '').trim();
  if (token) {
    const identity = matVerifyFirebaseIdToken_(token);
    if (identity.emailVerified === true) {
      u.Email = String(identity.email || '').trim().toLowerCase();
      admin = String(u.AccountType || '').toUpperCase() === 'REGISTERED' && matPromoIsAdmin_(u);
      if (admin) {
        const own = matPromoReadConfig_().members.find(x => String(x.UserID) === String(u.UserID)) || {};
        const ownAdmin = matPromoAdminMemberConfig_(own, own.AdminCode || matPromoFixedCode_());
        fixedCode = ownAdmin.code;
        adminCodeEnabled = ownAdmin.enabled && (String(own.AdminCode || '').trim() ? true : matScriptProperty_('MAT_PROMO_FIXED_ENABLED') !== 'FALSE');
        adminRewardPB = ownAdmin.rewardPB;
      }
    }
  }
  const effective = matPromoEffectiveConfig_(u, c.type, c.code);
  return {success:true,publicCode:c.code,publicType:c.type,rewardPB:effective.rewardPB == null ? c.reward : effective.rewardPB,
    promoPB:Math.max(0,matFiniteNumber_(u.PromoPB,0)),isAdmin:admin,
    adminCode:admin && adminCodeEnabled ? fixedCode : '',
    adminCodeEnabled:admin && adminCodeEnabled,adminCodeRewardPB:adminRewardPB};
}
// Override redemption to enforce verified Admin eligibility and server-side per-code limits.
function matRedeemPromoCode_(p) {
  const input = String(p && p.code || '').trim().toUpperCase();
  if (!input) throw new Error('Promo Code লিখুন।');
  const lock = LockService.getScriptLock(); lock.waitLock(MAT_LOCK_WAIT_MS);
  try {
    let u = matAuthenticate_(p), c = matPromoPublic_(), type = '', periodKey = '', cfg = null, code = '';
    const fixed = matPromoFixedCode_();
    const token = String(p && (p.idToken || p.firebaseIdToken) || '').trim();
    let verifiedAdmin = false;
    if (token) {
      const identity = matVerifyFirebaseIdToken_(token);
      if (identity.emailVerified === true) {
        u.Email = String(identity.email || '').trim().toLowerCase();
        verifiedAdmin = String(u.AccountType || '').toUpperCase() === 'REGISTERED' && matPromoIsAdmin_(u);
      }
    }
    const promoConfig = matPromoReadConfig_();
    const memberCfg = promoConfig.members.find(x => String(x.UserID) === String(u.UserID)) || {};
    const memberCode = String(memberCfg.Code || '').trim().toUpperCase();
    const adminCfg = verifiedAdmin ? matPromoAdminMemberConfig_(memberCfg, memberCfg.AdminCode || fixed) : null;
    if (verifiedAdmin && String(memberCfg.AdminCode || '').trim() && input === String(memberCfg.AdminCode).trim().toUpperCase()) {
      if (!adminCfg.enabled) throw new Error('আপনার individual Admin-only Promo Code access বন্ধ করা হয়েছে।');
      type = 'admin-member-custom'; code = adminCfg.code; cfg = adminCfg;
    } else if (verifiedAdmin && input === String(fixed || '').toUpperCase() && fixed && matScriptProperty_('MAT_PROMO_FIXED_ENABLED') !== 'FALSE') {
      if (!adminCfg.enabled) throw new Error('আপনার Admin-only Promo Code access বন্ধ করা হয়েছে।');
      type = 'unlimited'; code = fixed; cfg = adminCfg;
    } else {
      const globalCfg = promoConfig.global || {};
      const globalCode = String(globalCfg.Code || '').trim().toUpperCase();
      if (memberCode && input === memberCode && !verifiedAdmin && String(memberCfg.Enabled || 'TRUE') !== 'FALSE') {
        type = 'member-custom'; code = memberCode; cfg = matPromoEffectiveConfig_(u,type,memberCode);
      } else if (globalCode && input === globalCode && String(globalCfg.Enabled || 'TRUE') !== 'FALSE') {
        type = 'global-custom'; code = globalCode; cfg = matPromoEffectiveConfig_(u,type,globalCode);
      } else if (input === String(c.code).toUpperCase()) {
        type = c.type; code = c.code; cfg = matPromoEffectiveConfig_(u,type,c.code);
      } else throw new Error('এই Promo Code এখন valid নয়।');
      if (!cfg.enabled) throw new Error('এই Promo Code বর্তমানে বন্ধ আছে।');
      periodKey = c.period || matPromoWindowKey_(cfg.limitPeriod,new Date());
    }
    if (cfg.rewardPB == null) cfg.rewardPB = type === 'weekly' ? c.reward : type === 'daily' ? c.reward : 100000;
    const windowKey = matPromoWindowKey_(cfg.limitPeriod,new Date());
    const rows = matReadObjects_(matPromoSheets_().redemptions);
    // Hard one-per-Bangladesh-day guard for public Daily codes.
    // Match both the ledger period key and the actual redemption timestamp so
    // older rows with missing/mismatched PeriodKey cannot bypass the check.
    const dhakaToday = Utilities.formatDate(new Date(), MAT_CONFIG.TIME_ZONE, 'yyyy-MM-dd');
    if (type === 'daily' && rows.some(r => {
      if (String(r.UserID).trim() !== String(u.UserID).trim()) return false;
      const redeemed = r.RedeemedAt ? new Date(r.RedeemedAt) : null;
      const redeemedDay = redeemed && !isNaN(redeemed.getTime())
        ? Utilities.formatDate(redeemed, MAT_CONFIG.TIME_ZONE, 'yyyy-MM-dd') : '';
      return String(r.Type || '').trim().toLowerCase() === 'daily' &&
        (String(r.PeriodKey || '').trim() === String(c.period || periodKey) ||
         redeemedDay === dhakaToday);
    })) {
      throw new Error('আজকের Daily Promo Code আপনি ইতিমধ্যে redeem করেছেন।');
    }
    // Weekly public codes remain one redemption per Bangladesh week.
    if (type === 'weekly' && rows.some(r =>
      String(r.UserID).trim() === String(u.UserID).trim() &&
      String(r.Type || '').trim().toLowerCase() === 'weekly' &&
      String(r.PeriodKey || '').trim() === String(c.period || periodKey))) {
      throw new Error('এই Weekly Promo Code আপনি ইতিমধ্যে redeem করেছেন।');
    }
    const limit = Math.max(0,Number(cfg.limitCount || 0));
    if (limit > 0 && matPromoCountForLimit_(rows,u.UserID,code,cfg.limitPeriod,windowKey) >= limit)
      throw new Error('আপনার এই Promo Code-এর নির্ধারিত redemption limit শেষ হয়েছে।');
    const ss = matGetStudentsSheet_(), current = matFindStudentById_(u.UserID);
    if (!current) throw new Error('Student profile not found.');
    const reward = Math.max(0,matSafeNonNegativeInt_(cfg.rewardPB,'Reward PB'));
    const balance = Math.max(0,matFiniteNumber_(current.PromoPB,0)) + reward;
    matUpdateObjectRow_(ss,current._rowNumber,{PromoPB:balance,UpdatedAt:matNowIso_()});
    matAppendObject_(matPromoSheets_().redemptions,{RedemptionID:Utilities.getUuid(),UserID:u.UserID,Code:code,Type:type,PeriodKey:periodKey,RewardPB:reward,RedeemedAt:matNowIso_(),LimitPeriod:cfg.limitPeriod,LimitWindow:windowKey});
    return {success:true,rewardPB:reward,promoPB:balance,user:matApiUser_(matFindStudentById_(u.UserID))};
  } finally { lock.releaseLock(); }
}


/* Extend the redemption ledger with explicit limit-window fields without clearing existing rows. */
function matPromoSheets_(){
 const ss=SpreadsheetApp.openById(MAT_CONFIG.PROFILE_SPREADSHEET_ID);
 function get(n,h){let sh=ss.getSheetByName(n);if(!sh)sh=ss.insertSheet(n);if(!sh.getLastRow()){sh.getRange(1,1,1,h.length).setValues([h]);sh.setFrozenRows(1);}else{const old=matHeaders_(sh),miss=h.filter(x=>!old.includes(x));if(miss.length)sh.getRange(1,old.length+1,1,miss.length).setValues([miss]);}return sh;}
 return {
  admins:get('PromoAdmins',['Email','Role','Status','AddedAt','AddedBy','SuspendedUntil','UpdatedAt','UpdatedBy']),
  redemptions:get('PromoRedemptions',['RedemptionID','UserID','Code','Type','PeriodKey','RewardPB','RedeemedAt','LimitPeriod','LimitWindow']),
  guestDeletionRequests:get('AdminGuestDeletionRequests',['RequestID','TargetUserID','Status','RequestedBy','RequestedAt','Reason','ReviewedBy','ReviewedAt','Decision']),
  guestDeletionAudit:get('GuestDeletionAudit',['EventID','TargetUserID','Event','ActorEmail','ActorRole','EventAt','PreviousDeadline','NewDeadline','Notes'])
 };
}
function matGetPromoInfo_(p) {
  const u = matAuthenticate_(p);
  const c = matPromoPublic_();
  const all = matPromoReadConfig_();
  const member = all.members.find(function (row) {
    return String(row.UserID) === String(u.UserID);
  }) || {};
  const global = all.global || {};
  const assigned = String(member.Code || '').trim() || String(global.Code || '').trim();
  const effective = matPromoEffectiveConfig_(u, c.type, c.code);

  let admin = false;
  let adminCode = '';
  let adminCodeEnabled = false;
  let adminCodeRewardPB = 100000;

  // Admin-only details require a valid Firebase ID token and a registered
  // account that is present in the backend Admin allow-list.
  const token = String(p && (p.idToken || p.firebaseIdToken) || '').trim();
  if (token) {
    const identity = matVerifyFirebaseIdToken_(token);
    if (identity.emailVerified === true) {
      u.Email = String(identity.email || '').trim().toLowerCase();
      admin = String(u.AccountType || '').toUpperCase() === 'REGISTERED' && matPromoIsAdmin_(u);
    }
  }

  if (admin) {
    const hasIndividualAdminCode = String(member.AdminCode || '').trim() !== '';
    const configuredCode = hasIndividualAdminCode ? member.AdminCode : matPromoFixedCode_();
    const adminConfig = matPromoAdminMemberConfig_(member, configuredCode);
    const masterCodeEnabled = hasIndividualAdminCode ||
      matScriptProperty_('MAT_PROMO_FIXED_ENABLED') !== 'FALSE';

    adminCode = adminConfig.code;
    adminCodeEnabled = !!adminCode && adminConfig.enabled && masterCodeEnabled;
    adminCodeRewardPB = adminConfig.rewardPB;
  }

  return {
    success: true,
    publicCode: c.code,
    publicType: c.type,
    rewardPB: effective.rewardPB == null ? c.reward : effective.rewardPB,
    assignedCode: assigned,
    assignedRewardPB: effective.rewardPB,
    promoPB: Math.max(0, matFiniteNumber_(u.PromoPB, 0)),
    isAdmin: admin,
    adminCode: admin && adminCodeEnabled ? adminCode : '',
    adminCodeEnabled: admin && adminCodeEnabled,
    adminCodeRewardPB: admin && adminCodeEnabled ? adminCodeRewardPB : null
  };
}

function matPromoValidateCustomCode_(code) {
  if (!code) return;
  if (code.length < 3 || code.length > 80) throw new Error('Promo Code must be 3–80 characters.');
  if (code === String(matPromoFixedCode_() || '').trim().toUpperCase() ||
      /^DAILY \d{2}-\d{2}-\d{4}$/.test(code) ||
      /^WEEK \d{2} [A-Z]{3} - \d{2} [A-Z]{3}$/.test(code)) {
    throw new Error('এই code-টি reserved. অন্য Promo Code ব্যবহার করুন।');
  }
}


/* ---------------- Drive -> Supabase identity/access bridge ---------------- */

/**
 * Medical Admission Tracker — safe, one-way Drive -> Supabase bridge.
 *
 * Drive is authoritative for Students, PromoAdmins and PremiumNameAccess.
 * This script mirrors those three sources to protected Supabase tables only.
 * It never deletes Drive rows, never writes to ExamAttempts/PromoRedemptions,
 * and never modifies XP/RP/PB balances or operational ledgers.
 *
 * Required Script Properties:
 *   MAT_DRIVE_SUPABASE_URL = https://fdxyuutghjhnwoyntbmi.supabase.co
 *   MAT_DRIVE_SUPABASE_SERVICE_ROLE_KEY = Supabase service-role key (secret)
 *   MAT_SUPER_ADMIN_EMAIL = existing root-admin email property
 *
 * Optional:
 *   MAT_DRIVE_PROFILE_SPREADSHEET_ID = canonical Students workbook ID
 *
 * Run MAT_driveSyncPreview() first, then MAT_driveSyncNow().
 */
const MAT_DRIVE_SYNC_CONFIG = Object.freeze({
  DEFAULT_SPREADSHEET_ID: '19tbpEbzHO-iO8cmG-Ad_tcPvx3c0W3Mw_3UjyyLc3GE',
  STUDENTS_SHEET: 'Sheet1', // Canonical profile tab in the configured workbook
  ADMINS_SHEET: 'PromoAdmins',
  PREMIUM_SHEET: 'PremiumNameAccess',
  PROFILE_BATCH_SIZE: 100
});

function MAT_driveSyncPreview() {
  const startedAt = new Date();
  const stages = [];
  try {
    stages.push({ step: 'OPEN_SPREADSHEET', status: 'RUNNING' });
    const ss = MAT_driveSyncOpenSpreadsheet_();
    stages[stages.length - 1].status = 'OK';
    stages[stages.length - 1].spreadsheetName = ss.getName();
    stages[stages.length - 1].spreadsheetId = ss.getId();

    stages.push({ step: 'READ_STUDENTS', status: 'RUNNING' });
    const students = MAT_driveSyncReadSheet_(ss, MAT_DRIVE_SYNC_CONFIG.STUDENTS_SHEET, [
      'UserID','Name','AccountType','Email','College','Batch','Avatar',
      'Bio','Address','ShowBio','ShowAddress','ProfileNote','ProfileNoteExpiresAt',
      'Interests','ProfileStatus','ProfileStatusExpiresAt','ShowStudySummary','ShowGoldName'
    ]);
    stages[stages.length - 1].status = 'OK';
    stages[stages.length - 1].rows = students.rows.length;

    stages.push({ step: 'READ_PROMO_ADMINS', status: 'RUNNING' });
    const admins = MAT_driveSyncReadSheet_(ss, MAT_DRIVE_SYNC_CONFIG.ADMINS_SHEET,
      ['Email','Role','Status','AddedAt','AddedBy','SuspendedUntil','UpdatedAt','UpdatedBy']);
    stages[stages.length - 1].status = 'OK';
    stages[stages.length - 1].rows = admins.rows.length;

    stages.push({ step: 'READ_PREMIUM_NAME_ACCESS', status: 'RUNNING' });
    const premium = MAT_driveSyncReadSheet_(ss, MAT_DRIVE_SYNC_CONFIG.PREMIUM_SHEET,
      ['UserID','Email','Name','Status','GrantedAt','GrantedBy','UpdatedAt','UpdatedBy']);
    stages[stages.length - 1].status = 'OK';
    stages[stages.length - 1].rows = premium.rows.length;

    const invalidStudents = students.rows.filter(function(r) {
      return !String(r.UserID || '').trim() ||
        !['REGISTERED','GUEST'].includes(String(r.AccountType || '').trim().toUpperCase());
    }).length;
    const invalidAdmins = admins.rows.filter(function(r) { return !String(r.Email || '').trim(); }).length;
    const invalidPremium = premium.rows.filter(function(r) { return !String(r.UserID || '').trim(); }).length;
    const warnings = [];
    if (!students.rows.length) warnings.push('Students sheet is empty; sync is blocked.');
    if (!premium.rows.length) warnings.push('PremiumNameAccess is empty; set MAT_DRIVE_CONFIRM_EMPTY_PREMIUM_SYNC=YES only if revoking all Premium Name access is intentional.');
    const report = {
      success: !invalidStudents && !invalidAdmins && !invalidPremium && students.rows.length > 0,
      readOnly: true, spreadsheetName: ss.getName(), spreadsheetId: ss.getId(),
      availableSheets: ss.getSheets().map(function(sheet) { return sheet.getName(); }),
      counts: { students: students.rows.length, promoAdmins: admins.rows.length, premiumNameAccess: premium.rows.length },
      invalidRows: { students: invalidStudents, promoAdmins: invalidAdmins, premiumNameAccess: invalidPremium },
      warnings: warnings, stages: stages, writesPerformed: 0,
      durationMs: new Date().getTime() - startedAt.getTime(),
      nextStep: invalidStudents || invalidAdmins || invalidPremium || !students.rows.length
        ? 'Resolve the reported issue before running MAT_driveSyncNow().'
        : 'Preview passed. Review the report, then run MAT_driveSyncNow().'
    };
    Logger.log('MAT DRIVE SYNC PREVIEW: ' + JSON.stringify(report, null, 2));
    return report;
  } catch (err) {
    const message = MAT_driveSyncErrorDetails_(err);
    const report = {
      success: false, readOnly: true, writesPerformed: 0,
      failedAt: stages.length ? stages[stages.length - 1].step : 'INITIALIZATION',
      error: message, stages: stages,
      diagnosis: MAT_driveSyncDiagnoseError_(err),
      durationMs: new Date().getTime() - startedAt.getTime(),
      nextStep: 'Do not run MAT_driveSyncNow() until this error is resolved.'
    };
    Logger.log('MAT DRIVE SYNC PREVIEW FAILED: ' + JSON.stringify(report, null, 2));
    return report;
  }
}

/**
 * Read-only diagnostic. Reports spreadsheet identity, visible tab names,
 * required headers, and configuration presence without exposing secret values.
 * Run this when any Drive sync step fails.
 */
function MAT_driveSyncDiagnostics() {
  const startedAt = new Date();
  const report = {
    success: false, readOnly: true, writesPerformed: 0,
    checkedAt: new Date().toISOString(), stages: [], scriptProperties: {},
    spreadsheet: {}, requiredSheets: {}
  };
  try {
    const props = PropertiesService.getScriptProperties();
    ['MAT_DRIVE_SUPABASE_URL','MAT_DRIVE_SUPABASE_SERVICE_ROLE_KEY',
      'MAT_SUPER_ADMIN_EMAIL','MAT_DRIVE_PROFILE_SPREADSHEET_ID'].forEach(function(key) {
      const value = String(props.getProperty(key) || '').trim();
      report.scriptProperties[key] = key === 'MAT_DRIVE_SUPABASE_SERVICE_ROLE_KEY'
        ? (value ? 'SET (value hidden)' : 'MISSING')
        : (value || 'MISSING');
    });
    report.scriptProperties.MAT_DRIVE_SUPABASE_URL_VALID =
      /^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(String(props.getProperty('MAT_DRIVE_SUPABASE_URL') || '').trim());
    report.scriptProperties.MAT_DRIVE_SUPER_ADMIN_EMAIL_VALID =
      String(props.getProperty('MAT_SUPER_ADMIN_EMAIL') || '').trim().indexOf('@') > 0;

    report.stages.push({ step: 'OPEN_CONFIGURED_SPREADSHEET', status: 'RUNNING' });
    const ss = MAT_driveSyncOpenSpreadsheet_();
    report.stages[0].status = 'OK';
    report.spreadsheet = {
      name: ss.getName(), id: ss.getId(),
      url: ss.getUrl(),
      availableSheets: ss.getSheets().map(function(sheet) {
        return { name: sheet.getName(), lastRow: sheet.getLastRow(), lastColumn: sheet.getLastColumn() };
      })
    };

    const specs = {};
    specs[MAT_DRIVE_SYNC_CONFIG.STUDENTS_SHEET] = [
      'UserID','Name','AccountType','Email','College','Batch','Avatar',
      'Bio','Address','ShowBio','ShowAddress','ProfileNote','ProfileNoteExpiresAt',
      'Interests','ProfileStatus','ProfileStatusExpiresAt','ShowStudySummary','ShowGoldName'
    ];
    specs[MAT_DRIVE_SYNC_CONFIG.ADMINS_SHEET] =
      ['Email','Role','Status','AddedAt','AddedBy','SuspendedUntil','UpdatedAt','UpdatedBy'];
    specs[MAT_DRIVE_SYNC_CONFIG.PREMIUM_SHEET] =
      ['UserID','Email','Name','Status','GrantedAt','GrantedBy','UpdatedAt','UpdatedBy'];
    Object.keys(specs).forEach(function(name) {
      const sheet = ss.getSheetByName(name);
      if (!sheet) {
        report.requiredSheets[name] = { status: 'MISSING', requiredHeaders: specs[name] };
        return;
      }
      const values = sheet.getLastColumn() ? sheet.getRange(1,1,1,sheet.getLastColumn()).getValues()[0] : [];
      const headers = values.map(function(v) { return String(v || '').trim(); });
      const missing = specs[name].filter(function(header) { return headers.indexOf(header) < 0; });
      report.requiredSheets[name] = {
        status: missing.length ? 'MISSING_HEADERS' : 'OK',
        lastRow: sheet.getLastRow(), headers: headers, missingHeaders: missing
      };
    });
    const failed = Object.keys(report.requiredSheets).filter(function(name) {
      return report.requiredSheets[name].status !== 'OK';
    });
    report.success = failed.length === 0;
    report.failedChecks = failed;
    report.durationMs = new Date().getTime() - startedAt.getTime();
    report.nextStep = report.success
      ? 'Drive sheets and headers are present. Run MAT_driveSyncPreview() next.'
      : 'Fix only the listed spreadsheet/tab/header issue. Do not create or rename sheets until the canonical workbook is confirmed.';
  } catch (err) {
    report.error = MAT_driveSyncErrorDetails_(err);
    report.diagnosis = MAT_driveSyncDiagnoseError_(err);
    report.durationMs = new Date().getTime() - startedAt.getTime();
  }
  Logger.log('MAT DRIVE SYNC DIAGNOSTICS: ' + JSON.stringify(report, null, 2));
  return report;
}

function MAT_driveSyncErrorDetails_(err) {
  if (!err) return 'Unknown error';
  return String(err.message || err) + (err.stack ? '\nSTACK: ' + String(err.stack).slice(0, 2500) : '');
}

function MAT_driveSyncDiagnoseError_(err) {
  const message = String(err && (err.message || err) || '');
  if (/Required Drive sheet is missing:\s*Students/i.test(message)) {
    return 'The configured spreadsheet opened successfully, but the configured student profile tab was not found. Check MAT_DRIVE_SYNC_CONFIG.STUDENTS_SHEET against the workbook tab names. No tab was created and no data was changed.';
  }
  if (/Service invoked too many times|quota/i.test(message)) {
    return 'Google Apps Script service quota was exceeded. Wait for the quota window to reset, then rerun the read-only diagnostic.';
  }
  if (/permission|access denied|not authorized/i.test(message)) {
    return 'The Apps Script account may not have access to the configured spreadsheet or service. Check account permissions.';
  }
  return 'Check the failed stage and stack trace. This diagnostic did not write or delete data.';
}

function MAT_driveSyncNow() {
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const props = PropertiesService.getScriptProperties();
    const baseUrl = String(props.getProperty('MAT_DRIVE_SUPABASE_URL') || '').trim().replace(/\/$/, '');
    const serviceKey = String(props.getProperty('MAT_DRIVE_SUPABASE_SERVICE_ROLE_KEY') || '').trim();
    if (!/^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(baseUrl)) {
      throw new Error('Set MAT_DRIVE_SUPABASE_URL in Script Properties.');
    }
    if (!serviceKey || serviceKey.length < 40) {
      throw new Error('Set MAT_DRIVE_SUPABASE_SERVICE_ROLE_KEY in Script Properties. Never put the key in source code.');
    }

    const ss = MAT_driveSyncOpenSpreadsheet_();
    const students = MAT_driveSyncReadSheet_(ss, MAT_DRIVE_SYNC_CONFIG.STUDENTS_SHEET, [
      'UserID','Name','AccountType','Email','College','Batch','Avatar',
      'Bio','Address','ShowBio','ShowAddress','ProfileNote','ProfileNoteExpiresAt',
      'Interests','ProfileStatus','ProfileStatusExpiresAt','ShowStudySummary','ShowGoldName'
    ]).rows;
    const admins = MAT_driveSyncReadSheet_(ss, MAT_DRIVE_SYNC_CONFIG.ADMINS_SHEET,
      ['Email','Role','Status','AddedAt','AddedBy','SuspendedUntil','UpdatedAt','UpdatedBy']).rows;
    const premium = MAT_driveSyncReadSheet_(ss, MAT_DRIVE_SYNC_CONFIG.PREMIUM_SHEET,
      ['UserID','Email','Name','Status','GrantedAt','GrantedBy','UpdatedAt','UpdatedBy']).rows;

    const profiles = students.map(MAT_driveSyncProfile_);
    profiles.forEach(function(p) {
      if (!p.user_id) throw new Error('Students contains a row without UserID. No sync was started.');
      if (!['REGISTERED','GUEST'].includes(p.account_type)) {
        throw new Error('Students contains an invalid AccountType for UserID ' + p.user_id + '. No sync was started.');
      }
    });
    const adminSnapshot = MAT_driveSyncLatestBy_(admins, function(r) {
      return String(r.Email || '').trim().toLowerCase();
    }).map(MAT_driveSyncAdmin_);
    const premiumSnapshot = MAT_driveSyncLatestBy_(premium, function(r) {
      return String(r.UserID || '').trim();
    }).map(MAT_driveSyncPremium_);
    const rootEmail = String(props.getProperty('MAT_SUPER_ADMIN_EMAIL') || '').trim().toLowerCase();
    if (!profiles.length) throw new Error('Students sheet is empty. No data was synced.');
    if (!rootEmail || rootEmail.indexOf('@') < 1) throw new Error('MAT_SUPER_ADMIN_EMAIL is required. No data was synced.');
    if (!premiumSnapshot.length && String(props.getProperty('MAT_DRIVE_CONFIRM_EMPTY_PREMIUM_SYNC') || '') !== 'YES') {
      throw new Error('PremiumNameAccess is empty. Set MAT_DRIVE_CONFIRM_EMPTY_PREMIUM_SYNC=YES only if all existing Premium Name access should be revoked. No data was synced.');
    }

    adminSnapshot.forEach(function(r) {
      if (!r.email) throw new Error('PromoAdmins has a row without Email. No access snapshot was sent.');
    });
    premiumSnapshot.forEach(function(r) {
      if (!r.user_id) throw new Error('PremiumNameAccess has a row without UserID. No access snapshot was sent.');
    });

    // Each batch merges only Drive-owned profile fields; unknown JSON keys and
    // every operational balance/ledger column remain untouched.
    let profileBatches = 0;
    for (let i = 0; i < profiles.length; i += MAT_DRIVE_SYNC_CONFIG.PROFILE_BATCH_SIZE) {
      const batch = profiles.slice(i, i + MAT_DRIVE_SYNC_CONFIG.PROFILE_BATCH_SIZE);
      MAT_driveSyncRequest_(baseUrl, serviceKey, '/rest/v1/rpc/mat_sync_drive_profiles',
        'post', { p_profiles: batch });
      profileBatches += 1;
    }

    // One transaction reconciles both access mirrors. Missing Drive rows become
    // REMOVED/REVOKED; database rows are never physically deleted.
    const accessResult = MAT_driveSyncRequest_(baseUrl, serviceKey,
      '/rest/v1/rpc/mat_sync_drive_access_snapshot', 'post', {
        p_admins: adminSnapshot,
        p_premium: premiumSnapshot,
        p_super_admin_email: rootEmail || null,
        p_source_updated_at: new Date().toISOString()
      });

    return {
      success: true, source: 'Google Drive',
      studentsUpserted: profiles.length, profileBatches: profileBatches,
      promoAdminsMirrored: adminSnapshot.length,
      premiumNameAccessMirrored: premiumSnapshot.length,
      accessSnapshot: accessResult,
      driveRowsDeleted: 0, supabaseRowsPhysicallyDeleted: 0,
      operationalBalancesModified: 0
    };
  } finally {
    lock.releaseLock();
  }
}

function MAT_driveSyncOpenSpreadsheet_() {
  const id = String(PropertiesService.getScriptProperties()
    .getProperty('MAT_DRIVE_PROFILE_SPREADSHEET_ID') ||
    MAT_DRIVE_SYNC_CONFIG.DEFAULT_SPREADSHEET_ID).trim();
  if (!id) throw new Error('Canonical Students spreadsheet ID is not configured.');
  return SpreadsheetApp.openById(id);
}

function MAT_driveSyncReadSheet_(ss, name, requiredHeaders) {
  const sheet = ss.getSheetByName(name);
  if (!sheet) throw new Error('Required Drive sheet is missing: ' + name + '. No sheet will be created automatically.');
  const values = sheet.getDataRange().getValues();
  if (!values.length) throw new Error('Required Drive sheet has no header: ' + name);
  const headers = values[0].map(function(v) { return String(v || '').trim(); });
  const missing = requiredHeaders.filter(function(h) { return headers.indexOf(h) < 0; });
  if (missing.length) throw new Error(name + ' is missing columns: ' + missing.join(', '));
  const rows = [];
  for (let i = 1; i < values.length; i += 1) {
    const raw = values[i];
    if (raw.every(function(v) { return v === '' || v === null; })) continue;
    const row = { _rowNumber: i + 1 };
    headers.forEach(function(h, j) { if (h) row[h] = raw[j]; });
    rows.push(row);
  }
  return { rows: rows, headers: headers };
}

function MAT_driveSyncLatestBy_(rows, keyFn) {
  const latest = Object.create(null);
  rows.forEach(function(row) {
    const key = String(keyFn(row) || '').trim();
    if (!key) return;
    if (!latest[key] || Number(row._rowNumber || 0) > Number(latest[key]._rowNumber || 0)) latest[key] = row;
  });
  return Object.keys(latest).map(function(key) { return latest[key]; });
}

function MAT_driveSyncProfile_(r) {
  const rawInterests = String(r.Interests || '').trim();
  let interests = [];
  if (rawInterests) {
    try {
      const parsed = JSON.parse(rawInterests);
      interests = Array.isArray(parsed) ? parsed : [rawInterests];
    } catch (e) {
      interests = rawInterests.split(',').map(function(x) { return x.trim(); }).filter(Boolean);
    }
  }
  return {
    user_id: String(r.UserID || '').trim(),
    account_type: String(r.AccountType || '').trim().toUpperCase(),
    email: String(r.Email || '').trim().toLowerCase() || null,
    name: String(r.Name || '').trim(),
    college: String(r.College || '').trim(),
    batch: String(r.Batch || '').trim(),
    avatar: String(r.Avatar || '').trim(),
    public_profile: {
      bio: String(r.Bio || ''), address: String(r.Address || ''),
      showBio: MAT_driveSyncBool_(r.ShowBio), showAddress: MAT_driveSyncBool_(r.ShowAddress),
      note: String(r.ProfileNote || ''), noteExpiresAt: MAT_driveSyncIso_(r.ProfileNoteExpiresAt),
      interests: interests, status: String(r.ProfileStatus || ''),
      statusExpiresAt: MAT_driveSyncIso_(r.ProfileStatusExpiresAt),
      showStudySummary: MAT_driveSyncBool_(r.ShowStudySummary),
      showGoldName: MAT_driveSyncBool_(r.ShowGoldName)
    }
  };
}

function MAT_driveSyncAdmin_(r) {
  const status = String(r.Status || 'ACTIVE').trim().toUpperCase();
  const role = String(r.Role || 'ADMIN').trim().toUpperCase();
  if (!['ACTIVE','SUSPENDED','REMOVED'].includes(status)) throw new Error('Invalid PromoAdmins Status.');
  if (!['ADMIN','SUPER_ADMIN'].includes(role)) throw new Error('Invalid PromoAdmins Role.');
  return {
    email: String(r.Email || '').trim().toLowerCase(), role: role, status: status,
    added_at: MAT_driveSyncIso_(r.AddedAt), added_by: String(r.AddedBy || '').trim() || null,
    suspended_until: MAT_driveSyncIso_(r.SuspendedUntil)
  };
}

function MAT_driveSyncPremium_(r) {
  const status = String(r.Status || 'ACTIVE').trim().toUpperCase();
  if (!['ACTIVE','REVOKED'].includes(status)) throw new Error('Invalid PremiumNameAccess Status.');
  return {
    user_id: String(r.UserID || '').trim(),
    email: String(r.Email || '').trim().toLowerCase() || null,
    name: String(r.Name || '').trim(), status: status,
    granted_at: MAT_driveSyncIso_(r.GrantedAt),
    granted_by: String(r.GrantedBy || '').trim() || null
  };
}

function MAT_driveSyncBool_(value) {
  return value === true || String(value || '').trim().toLowerCase() === 'true';
}

function MAT_driveSyncIso_(value) {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  if (isNaN(date.getTime())) throw new Error('A Drive date field could not be parsed. Correct it before syncing.');
  return date.toISOString();
}

function MAT_driveSyncRequest_(baseUrl, serviceKey, path, method, body) {
  const response = UrlFetchApp.fetch(baseUrl + path, {
    method: method, contentType: 'application/json',
    headers: {
      apikey: serviceKey, Authorization: 'Bearer ' + serviceKey,
      'Content-Type': 'application/json', Accept: 'application/json'
    },
    payload: JSON.stringify(body), muteHttpExceptions: true
  });
  const code = response.getResponseCode();
  const text = response.getContentText();
  if (code < 200 || code >= 300) {
    throw new Error('Supabase sync failed (' + code + '): ' + text.slice(0, 900));
  }
  if (!text) return { success: true };
  try { return JSON.parse(text); } catch (e) { return { success: true, response: text.slice(0, 300) }; }
}



/* =============================================================================
 * SUPABASE OPERATIONAL STORAGE — 2026.12.19.3
 *
 * Google Drive: canonical Students identity/profile fields only.
 * Supabase: operational account state, exam attempts, RP/reward events,
 * friends, likes, promo configuration/redemptions, activity and audit queues.
 *
 * Legacy operational Sheets are read-only compatibility sources until the
 * copy-only migration has verified every source key. They are never cleared
 * by migration. Admin member and Premium Name access lists may remain in Drive.
 * ============================================================================= */

var MAT_SUPABASE_CACHE_ = Object.create(null);
var MAT_SUPABASE_PROFILE_FIELDS_ = Object.freeze([
  'UserID','Name','AccountType','Email','College','Batch','Avatar',
  'Bio','Address','ShowBio','ShowAddress','ProfileNote','ProfileNoteExpiresAt',
  'Interests','ProfileStatus','ProfileStatusExpiresAt','ShowStudySummary',
  'ShowGoldName','CreatedAt'
]);
var MAT_SUPABASE_STATE_FIELDS_ = Object.freeze({
  XP:'xp',RP:'rp',TotalRP:'total_rp',PB:'pb',PromoPB:'promo_pb',
  RankProgressVersion:'rank_progress_version',Level:'level',Rank:'rank',
  HighestWeeklyRP:'highest_weekly_rp',HighestMonthlyRP:'highest_monthly_rp',
  Streak:'streak',HighestStreak:'highest_streak',
  LastStreakActivityDate:'last_streak_activity_date',
  StreakActivityDates:'streak_activity_dates',
  GuestTokenHash:'guest_token_hash',GuestZeroRPAt:'guest_zero_rp_at',
  GuestDeletionRequestedAt:'guest_deletion_requested_at',
  GuestDeletionScheduledAt:'guest_deletion_scheduled_at',
  GuestDeletionReason:'guest_deletion_reason',
  LastRewardAttemptID:'last_reward_attempt_id',
  LastWeeklyDemotionWeek:'last_weekly_demotion_week',
  LastMonthlyRankReviewMonth:'last_monthly_rank_review_month',
  LastWeeklyPromotionReviewDate:'last_weekly_promotion_review_date',
  LastWeeklyRankResetWeek:'last_weekly_rank_reset_week',
  LastSeenAt:'last_seen_at',LastError:'last_error',
  FriendsIncludePending:'friends_include_pending'
});
var MAT_SUPABASE_STATE_EXTRA_FIELDS_ = Object.freeze([
  'WeeklyRank','WeeklyRankRP','WeeklyRankPeriodStart',
  'MonthlyRank','MonthlyRankRP','MonthlyRankPeriodStart',
  'LastMonthlyRankResetMonth','LastMonthlyRankReviewWeek'
]);

function matSupabaseConfig_() {
  var props=PropertiesService.getScriptProperties();
  var url=String(props.getProperty('MAT_DRIVE_SUPABASE_URL')||
    props.getProperty('MAT_SUPABASE_URL')||
    'https://fdxyuutghjhnwoyntbmi.supabase.co').trim().replace(/\/+$/,'');
  var key=String(props.getProperty('MAT_DRIVE_SUPABASE_SERVICE_ROLE_KEY')||
    props.getProperty('MAT_SUPABASE_SERVICE_ROLE_KEY')||'').trim();
  if(!/^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(url))
    throw new Error('Supabase URL is invalid. Check MAT_DRIVE_SUPABASE_URL in Script Properties.');
  if(!key||key.length<40)
    throw new Error('Supabase service-role key is missing. Set MAT_DRIVE_SUPABASE_SERVICE_ROLE_KEY in Script Properties.');
  return {url:url,key:key};
}

function matSupabaseRequest_(method,resource,query,payload,prefer) {
  var cfg=matSupabaseConfig_(),url=cfg.url+'/rest/v1/'+resource+(query?'?'+query:'');
  var headers={apikey:cfg.key,Authorization:'Bearer '+cfg.key,Accept:'application/json'};
  if(payload!==undefined&&payload!==null)headers['Content-Type']='application/json';
  if(prefer)headers.Prefer=prefer;
  var options={method:String(method||'get').toLowerCase(),headers:headers,muteHttpExceptions:true};
  if(payload!==undefined&&payload!==null)options.payload=JSON.stringify(payload);
  var response=UrlFetchApp.fetch(url,options),code=response.getResponseCode(),body=response.getContentText()||'';
  if(code<200||code>=300)throw new Error('Supabase '+method+' '+resource+' failed ('+code+'): '+body.slice(0,1200));
  if(!body)return null;
  try{return JSON.parse(body);}catch(_){return {response:body.slice(0,500)};}
}

var MAT_SUPABASE_SHARED_CACHE_PREFIX_ = 'MAT_SB_READ_V2_';
var MAT_SUPABASE_SHARED_CACHE_TTL_SECONDS_ = 5;
var MAT_SUPABASE_SHARED_CACHE_MAX_CHARS_ = 30000;

function matSupabaseSharedCache_() {
  try { return CacheService.getScriptCache(); } catch (_) { return null; }
}

function matSupabaseInvalidateCache_(table) {
  delete MAT_SUPABASE_CACHE_[table];
  try {
    var cache = matSupabaseSharedCache_();
    if (cache) cache.remove(MAT_SUPABASE_SHARED_CACHE_PREFIX_ + table);
  } catch (_) {}
}

function matSupabaseSelectAll_(table) {
  if(Object.prototype.hasOwnProperty.call(MAT_SUPABASE_CACHE_,table))return MAT_SUPABASE_CACHE_[table].slice();

  // Apps Script executions do not share global variables. A short script-wide
  // cache prevents every visitor request from re-fetching the same operational
  // tables from Supabase, while writes below explicitly invalidate the snapshot.
  var sharedCache = matSupabaseSharedCache_();
  var cacheKey = MAT_SUPABASE_SHARED_CACHE_PREFIX_ + table;
  if (sharedCache) {
    try {
      var cachedText = sharedCache.get(cacheKey);
      if (cachedText) {
        var cachedRows = JSON.parse(cachedText);
        if (Array.isArray(cachedRows)) {
          MAT_SUPABASE_CACHE_[table] = cachedRows;
          return cachedRows.slice();
        }
      }
    } catch (_) {
      try { sharedCache.remove(cacheKey); } catch (ignored) {}
    }
  }

  var rows=[],offset=0,page;
  do{
    page=matSupabaseRequest_('get',table,'select=*&limit=1000&offset='+offset,null,null)||[];
    if(!Array.isArray(page))throw new Error('Supabase returned an invalid row set for '+table+'.');
    rows=rows.concat(page);offset+=page.length;
    if(page.length<1000)break;
    if(offset>=100000)throw new Error('Supabase read safety limit reached for '+table+'.');
  }while(true);
  MAT_SUPABASE_CACHE_[table]=rows;
  if (sharedCache) {
    try {
      var serialized = JSON.stringify(rows);
      // CacheService values are limited to 100 KB. Leave headroom for UTF-8
      // multi-byte text; large tables safely bypass shared caching.
      if (serialized.length <= MAT_SUPABASE_SHARED_CACHE_MAX_CHARS_) {
        sharedCache.put(cacheKey, serialized, MAT_SUPABASE_SHARED_CACHE_TTL_SECONDS_);
      }
    } catch (_) {}
  }
  return rows.slice();
}
function matSupabaseFindOne_(table,column,value) {
  var wanted=String(value==null?'':value);
  return matSupabaseSelectAll_(table).find(function(row){return String(row[column]==null?'':row[column])===wanted;})||null;
}
function matSupabaseUpsertBatch_(table,rows,conflictColumn,ignoreDuplicates) {
  rows=Array.isArray(rows)?rows.filter(Boolean):[];
  if(!rows.length)return [];
  var query=conflictColumn?'on_conflict='+encodeURIComponent(conflictColumn):'';
  var resolution=ignoreDuplicates?'resolution=ignore-duplicates':'resolution=merge-duplicates';
  var result=matSupabaseRequest_('post',table,query,rows,resolution+',return=representation');
  matSupabaseInvalidateCache_(table);
  return Array.isArray(result)?result:(result?[result]:[]);
}
function matSupabaseUpsert_(table,row,conflictColumn,ignoreDuplicates) {
  return matSupabaseUpsertBatch_(table,[row],conflictColumn,ignoreDuplicates)[0]||null;
}
function matSupabasePatch_(table,column,value,patch) {
  var query=encodeURIComponent(column)+'=eq.'+encodeURIComponent(String(value));
  var result=matSupabaseRequest_('patch',table,query,patch,'return=representation');
  matSupabaseInvalidateCache_(table);
  return Array.isArray(result)?result[0]||null:result;
}
function matSupabaseDelete_(table,column,value) {
  var query=encodeURIComponent(column)+'=eq.'+encodeURIComponent(String(value));
  matSupabaseRequest_('delete',table,query,null,'return=minimal');
  matSupabaseInvalidateCache_(table);
}
function matSupabaseParseJson_(value,fallback) {
  if(value&&typeof value==='object')return value;
  try{return JSON.parse(String(value||''));}catch(_){return fallback;}
}
function matSupabaseIso_(value) {
  if(!value)return null;
  var date=value instanceof Date?value:new Date(value);
  return isNaN(date.getTime())?null:date.toISOString();
}
function matSupabaseDate_(value) {
  if(!value)return null;
  if(value instanceof Date)return Utilities.formatDate(value,MAT_CONFIG.TIME_ZONE,'yyyy-MM-dd');
  var text=String(value).trim();
  if(/^\d{4}-\d{2}-\d{2}$/.test(text))return text;
  var date=new Date(text);
  return isNaN(date.getTime())?null:Utilities.formatDate(date,MAT_CONFIG.TIME_ZONE,'yyyy-MM-dd');
}
function matSupabaseNumber_(value,fallback) {
  var number=Number(value);
  return Number.isFinite(number)?number:(fallback==null?0:fallback);
}
function matSupabaseBool_(value) {
  return value===true||String(value||'').trim().toLowerCase()==='true';
}

function matSupabaseStateFromLegacy_(student,existing) {
  student=student||{};existing=existing||{};
  var state=Object.assign({},existing);
  state.user_id=String(student.UserID||existing.user_id||'').trim();
  if(!state.user_id)throw new Error('Cannot save account state without UserID.');
  state.account_type=String(student.AccountType||existing.account_type||'REGISTERED').toUpperCase();
  Object.keys(MAT_SUPABASE_STATE_FIELDS_).forEach(function(legacyKey){
    if(!Object.prototype.hasOwnProperty.call(student,legacyKey))return;
    var column=MAT_SUPABASE_STATE_FIELDS_[legacyKey],value=student[legacyKey];
    if(column==='friends_include_pending')value=matSupabaseBool_(value);
    if(column==='streak_activity_dates'){
      value=matSupabaseParseJson_(value,[]);if(!Array.isArray(value))value=[];
    }
    if(['xp','rp','total_rp','pb','promo_pb','level','rank_progress_version',
      'highest_weekly_rp','highest_monthly_rp','streak','highest_streak'].indexOf(column)>=0)
      value=matSupabaseNumber_(value,existing[column]==null?0:existing[column]);
    if(['last_streak_activity_date','last_weekly_promotion_review_date','last_weekly_rank_reset_week'].indexOf(column)>=0)
      value=matSupabaseDate_(value);
    else if(['last_seen_at','guest_zero_rp_at','guest_deletion_requested_at','guest_deletion_scheduled_at'].indexOf(column)>=0)
      value=matSupabaseIso_(value);
    if(value==='')value=null;
    state[column]=value;
  });
  var settings=matSupabaseParseJson_(existing.account_settings,{});
  MAT_SUPABASE_STATE_EXTRA_FIELDS_.forEach(function(key){
    if(Object.prototype.hasOwnProperty.call(student,key))settings[key]=student[key];
  });
  if(Object.prototype.hasOwnProperty.call(student,'SignupTelegramSent')){
    settings.SignupTelegramSentStatus=String(student.SignupTelegramSent||'');
    state.signup_telegram_sent=String(student.SignupTelegramSent||'').toUpperCase()==='SENT';
  }
  state.account_settings=settings;
  var pbSettings=matSupabaseParseJson_(existing.pb_settings,{});
  if(Object.prototype.hasOwnProperty.call(student,'PBEntries'))
    pbSettings.entries=matSupabaseParseJson_(student.PBEntries,[]);
  if(!Array.isArray(pbSettings.entries))pbSettings.entries=[];
  state.pb_settings=pbSettings;
  state.created_at=existing.created_at||matSupabaseIso_(student.CreatedAt)||new Date().toISOString();
  state.updated_at=matSupabaseIso_(student.UpdatedAt)||new Date().toISOString();
  return state;
}

function matSupabaseStateToLegacy_(state,profileRow) {
  var result=Object.assign({},profileRow||{});
  if(!state)return result;
  Object.keys(MAT_SUPABASE_STATE_FIELDS_).forEach(function(legacyKey){
    var column=MAT_SUPABASE_STATE_FIELDS_[legacyKey];
    if(!Object.prototype.hasOwnProperty.call(state,column))return;
    var value=state[column];
    if(legacyKey==='FriendsIncludePending')value=value?'TRUE':'FALSE';
    if(legacyKey==='StreakActivityDates')value=JSON.stringify(matSupabaseParseJson_(value,[]));
    if(value==null)value='';
    result[legacyKey]=value;
  });
  var settings=matSupabaseParseJson_(state.account_settings,{});
  MAT_SUPABASE_STATE_EXTRA_FIELDS_.forEach(function(key){
    if(Object.prototype.hasOwnProperty.call(settings,key))result[key]=settings[key];
  });
  result.SignupTelegramSent=settings.SignupTelegramSentStatus!=null
    ?String(settings.SignupTelegramSentStatus):(state.signup_telegram_sent?'SENT':'PENDING');
  var pbSettings=matSupabaseParseJson_(state.pb_settings,{});
  result.PBEntries=JSON.stringify(Array.isArray(pbSettings.entries)?pbSettings.entries:[]);
  result.UpdatedAt=state.updated_at||result.UpdatedAt||'';
  result.LastSeenAt=state.last_seen_at||result.LastSeenAt||'';
  result._matStateExists=true;
  return result;
}
function matSupabasePersistStudent_(current,patch) {
  current=current||{};patch=patch||{};
  var userId=String(current.UserID||patch.UserID||'').trim();
  if(!userId)throw new Error('Student state write requires UserID.');
  var existing=matSupabaseFindOne_('mat_user_state','user_id',userId);
  var state=matSupabaseStateFromLegacy_(Object.assign({},current,patch,{UserID:userId}),existing);
  matSupabaseUpsert_('mat_user_state',state,'user_id',false);
}

function matDriveReadObjects_(sheet) {
  var lastRow=sheet.getLastRow(),width=sheet.getLastColumn();
  if(lastRow<2||!width)return [];
  var headers=sheet.getRange(1,1,1,width).getDisplayValues()[0].map(function(h){return String(h).trim();});
  var values=sheet.getRange(2,1,lastRow-1,headers.length).getValues();
  return values.map(function(row,index){
    var object={_rowNumber:index+2};
    headers.forEach(function(header,col){if(header)object[header]=row[col];});
    return object;
  }).filter(function(object){
    return headers.some(function(header){return header&&object[header]!==''&&object[header]!=null;});
  });
}
function matLegacyReadSheet_(spreadsheetId,sheetName) {
  if(!spreadsheetId||!sheetName)return [];
  var spreadsheet;
  try{spreadsheet=SpreadsheetApp.openById(spreadsheetId);}catch(_){return [];}
  var sheet=spreadsheet.getSheetByName(sheetName);
  if(!sheet||sheet.getLastRow()<2||sheet.getLastColumn()<1)return [];
  var headers=sheet.getRange(1,1,1,sheet.getLastColumn()).getDisplayValues()[0].map(function(h){return String(h||'').trim();});
  var values=sheet.getRange(2,1,sheet.getLastRow()-1,headers.length).getValues();
  return values.map(function(row,index){
    var object={_legacyRowNumber:index+2,_legacySheetName:sheetName,_legacySpreadsheetId:spreadsheetId};
    headers.forEach(function(header,col){if(header)object[header]=row[col];});
    return object;
  }).filter(function(object){return headers.some(function(header){return header&&object[header]!==''&&object[header]!=null;});});
}
function matLegacyDeleteRow_(row) {
  if(!row||!row._legacyRowNumber||!row._legacySheetName||!row._legacySpreadsheetId)return;
  var spreadsheet=SpreadsheetApp.openById(row._legacySpreadsheetId),sheet=spreadsheet.getSheetByName(row._legacySheetName);
  if(sheet&&row._legacyRowNumber<=sheet.getLastRow())sheet.deleteRow(row._legacyRowNumber);
}
function matSupabaseMigrationComplete_() {
  var row=matSupabaseFindOne_('mat_system_state','state_key','mat_storage_migration_v1');
  var value=row?matSupabaseParseJson_(row.state_value,{}):{};
  return value.completed===true;
}
function matSupabaseLegacyAllowed_(){return !matSupabaseMigrationComplete_();}

function matSupabaseExamFromDb_(row) {
  var payload=matSupabaseParseJson_(row.source_payload,{});
  var seconds=Math.max(0,matSupabaseNumber_(row.time_used_seconds,0));
  return {
    RecordType:'EXAM',AttemptID:String(row.attempt_id||''),UserID:String(row.user_id||''),
    ExamMode:String(row.exam_mode||'Exam'),Subject:String(row.subject||''),ExamYear:String(row.exam_year||''),
    TimeUsed:Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0'),
    TotalQuestions:Number(row.total_questions||0),Correct:Number(row.correct||0),Wrong:Number(row.wrong||0),
    Score:Number(row.score||0),XPEarned:Number(row.xp_earned||0),RPEarned:Number(row.rp_earned||0),
    PBEarned:Number(row.pb_earned||0),RankBefore:String(row.rank_before||''),RankAfter:String(row.rank_after||''),
    SubmittedAt:row.submitted_at||row.created_at||'',
    RewardStatus:String(row.reward_status||'pending').toUpperCase(),
    QuestionIDs:JSON.stringify(Array.isArray(row.question_ids)?row.question_ids:[]),
    LastError:String(payload.lastError||''),_matSource:'supabase',_matPk:String(row.attempt_id||'')
  };
}
function matSupabaseActivityFromDb_(row) {
  var metadata=matSupabaseParseJson_(row.metadata,{}),id=String(row.event_id||'');
  var userId=String(row.user_id||metadata.userId||'');
  if(userId==='system')userId='';
  if(!userId){var match=id.match(/:TOP10:([^:]+)$/);if(match)userId=match[1];}
  return {
    RecordType:'ACTIVITY',ActivityID:id,UserID:userId,
    ActivityCreatedAt:row.created_at||'',ActivityMessage:String(row.message||''),
    NotificationStatus:String(row.notification_status||'pending').toUpperCase(),
    SentAt:row.sent_at||'',RetryCount:Number(row.retry_count||0),LastError:String(row.last_error||''),
    RecipientUserID:String(row.recipient_user_id||''),_matSource:'supabase',_matPk:id
  };
}
function matSupabaseLedgerFromDb_(row) {
  var metadata=matSupabaseParseJson_(row.metadata,{}),type=String(row.event_type||'RP_EVENT');
  return {
    RecordType:String(metadata.recordType||(type.toUpperCase()==='MONTHLY_START'?'MONTHLY_START':'RP_EVENT')).toUpperCase(),
    AttemptID:String(row.event_key||''),UserID:String(row.user_id||''),
    RPEarned:Number(row.rp_delta||0),XPEarned:Number(row.xp_delta||0),PBEarned:Number(row.pb_delta||0),
    SubmittedAt:row.created_at||'',RewardStatus:'COMMITTED',EventType:type,_matSource:'supabase'
  };
}
function matSupabaseFriendFromDb_(row) {
  var meta=matSupabaseParseJson_(row.metadata,{});
  return {
    RecordID:String(row.record_id||''),
    RecordType:String(meta.RecordType||meta.recordType||(row.status==='accepted'?'FRIENDSHIP':'REQUEST')).toUpperCase(),
    UserA:String(row.user_a||''),UserB:String(row.user_b||''),
    FromUserID:String(row.from_user_id||''),ToUserID:String(row.to_user_id||''),
    FromName:String(meta.FromName||''),FromCollege:String(meta.FromCollege||''),
    FromBatch:String(meta.FromBatch||''),ToName:String(meta.ToName||''),
    Status:String(row.status||'').toLowerCase(),CreatedAt:row.created_at||'',UpdatedAt:row.updated_at||'',
    _matSource:'supabase'
  };
}
function matSupabaseLikeFromDb_(row) {
  return {VisitorHash:String(row.visitor_hash||''),Liked:row.liked===true,
    CreatedAt:row.created_at||'',UpdatedAt:row.updated_at||'',_matSource:'supabase'};
}
function matSupabaseRedemptionFromDb_(row) {
  var reward=matSupabaseParseJson_(row.reward,{});
  return {
    RedemptionID:String(row.redemption_key||''),UserID:String(row.user_id||''),Code:'',
    CodeHash:String(row.promo_code_hash||''),Type:String(row.promo_type||''),
    PeriodKey:String(row.period_key||''),RewardPB:Number(row.reward_pb==null?reward.rewardPB||0:row.reward_pb),
    RedeemedAt:row.redeemed_at||'',LimitPeriod:String(row.limit_period||'UNLIMITED'),
    LimitWindow:String(row.limit_window||'ALL'),_matSource:'supabase'
  };
}
function matSupabaseGuestRequestFromDb_(row) {
  return {
    RequestID:String(row.request_id||''),TargetUserID:String(row.target_user_id||''),
    Status:String(row.status||'PENDING').toUpperCase(),RequestedBy:String(row.requested_by||''),
    RequestedAt:row.requested_at||'',Reason:String(row.reason||''),ReviewedBy:String(row.reviewed_by||''),
    ReviewedAt:row.reviewed_at||'',Decision:String(row.decision||''),ScheduledAt:row.scheduled_at||'',
    _matSource:'supabase'
  };
}
function matSupabaseGuestAuditFromDb_(row) {
  return {
    EventID:String(row.event_id||''),TargetUserID:String(row.target_user_id||''),
    Event:String(row.event||''),ActorEmail:String(row.actor_email||''),ActorRole:String(row.actor_role||''),
    EventAt:row.event_at||'',PreviousDeadline:row.previous_deadline||'',
    NewDeadline:row.new_deadline||'',Notes:String(row.notes||''),_matSource:'supabase'
  };
}
function matSupabasePromoGlobalFromDb_(row) {
  return Object.assign({Key:String(row.config_key||'GLOBAL')},matSupabaseParseJson_(row.config,{}),{_matSource:'supabase'});
}
function matSupabasePromoMemberFromDb_(row) {
  var config=matSupabaseParseJson_(row.config,{});
  var admin=String(row.promo_kind||'MEMBER').toUpperCase()==='ADMIN';
  var output={UserID:String(row.user_id||''),Name:String(config.Name||''),
    Email:String(row.target_email||config.Email||''),UpdatedAt:row.updated_at||'',UpdatedBy:String(row.updated_by||'')};
  if(admin)Object.assign(output,{AdminCode:String(config.AdminCode||''),
    AdminRewardPB:config.AdminRewardPB==null?'':config.AdminRewardPB,
    AdminLimitCount:config.AdminLimitCount==null?'':config.AdminLimitCount,
    AdminLimitPeriod:String(config.AdminLimitPeriod||''),
    AdminEnabled:config.AdminEnabled==null?'':String(config.AdminEnabled)});
  else Object.assign(output,{Code:String(config.Code||''),
    RewardPB:config.RewardPB==null?'':config.RewardPB,
    LimitCount:config.LimitCount==null?'':config.LimitCount,
    LimitPeriod:String(config.LimitPeriod||''),
    Enabled:config.Enabled==null?'':String(config.Enabled)});
  output._promoKind=admin?'ADMIN':'MEMBER';output._matSource='supabase';output._matPk=String(row.id||'');
  return output;
}
function matSupabaseRedemptionKey_(row) {
  var type=String(row.Type||row.promo_type||'').toLowerCase();
  var id=String(row.RedemptionID||row.redemption_key||'');
  if(type==='unlimited'||type==='global-custom')return id;
  var uid=String(row.UserID||row.user_id||''),period=String(row.PeriodKey||row.period_key||'');
  var hash=String(row.CodeHash||row.promo_code_hash||'');
  if(!hash&&row.Code)hash=matSha256_(String(row.Code).trim().toUpperCase());
  return uid&&type&&period&&hash?'promo:'+uid+':'+type+':'+period+':'+hash:id;
}
function matSupabaseLegacyLogicalRows_(kind) {
  if(!matSupabaseLegacyAllowed_())return [];
  var profile=MAT_CONFIG.PROFILE_SPREADSHEET_ID;
  if(kind==='exam')return matLegacyReadSheet_(MAT_CONFIG.EXAM_SPREADSHEET_ID,MAT_CONFIG.EXAM_TAB);
  if(kind==='friends')return matLegacyReadSheet_(profile,MAT_FRIENDS_TAB);
  if(kind==='likes')return matLegacyReadSheet_(profile,MAT_SITE_LIKES_TAB);
  if(kind==='redemptions')return matLegacyReadSheet_(profile,'PromoRedemptions');
  if(kind==='guestRequests')return matLegacyReadSheet_(profile,'AdminGuestDeletionRequests');
  if(kind==='guestAudit')return matLegacyReadSheet_(profile,'GuestDeletionAudit');
  if(kind==='promoGlobal')return matLegacyReadSheet_(profile,'PromoGlobalSettings');
  if(kind==='promoMembers')return matLegacyReadSheet_(profile,'PromoMemberSettings');
  return [];
}
function matSupabaseLogicalRows_(kind) {
  var rows=[],legacy,seen=Object.create(null),key;
  if(kind==='exam') {
    matSupabaseSelectAll_('mat_exam_attempts').forEach(function(row){rows.push(matSupabaseExamFromDb_(row));});
    matSupabaseSelectAll_('mat_activity_events').forEach(function(row){rows.push(matSupabaseActivityFromDb_(row));});
    matSupabaseSelectAll_('mat_reward_ledger').forEach(function(row){
      if(Number(row.rp_delta||0)!==0||String(row.event_type||'').toUpperCase()==='MONTHLY_START')rows.push(matSupabaseLedgerFromDb_(row));
    });
    function identity(row){
      var type=String(row.RecordType||'').toUpperCase();
      return (type==='ACTIVITY'?'A:':(type==='RP_EVENT'||type==='MONTHLY_START'?'R:':'E:'))+
        String(type==='ACTIVITY'?row.ActivityID:row.AttemptID||'');
    }
    rows.forEach(function(row){seen[identity(row)]=true;});
    legacy=matSupabaseLegacyLogicalRows_(kind);
    legacy.forEach(function(row){key=identity(row);if(!key.endsWith(':')&&!seen[key]){seen[key]=true;row._matSource='legacy';rows.push(row);}});
    rows.sort(function(a,b){return String(a.SubmittedAt||a.ActivityCreatedAt||'').localeCompare(String(b.SubmittedAt||b.ActivityCreatedAt||''));});
  } else if(kind==='friends') {
    matSupabaseSelectAll_('mat_friend_connections').forEach(function(row){rows.push(matSupabaseFriendFromDb_(row));});
    rows.forEach(function(row){seen[String(row.RecordID||'')]=true;});
    matSupabaseLegacyLogicalRows_(kind).forEach(function(row){key=String(row.RecordID||'');if(key&&!seen[key]){seen[key]=true;row._matSource='legacy';rows.push(row);}});
  } else if(kind==='likes') {
    matSupabaseSelectAll_('mat_site_likes').forEach(function(row){rows.push(matSupabaseLikeFromDb_(row));});
    rows.forEach(function(row){seen[String(row.VisitorHash||'')]=true;});
    matSupabaseLegacyLogicalRows_(kind).forEach(function(row){key=String(row.VisitorHash||'');if(key&&!seen[key]){seen[key]=true;row._matSource='legacy';rows.push(row);}});
  } else if(kind==='redemptions') {
    matSupabaseSelectAll_('mat_promo_redemptions').forEach(function(row){rows.push(matSupabaseRedemptionFromDb_(row));});
    rows.forEach(function(row){seen[matSupabaseRedemptionKey_(row)]=true;});
    matSupabaseLegacyLogicalRows_(kind).forEach(function(row){
      row.CodeHash=matSha256_(String(row.Code||'').trim().toUpperCase());
      key=matSupabaseRedemptionKey_(row);
      if(key&&!seen[key]){seen[key]=true;row._matSource='legacy';rows.push(row);}
    });
  } else if(kind==='guestRequests') {
    matSupabaseSelectAll_('mat_guest_deletion_requests').forEach(function(row){rows.push(matSupabaseGuestRequestFromDb_(row));});
    rows.forEach(function(row){seen[String(row.RequestID||'')]=true;});
    matSupabaseLegacyLogicalRows_(kind).forEach(function(row){key=String(row.RequestID||'');if(key&&!seen[key]){seen[key]=true;row._matSource='legacy';rows.push(row);}});
  } else if(kind==='guestAudit') {
    matSupabaseSelectAll_('mat_guest_deletion_audit').forEach(function(row){rows.push(matSupabaseGuestAuditFromDb_(row));});
    rows.forEach(function(row){seen[String(row.EventID||'')]=true;});
    matSupabaseLegacyLogicalRows_(kind).forEach(function(row){key=String(row.EventID||'');if(key&&!seen[key]){seen[key]=true;row._matSource='legacy';rows.push(row);}});
  } else if(kind==='promoGlobal') {
    matSupabaseSelectAll_('mat_promo_configs').forEach(function(row){rows.push(matSupabasePromoGlobalFromDb_(row));});
    rows.forEach(function(row){seen[String(row.Key||'')]=true;});
    matSupabaseLegacyLogicalRows_(kind).forEach(function(row){key=String(row.Key||'');if(key&&!seen[key]){seen[key]=true;row._matSource='legacy';rows.push(row);}});
  } else if(kind==='promoMembers') {
    matSupabaseSelectAll_('mat_member_promos').forEach(function(row){rows.push(matSupabasePromoMemberFromDb_(row));});
    rows.forEach(function(row){seen[String(row.UserID||'')+':'+String(row._promoKind||'MEMBER')]=true;});
    matSupabaseLegacyLogicalRows_(kind).forEach(function(row){
      var admin=!!String(row.AdminCode||'').trim()||(row.AdminRewardPB!==''&&row.AdminRewardPB!=null)||
        (row.AdminLimitCount!==''&&row.AdminLimitCount!=null)||!!String(row.AdminLimitPeriod||'').trim()||
        (row.AdminEnabled!==''&&row.AdminEnabled!=null);
      row._promoKind=admin?'ADMIN':'MEMBER';key=String(row.UserID||'')+':'+row._promoKind;
      if(row.UserID&&!seen[key]){seen[key]=true;row._matSource='legacy';rows.push(row);}
    });
  }
  return rows.map(function(row,index){return Object.assign({},row,{_rowNumber:index+2});});
}

function matSupabaseMapExamToDb_(object) {
  var ids=matSupabaseParseJson_(object.QuestionIDs,[]);
  if(!Array.isArray(ids))ids=[];
  var id=String(object.AttemptID||'');
  if(!id)throw new Error('Exam row is missing AttemptID.');
  return {
    attempt_id:id,user_id:String(object.UserID||''),exam_mode:String(object.ExamMode||'Exam'),
    subject:String(object.Subject||''),exam_year:String(object.ExamYear||'')||null,
    time_used_seconds:matSupabaseTimeSeconds_(object.TimeUsed),
    total_questions:Math.max(0,Number(object.TotalQuestions||0)),
    correct:Math.max(0,Number(object.Correct||0)),wrong:Math.max(0,Number(object.Wrong||0)),
    score:Number(object.Score||0),xp_earned:Number(object.XPEarned||0),rp_earned:Number(object.RPEarned||0),
    pb_earned:Number(object.PBEarned||0),rank_before:String(object.RankBefore||'')||null,
    rank_after:String(object.RankAfter||'')||null,question_ids:ids,
    reward_status:String(object.RewardStatus||'PROCESSING').toLowerCase(),
    submitted_at:matSupabaseIso_(object.SubmittedAt)||new Date().toISOString(),
    source_payload:{lastError:String(object.LastError||'')}
  };
}
function matSupabaseTimeSeconds_(value) {
  if(typeof value==='number')return Math.max(0,Math.round(value));
  var raw=String(value==null?'':value).trim();if(!raw)return 0;
  if(/^\d+(?:\.\d+)?$/.test(raw))return Math.max(0,Math.round(Number(raw)));
  var parts=raw.split(':').map(Number);
  if(parts.length===2&&parts.every(Number.isFinite))return Math.max(0,Math.round(parts[0]*60+parts[1]));
  if(parts.length===3&&parts.every(Number.isFinite))return Math.max(0,Math.round(parts[0]*3600+parts[1]*60+parts[2]));
  return 0;
}
function matSupabaseMapActivityToDb_(object) {
  var id=String(object.ActivityID||Utilities.getUuid()),uid=String(object.UserID||'');
  if(!uid){var m=id.match(/:TOP10:([^:]+)$/);if(m)uid=m[1];}
  if(!uid)uid='system';
  return {
    event_id:id,user_id:uid,event_type:'ACTIVITY',message:String(object.ActivityMessage||''),
    notification_status:String(object.NotificationStatus||'PENDING').toLowerCase(),
    retry_count:Math.max(0,Number(object.RetryCount||0)),last_error:String(object.LastError||'')||null,
    metadata:{legacyRecordType:'ACTIVITY',userId:uid},
    created_at:matSupabaseIso_(object.ActivityCreatedAt||object.CreatedAt)||new Date().toISOString(),
    sent_at:matSupabaseIso_(object.SentAt),recipient_user_id:String(object.RecipientUserID||'')||null,
    source_event_key:id.split(':TOP10:')[0]||null
  };
}
function matSupabaseMapLedgerToDb_(object) {
  var key=String(object.AttemptID||object.EventKey||''),type=String(object.RecordType||'RP_EVENT').toUpperCase();
  if(!key)throw new Error('Reward event is missing its unique event key.');
  var uid=String(object.UserID||'');if(!uid)throw new Error('Reward event is missing UserID.');
  return {
    user_id:uid,event_key:key,event_type:String(object.EventType||type),
    xp_delta:Number(object.XPEarned||0),rp_delta:Number(object.RPEarned||0),total_rp_delta:0,
    pb_delta:Number(object.PBEarned||0),rank_before:String(object.RankBefore||'')||null,
    rank_after:String(object.RankAfter||'')||null,metadata:{recordType:type},
    created_at:matSupabaseIso_(object.SubmittedAt)||new Date().toISOString()
  };
}
function matSupabaseMapFriendToDb_(object) {
  var type=String(object.RecordType||'REQUEST').toUpperCase();
  var from=String(object.FromUserID||''),to=String(object.ToUserID||'');
  var a=String(object.UserA||''),b=String(object.UserB||'');
  if(!a&&from&&to){var pair=[from,to].sort();a=pair[0];b=pair[1];}
  if(!a)a=from||to;if(!b)b=to||from;
  var id=String(object.RecordID||'');if(!id)throw new Error('Friend record is missing RecordID.');
  return {
    record_id:id,user_a:a,user_b:b,from_user_id:from||(type==='FRIENDSHIP'?a:null),
    to_user_id:to||(type==='FRIENDSHIP'?b:null),status:String(object.Status||'pending').toLowerCase(),
    metadata:{RecordType:type,FromName:String(object.FromName||''),FromCollege:String(object.FromCollege||''),
      FromBatch:String(object.FromBatch||''),ToName:String(object.ToName||'')},
    created_at:matSupabaseIso_(object.CreatedAt)||new Date().toISOString(),
    updated_at:matSupabaseIso_(object.UpdatedAt)||new Date().toISOString()
  };
}
function matSupabaseMapRedemptionToDb_(object) {
  var uid=String(object.UserID||''),type=String(object.Type||'unlimited').toLowerCase();
  var period=String(object.PeriodKey||''),hash=String(object.CodeHash||'')||matSha256_(String(object.Code||'').trim().toUpperCase());
  var id=String(object.RedemptionID||Utilities.getUuid());
  var key=(type==='unlimited'||type==='global-custom')?id:'promo:'+uid+':'+type+':'+period+':'+hash;
  return {
    user_id:uid,promo_code_hash:hash,redemption_key:key,reward:{rewardPB:Number(object.RewardPB||0)},
    redeemed_at:matSupabaseIso_(object.RedeemedAt)||new Date().toISOString(),
    promo_type:type,period_key:period||null,limit_period:String(object.LimitPeriod||'UNLIMITED'),
    limit_window:String(object.LimitWindow||'ALL'),reward_pb:Number(object.RewardPB||0)
  };
}
function matSupabaseMapGuestRequestToDb_(object) {
  return {
    request_id:String(object.RequestID||Utilities.getUuid()),target_user_id:String(object.TargetUserID||''),
    status:String(object.Status||'PENDING').toUpperCase(),requested_by:String(object.RequestedBy||''),
    requested_at:matSupabaseIso_(object.RequestedAt)||new Date().toISOString(),
    reason:String(object.Reason||''),reviewed_by:String(object.ReviewedBy||'')||null,
    reviewed_at:matSupabaseIso_(object.ReviewedAt),decision:String(object.Decision||'')||null,
    scheduled_at:matSupabaseIso_(object.ScheduledAt),metadata:object._metadata||{}
  };
}
function matSupabaseMapGuestAuditToDb_(object) {
  return {
    event_id:String(object.EventID||Utilities.getUuid()),target_user_id:String(object.TargetUserID||''),
    event:String(object.Event||''),actor_email:String(object.ActorEmail||'')||null,
    actor_role:String(object.ActorRole||'')||null,event_at:matSupabaseIso_(object.EventAt)||new Date().toISOString(),
    previous_deadline:matSupabaseIso_(object.PreviousDeadline),new_deadline:matSupabaseIso_(object.NewDeadline),
    notes:String(object.Notes||''),metadata:object._metadata||{}
  };
}
function matSupabaseMapPromoGlobalToDb_(object) {
  var config={Code:String(object.Code||''),RewardPB:object.RewardPB==null?'':object.RewardPB,
    LimitCount:object.LimitCount==null?'':object.LimitCount,LimitPeriod:String(object.LimitPeriod||'DAILY'),
    Enabled:String(object.Enabled||'TRUE'),UpdatedAt:String(object.UpdatedAt||''),UpdatedBy:String(object.UpdatedBy||'')};
  return {config_key:String(object.Key||'GLOBAL'),config:config,updated_by:String(object.UpdatedBy||'')||null};
}
function matSupabaseMapPromoMemberToDb_(object) {
  var admin=String(object._promoKind||'').toUpperCase()==='ADMIN'||!!String(object.AdminCode||'').trim()||
    (object.AdminRewardPB!==''&&object.AdminRewardPB!=null)||(object.AdminLimitCount!==''&&object.AdminLimitCount!=null)||
    !!String(object.AdminLimitPeriod||'').trim()||(object.AdminEnabled!==''&&object.AdminEnabled!=null);
  var kind=admin?'ADMIN':'MEMBER';
  var config=admin
    ?{Name:String(object.Name||''),Email:String(object.Email||''),AdminCode:String(object.AdminCode||''),
      AdminRewardPB:object.AdminRewardPB==null?'':object.AdminRewardPB,
      AdminLimitCount:object.AdminLimitCount==null?'':object.AdminLimitCount,
      AdminLimitPeriod:String(object.AdminLimitPeriod||''),AdminEnabled:object.AdminEnabled==null?'':String(object.AdminEnabled)}
    :{Name:String(object.Name||''),Email:String(object.Email||''),Code:String(object.Code||''),
      RewardPB:object.RewardPB==null?'':object.RewardPB,LimitCount:object.LimitCount==null?'':object.LimitCount,
      LimitPeriod:String(object.LimitPeriod||''),Enabled:object.Enabled==null?'':String(object.Enabled)};
  var code=admin?config.AdminCode:config.Code;
  return {user_id:String(object.UserID||''),promo_code_hash:matSha256_(String(code||'').trim().toUpperCase()),
    config:config,active:true,promo_kind:kind,target_email:String(object.Email||'')||null,
    updated_by:String(object.UpdatedBy||'')||null};
}

function matSupabaseVirtualSheet_(kind,name,headers) {
  return {
    _matSupabase:true,_matKind:kind,_headers:headers.slice(),
    getName:function(){return name;},getLastRow:function(){return matReadObjects_(this).length+1;},
    getLastColumn:function(){return this._headers.length;},setFrozenRows:function(){return this;},
    getParent:function(){return {getSpreadsheetTimeZone:function(){return MAT_CONFIG.TIME_ZONE;}};},
    getDataRange:function(){return this.getRange(1,1,this.getLastRow(),this.getLastColumn());},
    getRange:function(row,column,numRows,numColumns){
      var self=this,r=Math.max(1,Number(row)||1),c=Math.max(1,Number(column)||1);
      var nr=Math.max(1,Number(numRows)||1),nc=Math.max(1,Number(numColumns)||1);
      return {
        getValues:function(){return matVirtualRangeValues_(self,r,c,nr,nc,false);},
        getDisplayValues:function(){return matVirtualRangeValues_(self,r,c,nr,nc,true);},
        setValues:function(values){matVirtualRangeWrite_(self,r,c,values);return this;},
        setNumberFormat:function(){return this;}
      };
    },
    appendRow:function(values){var obj={};this._headers.forEach(function(h,i){obj[h]=values[i];});return matAppendObject_(this,obj);},
    deleteRow:function(row){matSupabaseDeleteVirtualRow_(this,Number(row));return this;}
  };
}
function matVirtualRangeValues_(sheet,startRow,startCol,numRows,numCols,display) {
  var matrix=[sheet._headers].concat(matReadObjects_(sheet).map(function(row){
    return sheet._headers.map(function(header){return row[header]==null?'':row[header];});
  })),result=[];
  for(var r=0;r<numRows;r++){
    var source=matrix[startRow-1+r]||[],line=[];
    for(var c=0;c<numCols;c++){var value=source[startCol-1+c];if(value==null)value='';line.push(display?String(value instanceof Date?value.toISOString():value):value);}
    result.push(line);
  }
  return result;
}
function matVirtualRangeWrite_(sheet,startRow,startCol,values) {
  if(!Array.isArray(values)||startRow===1)throw new Error('Invalid Supabase virtual range write.');
  values.forEach(function(line,index){
    var row=matReadObjects_(sheet)[startRow+index-2];
    if(!row)throw new Error('Supabase virtual row does not exist.');
    var patch={};
    line.forEach(function(value,col){var header=sheet._headers[startCol+col-1];if(header)patch[header]=value;});
    matUpdateObjectRow_(sheet,startRow+index-1,patch);
  });
}

/* Replace all operational Sheet accessors with Supabase-backed virtual sheets. */
function matGetSiteLikesSheet_(){return matSupabaseVirtualSheet_('likes','SiteLikes',MAT_SITE_LIKES_HEADERS);}
function matGetExamSheet_(){return matSupabaseVirtualSheet_('exam','ExamAttempts',MAT_EXAM_HEADERS);}
function matGetFriendsSheet_(){return matSupabaseVirtualSheet_('friends','StudentFriends',MAT_FRIEND_HEADERS);}
function matPromoSheets_(){
  return {
    admins:matEnsureSheet_(MAT_CONFIG.PROFILE_SPREADSHEET_ID,'PromoAdmins',
      ['Email','Role','Status','AddedAt','AddedBy','SuspendedUntil','UpdatedAt','UpdatedBy'],['Email']),
    redemptions:matSupabaseVirtualSheet_('redemptions','PromoRedemptions',
      ['RedemptionID','UserID','Code','CodeHash','Type','PeriodKey','RewardPB','RedeemedAt','LimitPeriod','LimitWindow']),
    guestDeletionRequests:matSupabaseVirtualSheet_('guestRequests','AdminGuestDeletionRequests',
      ['RequestID','TargetUserID','Status','RequestedBy','RequestedAt','Reason','ReviewedBy','ReviewedAt','Decision','ScheduledAt']),
    guestDeletionAudit:matSupabaseVirtualSheet_('guestAudit','GuestDeletionAudit',
      ['EventID','TargetUserID','Event','ActorEmail','ActorRole','EventAt','PreviousDeadline','NewDeadline','Notes'])
  };
}
function matPromoConfigSheets_(){
  return {
    global:matSupabaseVirtualSheet_('promoGlobal','PromoGlobalSettings',
      ['Key','Code','RewardPB','LimitCount','LimitPeriod','Enabled','UpdatedAt','UpdatedBy']),
    members:matSupabaseVirtualSheet_('promoMembers','PromoMemberSettings',
      ['UserID','Name','Email','Code','RewardPB','LimitCount','LimitPeriod','Enabled',
       'UpdatedAt','UpdatedBy','AdminCode','AdminRewardPB','AdminLimitCount','AdminLimitPeriod','AdminEnabled'])
  };
}

function matHeaders_(sheet) {
  if(sheet&&sheet._matSupabase)return sheet._headers.slice();
  var width=sheet.getLastColumn();if(!width)throw new Error('Missing header row in sheet '+sheet.getName());
  return sheet.getRange(1,1,1,width).getDisplayValues()[0].map(function(h){return String(h).trim();});
}
function matReadObjects_(sheet) {
  if(sheet&&sheet._matSupabase)return matSupabaseLogicalRows_(sheet._matKind);
  var rows=matDriveReadObjects_(sheet);
  if(sheet&&sheet.getName&&sheet.getName()==='Students'){
    var states=matSupabaseSelectAll_('mat_user_state'),byId=Object.create(null);
    states.forEach(function(state){byId[String(state.user_id||'')]=state;});
    var complete=matSupabaseMigrationComplete_();
    return rows.map(function(row){
      var state=byId[String(row.UserID||'')];
      if(state)return matSupabaseStateToLegacy_(state,row);
      if(complete&&String(row.UserID||''))throw new Error('Supabase state missing for '+row.UserID+'. Run migration repair before continuing.');
      return row;
    });
  }
  return rows;
}
function matAppendObject_(sheet,object) {
  object=object||{};
  if(sheet&&sheet._matSupabase){
    var kind=sheet._matKind,type,record,table,key;
    if(kind==='exam'){
      type=String(object.RecordType||'EXAM').toUpperCase();
      if(type==='ACTIVITY'){record=matSupabaseMapActivityToDb_(object);table='mat_activity_events';key='event_id';}
      else if(type==='RP_EVENT'||type==='MONTHLY_START'){record=matSupabaseMapLedgerToDb_(object);table='mat_reward_ledger';key='event_key';}
      else{record=matSupabaseMapExamToDb_(object);table='mat_exam_attempts';key='attempt_id';}
      matSupabaseUpsert_(table,record,key,true);
    }else if(kind==='friends')matSupabaseUpsert_('mat_friend_connections',matSupabaseMapFriendToDb_(object),'record_id',true);
    else if(kind==='likes')matSupabaseUpsert_('mat_site_likes',{
      visitor_hash:String(object.VisitorHash||''),liked:matSupabaseBool_(object.Liked),
      created_at:matSupabaseIso_(object.CreatedAt)||new Date().toISOString(),
      updated_at:matSupabaseIso_(object.UpdatedAt)||new Date().toISOString()},'visitor_hash',false);
    else if(kind==='redemptions')matSupabaseUpsert_('mat_promo_redemptions',matSupabaseMapRedemptionToDb_(object),'redemption_key',true);
    else if(kind==='guestRequests')matSupabaseUpsert_('mat_guest_deletion_requests',matSupabaseMapGuestRequestToDb_(object),'request_id',false);
    else if(kind==='guestAudit')matSupabaseUpsert_('mat_guest_deletion_audit',matSupabaseMapGuestAuditToDb_(object),'event_id',true);
    else if(kind==='promoGlobal')matSupabaseUpsert_('mat_promo_configs',matSupabaseMapPromoGlobalToDb_(object),'config_key',false);
    else if(kind==='promoMembers'){
      record=matSupabaseMapPromoMemberToDb_(object);
      var old=matSupabaseFindPromoMember_(String(object.UserID||''),record.promo_kind);
      if(old)matSupabasePatch_('mat_member_promos','id',old.id,record);
      else matSupabaseUpsert_('mat_member_promos',record,null,false);
    }
    return sheet.getLastRow();
  }
  if(sheet&&sheet.getName&&sheet.getName()==='Students'){
    var headers=matHeaders_(sheet);
    var values=headers.map(function(header){return MAT_SUPABASE_PROFILE_FIELDS_.indexOf(header)>=0&&
      Object.prototype.hasOwnProperty.call(object,header)?object[header]:'';});
    var row=sheet.getLastRow()+1;sheet.getRange(row,1,1,headers.length).setValues([values]);
    matSupabasePersistStudent_(object,object);delete MAT_SUPABASE_CACHE_.mat_user_state;return row;
  }
  var realHeaders=matHeaders_(sheet),line=realHeaders.map(function(header){return Object.prototype.hasOwnProperty.call(object,header)?object[header]:'';});
  var target=sheet.getLastRow()+1;sheet.getRange(target,1,1,realHeaders.length).setValues([line]);return target;
}
function matSupabaseFindPromoMember_(userId,kind) {
  return matSupabaseSelectAll_('mat_member_promos').filter(function(row){
    return String(row.user_id||'')===String(userId)&&String(row.promo_kind||'MEMBER').toUpperCase()===String(kind||'MEMBER').toUpperCase();
  }).sort(function(a,b){return String(b.updated_at||'').localeCompare(String(a.updated_at||''));})[0]||null;
}
function matSupabaseUpdateVirtualRow_(sheet,row,patch) {
  var merged=Object.assign({},row,patch||{}),kind=sheet._matKind,record,existing;
  if(kind==='exam'){
    var type=String(merged.RecordType||'').toUpperCase();
    if(type==='ACTIVITY')matSupabaseUpsert_('mat_activity_events',matSupabaseMapActivityToDb_(merged),'event_id',false);
    else if(type==='RP_EVENT'||type==='MONTHLY_START')matSupabaseUpsert_('mat_reward_ledger',matSupabaseMapLedgerToDb_(merged),'event_key',false);
    else matSupabaseUpsert_('mat_exam_attempts',matSupabaseMapExamToDb_(merged),'attempt_id',false);
  }else if(kind==='friends')matSupabaseUpsert_('mat_friend_connections',matSupabaseMapFriendToDb_(merged),'record_id',false);
  else if(kind==='likes')matSupabaseUpsert_('mat_site_likes',{
    visitor_hash:String(merged.VisitorHash||''),liked:matSupabaseBool_(merged.Liked),
    created_at:matSupabaseIso_(merged.CreatedAt)||new Date().toISOString(),
    updated_at:matSupabaseIso_(merged.UpdatedAt)||new Date().toISOString()},'visitor_hash',false);
  else if(kind==='redemptions')matSupabaseUpsert_('mat_promo_redemptions',matSupabaseMapRedemptionToDb_(merged),'redemption_key',false);
  else if(kind==='guestRequests')matSupabaseUpsert_('mat_guest_deletion_requests',matSupabaseMapGuestRequestToDb_(merged),'request_id',false);
  else if(kind==='guestAudit')matSupabaseUpsert_('mat_guest_deletion_audit',matSupabaseMapGuestAuditToDb_(merged),'event_id',false);
  else if(kind==='promoGlobal')matSupabaseUpsert_('mat_promo_configs',matSupabaseMapPromoGlobalToDb_(merged),'config_key',false);
  else if(kind==='promoMembers'){
    record=matSupabaseMapPromoMemberToDb_(merged);existing=matSupabaseFindPromoMember_(String(merged.UserID||''),record.promo_kind);
    if(existing)matSupabasePatch_('mat_member_promos','id',existing.id,record);
    else matSupabaseUpsert_('mat_member_promos',record,null,false);
  }
}
function matUpdateObjectRow_(sheet,rowNumber,patch) {
  if(!rowNumber||rowNumber<2)throw new Error('Invalid storage row.');
  patch=patch||{};
  if(sheet&&sheet._matSupabase){
    var row=matReadObjects_(sheet)[rowNumber-2];if(!row)throw new Error('Supabase record no longer exists.');
    if(row._matSource==='legacy'){
      // First write of a legacy row copies it to Supabase; the source backup remains untouched.
      if(sheet._matKind==='exam')matAppendObject_(sheet,Object.assign({},row,patch));
      else if(sheet._matKind==='friends')matAppendObject_(sheet,Object.assign({},row,patch));
      else if(sheet._matKind==='likes')matAppendObject_(sheet,Object.assign({},row,patch));
      else if(sheet._matKind==='redemptions')matAppendObject_(sheet,Object.assign({},row,patch));
      else if(sheet._matKind==='guestRequests')matAppendObject_(sheet,Object.assign({},row,patch));
      else if(sheet._matKind==='guestAudit')matAppendObject_(sheet,Object.assign({},row,patch));
      else if(sheet._matKind==='promoGlobal')matAppendObject_(sheet,Object.assign({},row,patch));
      else if(sheet._matKind==='promoMembers')matAppendObject_(sheet,Object.assign({},row,patch));
      return;
    }
    matSupabaseUpdateVirtualRow_(sheet,row,patch);return;
  }
  if(sheet&&sheet.getName&&sheet.getName()==='Students'){
    var current=matReadObjects_(sheet).find(function(item){return Number(item._rowNumber)===Number(rowNumber);});
    if(!current)throw new Error('Student profile row not found.');
    var statePatch={},profilePatch={};
    Object.keys(patch).forEach(function(key){
      if(MAT_SUPABASE_PROFILE_FIELDS_.indexOf(key)>=0)profilePatch[key]=patch[key];
      else if(key!=='CreatedAt')statePatch[key]=patch[key];
    });
    if(Object.keys(statePatch).length)matSupabasePersistStudent_(current,statePatch);
    if(Object.keys(profilePatch).length){
      var headers=matHeaders_(sheet),range=sheet.getRange(rowNumber,1,1,headers.length),values=range.getValues()[0];
      headers.forEach(function(header,index){if(Object.prototype.hasOwnProperty.call(profilePatch,header))values[index]=profilePatch[header];});
      range.setValues([values]);
    }
    delete MAT_SUPABASE_CACHE_.mat_user_state;return;
  }
  var headers2=matHeaders_(sheet),range2=sheet.getRange(rowNumber,1,1,headers2.length),values2=range2.getValues()[0];
  headers2.forEach(function(header,index){if(header&&Object.prototype.hasOwnProperty.call(patch,header))values2[index]=patch[header];});
  range2.setValues([values2]);
}
function matDeleteRows_(sheet,rowNumbers) {
  var rows=Array.from(new Set((rowNumbers||[]).map(Number).filter(function(row){return Number.isInteger(row)&&row>=2;}))).sort(function(a,b){return b-a;});
  if(sheet&&sheet._matSupabase){rows.forEach(function(row){sheet.deleteRow(row);});return rows.length;}
  if(sheet&&sheet.getName&&sheet.getName()==='Students'){
    var objects=matReadObjects_(sheet);
    var ids=rows.map(function(number){var student=objects.find(function(item){return Number(item._rowNumber)===number;});return student&&String(student.UserID||'');}).filter(Boolean);
    ids.forEach(matSupabaseDeleteUserOperationalData_);
  }
  rows.forEach(function(row){sheet.deleteRow(row);});return rows.length;
}
function matSupabaseDeleteVirtualRow_(sheet,rowNumber) {
  var row=matReadObjects_(sheet)[rowNumber-2];if(!row)return;
  if(row._matSource==='legacy'){matLegacyDeleteRow_(row);return;}
  var kind=sheet._matKind;
  if(kind==='exam'){
    var type=String(row.RecordType||'').toUpperCase();
    if(type==='ACTIVITY')matSupabaseDelete_('mat_activity_events','event_id',row.ActivityID);
    else if(type==='RP_EVENT'||type==='MONTHLY_START')matSupabaseDelete_('mat_reward_ledger','event_key',row.AttemptID);
    else matSupabaseDelete_('mat_exam_attempts','attempt_id',row.AttemptID);
  }else if(kind==='friends')matSupabaseDelete_('mat_friend_connections','record_id',row.RecordID);
  else if(kind==='likes')matSupabaseDelete_('mat_site_likes','visitor_hash',row.VisitorHash);
  else if(kind==='redemptions')matSupabaseDelete_('mat_promo_redemptions','redemption_key',row.RedemptionID);
  else if(kind==='guestRequests')matSupabaseDelete_('mat_guest_deletion_requests','request_id',row.RequestID);
  else if(kind==='guestAudit')matSupabaseDelete_('mat_guest_deletion_audit','event_id',row.EventID);
  else if(kind==='promoGlobal')matSupabaseDelete_('mat_promo_configs','config_key',row.Key);
  else if(kind==='promoMembers'){
    var member=matSupabaseFindPromoMember_(String(row.UserID||''),row._promoKind);
    if(member)matSupabaseDelete_('mat_member_promos','id',member.id);
  }
}
function matSupabaseDeleteUserOperationalData_(userId) {
  var uid=String(userId||'').trim();if(!uid)return;
  var tables=[
    ['mat_exam_attempts','attempt_id','user_id'],['mat_reward_ledger','event_key','user_id'],
    ['mat_activity_events','event_id','user_id'],['mat_pb_entries','source_event_key','user_id'],
    ['mat_user_presence','user_id','user_id'],['mat_rank_history','id','user_id'],
    ['mat_promo_redemptions','redemption_key','user_id'],['mat_member_promos','id','user_id'],
    ['mat_idempotency_keys','idempotency_key','user_id'],['mat_guest_deletion_requests','request_id','target_user_id']
  ];
  tables.forEach(function(spec){
    matSupabaseSelectAll_(spec[0]).filter(function(row){return String(row[spec[2]]||'')===uid;})
      .forEach(function(row){matSupabaseDelete_(spec[0],spec[1],row[spec[1]]);});
  });
  ['user_a','user_b','from_user_id','to_user_id'].forEach(function(column){
    matSupabaseSelectAll_('mat_friend_connections').filter(function(row){return String(row[column]||'')===uid;})
      .forEach(function(row){matSupabaseDelete_('mat_friend_connections','record_id',row.record_id);});
  });
  matSupabaseSelectAll_('mat_activity_events').filter(function(row){return String(row.recipient_user_id||'')===uid;})
    .forEach(function(row){matSupabaseDelete_('mat_activity_events','event_id',row.event_id);});
  matSupabaseSelectAll_('mat_guest_deletion_audit').filter(function(row){return String(row.target_user_id||'')===uid;})
    .forEach(function(row){matSupabaseDelete_('mat_guest_deletion_audit','event_id',row.event_id);});
  matSupabaseSelectAll_('mat_admin_audit').filter(function(row){return String(row.actor_user_id||'')===uid||String(row.target_user_id||'')===uid;})
    .forEach(function(row){matSupabaseDelete_('mat_admin_audit','id',row.id);});
  matSupabaseDelete_('mat_user_state','user_id',uid);
  matSupabaseDelete_('mat_students','user_id',uid);
}

function matGetSiteLikesSnapshot_(visitorHash) {
  var rows=matSupabaseLogicalRows_('likes'),count=0,liked=false;
  rows.forEach(function(row){if(row.Liked===true||String(row.Liked).toLowerCase()==='true'){count++;if(visitorHash&&String(row.VisitorHash)===String(visitorHash))liked=true;}});
  return {success:true,count:count,liked:liked};
}
function matSiteLikesSnapshot_(visitorHash){return matGetSiteLikesSnapshot_(visitorHash);}
function matGetSiteLikes_(p){return matGetSiteLikesSnapshot_(matSiteLikeIdentityHash_(p||{}));}
function matSetSiteLike_(p) {
  p=p||{};if(typeof p.liked!=='boolean')throw new Error('Like state must be true or false.');
  var identity=matSiteLikeIdentityHash_(p),current=matSupabaseFindOne_('mat_site_likes','visitor_hash',identity);
  var legacy=!current?matSupabaseLegacyLogicalRows_('likes').find(function(row){return String(row.VisitorHash)===identity;}):null;
  if(p.liked||current||legacy){
    matSupabaseUpsert_('mat_site_likes',{visitor_hash:identity,liked:p.liked,
      created_at:(current&&current.created_at)||(legacy&&matSupabaseIso_(legacy.CreatedAt))||new Date().toISOString(),
      updated_at:new Date().toISOString()},'visitor_hash',false);
  }
  return matGetSiteLikesSnapshot_(identity);
}
function matPromoCountForLimit_(rows,userId,code,period,windowKey) {
  var hash=matSha256_(String(code||'').trim().toUpperCase());
  return (rows||[]).filter(function(row){
    if(String(row.UserID||'').trim()!==String(userId||'').trim())return false;
    var rowHash=String(row.CodeHash||'').trim();
    if(rowHash?rowHash!==hash:String(row.Code||'').trim().toUpperCase()!==String(code||'').trim().toUpperCase())return false;
    var date=row.RedeemedAt?new Date(row.RedeemedAt):null;
    if(date&&!isNaN(date.getTime()))return matPromoWindowKey_(period,date)===windowKey;
    return String(row.LimitPeriod||'UNLIMITED').toUpperCase()===period&&String(row.LimitWindow||'ALL')===windowKey;
  }).length;
}

function matSupabaseLegacyCounts_() {
  var profile=MAT_CONFIG.PROFILE_SPREADSHEET_ID,exam=matLegacyReadSheet_(MAT_CONFIG.EXAM_SPREADSHEET_ID,MAT_CONFIG.EXAM_TAB);
  return {
    students:matDriveReadObjects_(matGetStudentsSheet_()).length,
    examAttempts:exam.filter(function(row){return matIsExamRecord_(row);}).length,
    rewardEvents:exam.filter(function(row){return ['RP_EVENT','MONTHLY_START'].indexOf(String(row.RecordType||'').toUpperCase())>=0;}).length,
    activityEvents:exam.filter(function(row){return String(row.RecordType||'').toUpperCase()==='ACTIVITY';}).length,
    friends:matLegacyReadSheet_(profile,MAT_FRIENDS_TAB).length,
    siteLikes:matLegacyReadSheet_(profile,MAT_SITE_LIKES_TAB).length,
    promoRedemptions:matLegacyReadSheet_(profile,'PromoRedemptions').length,
    promoConfigs:matLegacyReadSheet_(profile,'PromoGlobalSettings').length,
    memberPromos:matLegacyReadSheet_(profile,'PromoMemberSettings').length,
    guestDeletionRequests:matLegacyReadSheet_(profile,'AdminGuestDeletionRequests').length,
    guestDeletionAudit:matLegacyReadSheet_(profile,'GuestDeletionAudit').length
  };
}
function MAT_supabaseMigrationPreview() {
  matSupabaseConfig_();
  var legacy=matSupabaseLegacyCounts_(),tables=['mat_user_state','mat_exam_attempts','mat_reward_ledger',
    'mat_activity_events','mat_friend_connections','mat_site_likes','mat_promo_redemptions',
    'mat_promo_configs','mat_member_promos','mat_guest_deletion_requests','mat_guest_deletion_audit','mat_pb_entries'];
  var current={};tables.forEach(function(table){current[table]=matSupabaseSelectAll_(table).length;});
  return {success:true,readOnly:true,legacyDriveRows:legacy,supabaseRows:current,
    migrationComplete:matSupabaseMigrationComplete_(),driveRowsDeleted:0,
    nextStep:'Run MAT_supabaseMigrateLegacyData() to copy missing rows and verify; this preview does not write or delete anything.'};
}
function matSupabaseMigrationBatch_(table,rows,conflict) {
  var count=0;
  for(var i=0;i<rows.length;i+=100)count+=matSupabaseUpsertBatch_(table,rows.slice(i,i+100),conflict,true).length;
  return count;
}
function matSupabaseAssertKeys_(table,column,keys) {
  var found=Object.create(null);
  matSupabaseSelectAll_(table).forEach(function(row){found[String(row[column]||'')]=true;});
  var missing=keys.filter(function(key){return key&&!found[String(key)];});
  if(missing.length)throw new Error('Migration verification failed for '+table+': '+missing.length+' keys missing; examples '+missing.slice(0,5).join(', '));
  return {expected:keys.length,verified:keys.length-missing.length,missing:0};
}
function MAT_supabaseMigrateLegacyData() {
  var lock=LockService.getScriptLock();lock.waitLock(30000);
  try{
    matSupabaseConfig_();
    if(matSupabaseMigrationComplete_())return {success:true,alreadyComplete:true,driveRowsDeleted:0};
    var profile=MAT_CONFIG.PROFILE_SPREADSHEET_ID;
    var students=matDriveReadObjects_(matGetStudentsSheet_());
    var legacyExam=matLegacyReadSheet_(MAT_CONFIG.EXAM_SPREADSHEET_ID,MAT_CONFIG.EXAM_TAB);
    var friends=matLegacyReadSheet_(profile,MAT_FRIENDS_TAB),likes=matLegacyReadSheet_(profile,MAT_SITE_LIKES_TAB);
    var redemptions=matLegacyReadSheet_(profile,'PromoRedemptions'),global=matLegacyReadSheet_(profile,'PromoGlobalSettings');
    var members=matLegacyReadSheet_(profile,'PromoMemberSettings'),requests=matLegacyReadSheet_(profile,'AdminGuestDeletionRequests');
    var audit=matLegacyReadSheet_(profile,'GuestDeletionAudit');
    var report={success:false,existingSupabaseRowsKept:true,driveRowsDeleted:0,inserted:{},verified:{}};

    var existingStates=matSupabaseSelectAll_('mat_user_state'),stateIds=Object.create(null);
    existingStates.forEach(function(row){stateIds[String(row.user_id||'')]=true;});
    var states=students.filter(function(row){return row.UserID&&!stateIds[String(row.UserID)];})
      .map(function(row){return matSupabaseStateFromLegacy_(row,null);});
    report.inserted.userState=matSupabaseMigrationBatch_('mat_user_state',states,'user_id');

    var pbRows=[];
    students.forEach(function(student){
      var entries=matSupabaseParseJson_(student.PBEntries,[]);
      if(!Array.isArray(entries))return;
      entries.forEach(function(entry,index){
        var amount=Number(entry.amount||entry.value||0);if(!(amount>0))return;
        var earned=Number(entry.earnedAt||entry.earned_at||Date.now());if(earned<1e12)earned*=1000;
        var due=Number(entry.convertsAt||entry.converts_at||(earned+2*60*60*1000));if(due<1e12)due*=1000;
        pbRows.push({user_id:String(student.UserID||''),
          source_event_key:'LEGACY-PB-'+String(student.UserID||'')+'-'+String(earned)+'-'+index,
          source_type:'EXAM',source_reference:'legacy-students-pb-entries',amount:amount,
          lifecycle_status:'PENDING_CONVERSION',earned_at:new Date(earned).toISOString(),
          converts_at:new Date(due).toISOString(),metadata:{migratedFrom:'Students.PBEntries'}});
      });
    });
    pbRows=pbRows.filter(function(row){return row.user_id;});
    report.inserted.pbEntries=matSupabaseMigrationBatch_('mat_pb_entries',pbRows,'source_event_key');

    var exams=[],rewardRows=[],activityRows=[];
    legacyExam.forEach(function(row){
      var type=String(row.RecordType||'').toUpperCase();
      if(matIsExamRecord_(row))exams.push(matSupabaseMapExamToDb_(row));
      else if(type==='RP_EVENT'||type==='MONTHLY_START')rewardRows.push(matSupabaseMapLedgerToDb_(row));
      else if(type==='ACTIVITY')activityRows.push(matSupabaseMapActivityToDb_(row));
    });
    report.inserted.examAttempts=matSupabaseMigrationBatch_('mat_exam_attempts',exams,'attempt_id');
    report.inserted.rewardEvents=matSupabaseMigrationBatch_('mat_reward_ledger',rewardRows,'event_key');
    report.inserted.activityEvents=matSupabaseMigrationBatch_('mat_activity_events',activityRows,'event_id');
    report.inserted.friends=matSupabaseMigrationBatch_('mat_friend_connections',friends.filter(function(row){return row.RecordID;}).map(matSupabaseMapFriendToDb_),'record_id');

    var likeRows=likes.map(function(row){return {
      visitor_hash:String(row.VisitorHash||''),liked:matSupabaseBool_(row.Liked),
      created_at:matSupabaseIso_(row.CreatedAt)||new Date().toISOString(),
      updated_at:matSupabaseIso_(row.UpdatedAt)||new Date().toISOString()
    };}).filter(function(row){return row.visitor_hash;});
    report.inserted.siteLikes=matSupabaseMigrationBatch_('mat_site_likes',likeRows,'visitor_hash');
    report.inserted.promoRedemptions=matSupabaseMigrationBatch_('mat_promo_redemptions',redemptions.map(matSupabaseMapRedemptionToDb_),'redemption_key');
    report.inserted.promoConfigs=matSupabaseMigrationBatch_('mat_promo_configs',global.map(matSupabaseMapPromoGlobalToDb_),'config_key');

    var present=Object.create(null);
    matSupabaseSelectAll_('mat_member_promos').forEach(function(row){present[String(row.user_id||'')+':'+String(row.promo_kind||'MEMBER').toUpperCase()]=true;});
    report.inserted.memberPromos=0;
    members.forEach(function(row){
      if(!row.UserID)return;
      var admin=!!String(row.AdminCode||'').trim()||(row.AdminRewardPB!==''&&row.AdminRewardPB!=null)||
        (row.AdminLimitCount!==''&&row.AdminLimitCount!=null)||!!String(row.AdminLimitPeriod||'').trim()||
        (row.AdminEnabled!==''&&row.AdminEnabled!=null);
      row._promoKind=admin?'ADMIN':'MEMBER';
      var id=String(row.UserID)+':'+row._promoKind;
      if(present[id])return;
      var record=matSupabaseMapPromoMemberToDb_(row);
      matSupabaseUpsert_('mat_member_promos',record,null,false);
      present[id]=true;report.inserted.memberPromos++;
    });
    report.inserted.guestDeletionRequests=matSupabaseMigrationBatch_('mat_guest_deletion_requests',requests.filter(function(row){return row.RequestID;}).map(matSupabaseMapGuestRequestToDb_),'request_id');
    report.inserted.guestDeletionAudit=matSupabaseMigrationBatch_('mat_guest_deletion_audit',audit.filter(function(row){return row.EventID;}).map(matSupabaseMapGuestAuditToDb_),'event_id');

    report.verified.userState=matSupabaseAssertKeys_('mat_user_state','user_id',students.map(function(row){return String(row.UserID||'');}).filter(Boolean));
    report.verified.pbEntries=matSupabaseAssertKeys_('mat_pb_entries','source_event_key',pbRows.map(function(row){return row.source_event_key;}));
    report.verified.examAttempts=matSupabaseAssertKeys_('mat_exam_attempts','attempt_id',exams.map(function(row){return row.attempt_id;}));
    report.verified.rewardEvents=matSupabaseAssertKeys_('mat_reward_ledger','event_key',rewardRows.map(function(row){return row.event_key;}));
    report.verified.activityEvents=matSupabaseAssertKeys_('mat_activity_events','event_id',activityRows.map(function(row){return row.event_id;}));
    report.verified.friends=matSupabaseAssertKeys_('mat_friend_connections','record_id',friends.map(function(row){return String(row.RecordID||'');}).filter(Boolean));
    report.verified.siteLikes=matSupabaseAssertKeys_('mat_site_likes','visitor_hash',likeRows.map(function(row){return row.visitor_hash;}));
    report.verified.promoRedemptions=matSupabaseAssertKeys_('mat_promo_redemptions','redemption_key',redemptions.map(matSupabaseMapRedemptionToDb_).map(function(row){return row.redemption_key;}));
    report.verified.promoConfigs=matSupabaseAssertKeys_('mat_promo_configs','config_key',global.map(function(row){return String(row.Key||'GLOBAL');}));
    report.verified.guestDeletionRequests=matSupabaseAssertKeys_('mat_guest_deletion_requests','request_id',requests.map(function(row){return String(row.RequestID||'');}).filter(Boolean));
    report.verified.guestDeletionAudit=matSupabaseAssertKeys_('mat_guest_deletion_audit','event_id',audit.map(function(row){return String(row.EventID||'');}).filter(Boolean));
    var memberKeys=members.filter(function(row){return row.UserID;}).map(function(row){
      var admin=!!String(row.AdminCode||'').trim()||(row.AdminRewardPB!==''&&row.AdminRewardPB!=null)||
        (row.AdminLimitCount!==''&&row.AdminLimitCount!=null)||!!String(row.AdminLimitPeriod||'').trim()||
        (row.AdminEnabled!==''&&row.AdminEnabled!=null);
      return String(row.UserID)+':'+(admin?'ADMIN':'MEMBER');
    });
    var memberPresent=Object.create(null);
    matSupabaseSelectAll_('mat_member_promos').forEach(function(row){memberPresent[String(row.user_id||'')+':'+String(row.promo_kind||'MEMBER').toUpperCase()]=true;});
    var missingMember=memberKeys.filter(function(key){return !memberPresent[key];});
    if(missingMember.length)throw new Error('Promo member migration verification failed: '+missingMember.length+' entries missing.');

    // Completion marker is set only after all source keys pass verification.
    var marker={state_key:'mat_storage_migration_v1',state_value:{
      completed:true,completed_at:new Date().toISOString(),source:'Google Drive legacy operational sheets',
      version:'2026.12.19.3',drive_rows_deleted:0,inserted:report.inserted,verified:report.verified
    },updated_at:new Date().toISOString(),updated_by:'Apps Script migration'};
    matSupabaseUpsert_('mat_system_state',marker,'state_key',false);
    delete MAT_SUPABASE_CACHE_.mat_system_state;
    report.success=true;report.migrationComplete=true;
    report.message='Legacy operational rows copied and verified. No Drive rows were deleted.';
    return report;
  }finally{lock.releaseLock();}
}

/** Optional read-only diagnostic after migration or deploy. */
function MAT_supabaseStorageHealth() {
  var preview=MAT_supabaseMigrationPreview();
  var required=['mat_user_state','mat_exam_attempts','mat_reward_ledger','mat_activity_events',
    'mat_friend_connections','mat_site_likes','mat_promo_redemptions','mat_promo_configs',
    'mat_member_promos','mat_guest_deletion_requests','mat_guest_deletion_audit'];
  var missing=required.filter(function(table){return !Object.prototype.hasOwnProperty.call(preview.supabaseRows,table);});
  return {success:!missing.length,apiVersion:MAT_API_VERSION,migrationComplete:preview.migrationComplete,
    requiredTables:required.length,missingTables:missing,driveOperationalDataDeleted:0,
    storage:{students:'Google Drive Students profile/identity only',operational:'Supabase'}};
}


/* Keep monthly activity cleanup on the same Supabase credential/config path. */
function matSupabaseRpc_(name,args) {
  return matSupabaseRequest_('post','rpc/'+name,'',args||{},'return=representation');
}
function cleanupMonthlyActivityLogs() {
  var deleted=matSupabaseRpc_('mat_cleanup_monthly_activity_events',{});
  if(Array.isArray(deleted))deleted=deleted.length?deleted[0]:0;
  if(deleted&&typeof deleted==='object')deleted=deleted.mat_cleanup_monthly_activity_events||deleted.result||0;
  return {
    success:true,storage:'Supabase',deletedActivityEvents:Number(deleted||0),
    legacySheetRowsDeleted:0,preservedPendingEvents:true,preservedUserAndExamData:true
  };
}
