/**
 * LEGACY, DISABLED BY DEFAULT: one-time historical Drive -> Supabase import.
 *
 * Supabase is now the website's authoritative source. Do not use this as a
 * recurring sync. It can only run after MAT_DRIVE_TO_SUPABASE_IMPORT_ENABLED=YES
 * is explicitly set for a separately reviewed historical import.
 * The new owner-facing mirror is Supabase_Drive_Mirror.gs (Supabase -> Drive).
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
  STUDENTS_SHEET: 'Students',
  ADMINS_SHEET: 'PromoAdmins',
  PREMIUM_SHEET: 'PremiumNameAccess',
  PROFILE_BATCH_SIZE: 100
});

function MAT_driveSyncPreview() {
  const ss = MAT_driveSyncOpenSpreadsheet_();
  const students = MAT_driveSyncReadSheet_(ss, MAT_DRIVE_SYNC_CONFIG.STUDENTS_SHEET, [
    'UserID','Name','AccountType','Email','College','Batch','Avatar',
    'Bio','Address','ShowBio','ShowAddress','ProfileNote','ProfileNoteExpiresAt',
    'Interests','ProfileStatus','ProfileStatusExpiresAt','ShowStudySummary','ShowGoldName'
  ]);
  const admins = MAT_driveSyncReadSheet_(ss, MAT_DRIVE_SYNC_CONFIG.ADMINS_SHEET,
    ['Email','Role','Status','AddedAt','AddedBy','SuspendedUntil','UpdatedAt','UpdatedBy']);
  const premium = MAT_driveSyncReadSheet_(ss, MAT_DRIVE_SYNC_CONFIG.PREMIUM_SHEET,
    ['UserID','Email','Name','Status','GrantedAt','GrantedBy','UpdatedAt','UpdatedBy']);

  // Validate the same transformations used by the write path before reporting readiness.
  // This catches invalid enum values and malformed dates without making any network calls.
  const studentValidationErrors = MAT_driveSyncValidateRows_(students.rows, 'UserID', function(r) {
    const profile = MAT_driveSyncProfile_(r);
    if (!['REGISTERED','GUEST'].includes(profile.account_type)) throw new Error('Invalid AccountType.');
  });
  const adminValidationErrors = MAT_driveSyncValidateRows_(admins.rows, 'Email', MAT_driveSyncAdmin_);
  const premiumValidationErrors = MAT_driveSyncValidateRows_(premium.rows, 'UserID', MAT_driveSyncPremium_);
  const invalidStudents = studentValidationErrors.length;
  const invalidAdmins = adminValidationErrors.length;
  const invalidPremium = premiumValidationErrors.length;
  const duplicateStudentIds = MAT_driveSyncDuplicateKeys_(students.rows, function(r) {
    return String(r.UserID || '').trim();
  });
  const duplicateAdminEmails = MAT_driveSyncDuplicateKeys_(admins.rows, function(r) {
    return String(r.Email || '').trim().toLowerCase();
  });
  const duplicatePremiumIds = MAT_driveSyncDuplicateKeys_(premium.rows, function(r) {
    return String(r.UserID || '').trim();
  });
  const props = PropertiesService.getScriptProperties();
  const syncUrl = String(props.getProperty('MAT_DRIVE_SUPABASE_URL') || '').trim().replace(/\/$/, '');
  const serviceKey = String(props.getProperty('MAT_DRIVE_SUPABASE_SERVICE_ROLE_KEY') || '').trim();
  const rootEmail = String(props.getProperty('MAT_SUPER_ADMIN_EMAIL') || '').trim();
  const configurationIssues = [];
  if (!/^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(syncUrl)) configurationIssues.push('MAT_DRIVE_SUPABASE_URL is missing or invalid.');
  if (serviceKey.length < 40) configurationIssues.push('MAT_DRIVE_SUPABASE_SERVICE_ROLE_KEY is missing or invalid (value is never displayed).');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rootEmail)) configurationIssues.push('MAT_SUPER_ADMIN_EMAIL is missing or invalid.');
  const warnings = [];
  const importEnabled = String(props.getProperty('MAT_DRIVE_TO_SUPABASE_IMPORT_ENABLED') || '') === 'YES';
  if (!importEnabled) warnings.push('Legacy Drive -> Supabase import is disabled by default; enable only for a separately approved historical import.');
  const emptyAdminsConfirmed = String(props.getProperty('MAT_DRIVE_CONFIRM_EMPTY_ADMINS_SYNC') || '') === 'YES';
  const emptyPremiumConfirmed = String(props.getProperty('MAT_DRIVE_CONFIRM_EMPTY_PREMIUM_SYNC') || '') === 'YES';
  if (configurationIssues.length) warnings.push('Sync configuration is incomplete. Review configurationIssues before running Sync.');
  if (!students.rows.length) warnings.push('Students sheet is empty; sync is blocked.');
  if (invalidStudents || invalidAdmins || invalidPremium) {
    warnings.push('Invalid rows were found. Review validationErrors and correct the listed source rows before syncing.');
  }
  if (duplicateStudentIds.length) warnings.push('Duplicate Students UserID values found; sync is blocked.');
  if (duplicateAdminEmails.length) warnings.push('Repeated PromoAdmins emails will be collapsed using the latest sheet row.');
  if (duplicatePremiumIds.length) warnings.push('Repeated PremiumNameAccess UserIDs will be collapsed using the latest sheet row.');
  if (!admins.rows.length && !emptyAdminsConfirmed) warnings.push('PromoAdmins is empty; set MAT_DRIVE_CONFIRM_EMPTY_ADMINS_SYNC=YES only if revoking all non-root admin access is intentional.');
  if (!premium.rows.length && !emptyPremiumConfirmed) warnings.push('PremiumNameAccess is empty; set MAT_DRIVE_CONFIRM_EMPTY_PREMIUM_SYNC=YES only if revoking all Premium Name access is intentional.');
  const readyToSync = importEnabled && configurationIssues.length === 0 &&
    students.rows.length > 0 &&
    !invalidStudents && !invalidAdmins && !invalidPremium &&
    !duplicateStudentIds.length &&
    (MAT_driveSyncLatestBy_(admins.rows, function(r) { return String(r.Email || '').trim().toLowerCase(); }).length > 0 || emptyAdminsConfirmed) &&
    (premium.rows.length > 0 || emptyPremiumConfirmed);

  return {
    success: true, readOnly: true, readyToSync: readyToSync, spreadsheetId: ss.getId(),
    counts: { students: students.rows.length, promoAdmins: admins.rows.length, premiumNameAccess: premium.rows.length },
    configuration: { ready: configurationIssues.length === 0, issues: configurationIssues },
    invalidRows: { students: invalidStudents, promoAdmins: invalidAdmins, premiumNameAccess: invalidPremium },
    validationErrors: {
      students: studentValidationErrors,
      promoAdmins: adminValidationErrors,
      premiumNameAccess: premiumValidationErrors
    },
    duplicateKeys: { studentUserIds: duplicateStudentIds, promoAdminEmails: duplicateAdminEmails, premiumUserIds: duplicatePremiumIds },
    confirmations: { emptyAdminsConfirmed: emptyAdminsConfirmed, emptyPremiumConfirmed: emptyPremiumConfirmed },
    legacyImportEnabled: importEnabled,
    warnings: warnings,
    writesPerformed: 0,
    nextStep: readyToSync
      ? 'Preview passed. Run MAT_driveSyncNow() to sync.'
      : 'Resolve every warning and validation issue before running MAT_driveSyncNow().'
  };
}

function MAT_driveSyncNow() {
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const props = PropertiesService.getScriptProperties();
    const baseUrl = String(props.getProperty('MAT_DRIVE_SUPABASE_URL') || '').trim().replace(/\/$/, '');
    const serviceKey = String(props.getProperty('MAT_DRIVE_SUPABASE_SERVICE_ROLE_KEY') || '').trim();
    if (String(props.getProperty('MAT_DRIVE_TO_SUPABASE_IMPORT_ENABLED') || '') !== 'YES') {
      throw new Error('Legacy Drive -> Supabase import is disabled. Supabase is authoritative; enable only for a separately approved historical import.');
    }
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

    const duplicateStudentIds = MAT_driveSyncDuplicateKeys_(students, function(r) {
      return String(r.UserID || '').trim();
    });
    const duplicateAdminEmails = MAT_driveSyncDuplicateKeys_(admins, function(r) {
      return String(r.Email || '').trim().toLowerCase();
    });
    const duplicatePremiumIds = MAT_driveSyncDuplicateKeys_(premium, function(r) {
      return String(r.UserID || '').trim();
    });
    if (duplicateStudentIds.length) throw new Error('Duplicate Students UserID values found: ' + duplicateStudentIds.slice(0, 10).join(', ') + '. No sync was started.');
    // PromoAdmins and PremiumNameAccess may contain historical repeated keys;
    // MAT_driveSyncLatestBy_ intentionally keeps the latest row for each key.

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
    if (!adminSnapshot.length && String(props.getProperty('MAT_DRIVE_CONFIRM_EMPTY_ADMINS_SYNC') || '') !== 'YES') {
      throw new Error('PromoAdmins is empty. Set MAT_DRIVE_CONFIRM_EMPTY_ADMINS_SYNC=YES only if all non-root admin access should be revoked. No data was synced.');
    }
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


/**
 * Read-only post-sync reconciliation for the three Drive-managed snapshots.
 *
 * Compares current canonical Drive rows with Supabase. It never writes,
 * repairs, revokes, or deletes anything. The report contains row numbers and
 * counts only; it does not print student IDs, names, emails, or secret values.
 */
function MAT_driveSyncVerify() {
  const props = PropertiesService.getScriptProperties();
  const baseUrl = String(props.getProperty('MAT_DRIVE_SUPABASE_URL') || '').trim().replace(/\/$/, '');
  const serviceKey = String(props.getProperty('MAT_DRIVE_SUPABASE_SERVICE_ROLE_KEY') || '').trim();
  if (!/^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(baseUrl)) {
    throw new Error('Set a valid MAT_DRIVE_SUPABASE_URL in Script Properties.');
  }
  if (serviceKey.length < 40) {
    throw new Error('Set MAT_DRIVE_SUPABASE_SERVICE_ROLE_KEY in Script Properties. The key value is never displayed.');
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

  const duplicateStudentIds = MAT_driveSyncDuplicateKeys_(students, function(r) { return String(r.UserID || '').trim(); });
  if (duplicateStudentIds.length) throw new Error('Cannot verify: duplicate Students UserID values exist. Fix the source first.');
  const invalidStudents = MAT_driveSyncValidateRows_(students, 'UserID', function(r) {
    const profile = MAT_driveSyncProfile_(r);
    if (!['REGISTERED','GUEST'].includes(profile.account_type)) throw new Error('Invalid AccountType.');
  });
  const invalidAdmins = MAT_driveSyncValidateRows_(admins, 'Email', MAT_driveSyncAdmin_);
  const invalidPremium = MAT_driveSyncValidateRows_(premium, 'UserID', MAT_driveSyncPremium_);
  if (invalidStudents.length || invalidAdmins.length || invalidPremium.length) {
    throw new Error('Cannot verify an invalid Drive snapshot. Correct source rows first; run MAT_driveSyncPreview() for row-level details.');
  }

  const expectedProfiles = students.map(MAT_driveSyncProfile_);
  const expectedAdmins = MAT_driveSyncLatestBy_(admins, function(r) {
    return String(r.Email || '').trim().toLowerCase();
  }).map(MAT_driveSyncAdmin_);
  const expectedPremium = MAT_driveSyncLatestBy_(premium, function(r) {
    return String(r.UserID || '').trim();
  }).map(MAT_driveSyncPremium_);

  const rootEmail = String(props.getProperty('MAT_SUPER_ADMIN_EMAIL') || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rootEmail)) {
    throw new Error('Set a valid MAT_SUPER_ADMIN_EMAIL before verification.');
  }
  const adminByEmail = Object.create(null);
  expectedAdmins.forEach(function(row) { adminByEmail[row.email] = row; });
  adminByEmail[rootEmail] = { email: rootEmail, role: 'SUPER_ADMIN', status: 'ACTIVE' };
  const expectedAdminRows = Object.keys(adminByEmail).map(function(key) { return adminByEmail[key]; });

  const targetProfiles = MAT_driveSyncReadRestRows_(baseUrl, serviceKey, 'mat_students',
    'user_id,account_type,email,name,college,batch,avatar,public_profile', 'user_id');
  const targetAdmins = MAT_driveSyncReadRestRows_(baseUrl, serviceKey, 'mat_admin_members',
    'email,role,status,added_at,added_by,suspended_until', 'email');
  const targetPremium = MAT_driveSyncReadRestRows_(baseUrl, serviceKey, 'mat_premium_name_access',
    'user_id,email,name_snapshot,status,granted_at,granted_by', 'user_id');

  const profileRows = MAT_driveSyncCompareRows_(expectedProfiles, targetProfiles, 'user_id', function(expected, actual) {
    const fields = ['account_type','email','name','college','batch','avatar'];
    for (let i = 0; i < fields.length; i += 1) {
      const field = fields[i];
      if (!MAT_driveSyncSameValue_(expected[field], actual[field])) return false;
    }
    const expectedProfile = expected.public_profile || {};
    const actualProfile = actual.public_profile || {};
    return Object.keys(expectedProfile).every(function(key) {
      if (key === 'noteExpiresAt' || key === 'statusExpiresAt') {
        return MAT_driveSyncSameTimestamp_(expectedProfile[key], actualProfile[key]);
      }
      return MAT_driveSyncSameValue_(expectedProfile[key], actualProfile[key]);
    });
  }, function(row) { return Number(row._rowNumber || 0); });

  const adminRows = MAT_driveSyncCompareRows_(expectedAdminRows, targetAdmins, 'email', function(expected, actual) {
    return expected.role === String(actual.role || '').toUpperCase() &&
      expected.status === String(actual.status || '').toUpperCase() &&
      MAT_driveSyncSameValue_(expected.added_by, actual.added_by) &&
      MAT_driveSyncSameValue_(expected.suspended_until, actual.suspended_until) &&
      (!expected.added_at || MAT_driveSyncSameTimestamp_(expected.added_at, actual.added_at));
  }, function() { return null; }, function(actual) {
    return String(actual.status || '').toUpperCase() === 'REMOVED';
  });

  const premiumRows = MAT_driveSyncCompareRows_(expectedPremium, targetPremium, 'user_id', function(expected, actual) {
    return expected.status === String(actual.status || '').toUpperCase() &&
      MAT_driveSyncSameValue_(expected.email, actual.email) &&
      MAT_driveSyncSameValue_(expected.name, actual.name_snapshot) &&
      MAT_driveSyncSameValue_(expected.granted_by, actual.granted_by) &&
      (!expected.granted_at || MAT_driveSyncSameTimestamp_(expected.granted_at, actual.granted_at));
  }, function(row) { return Number(row._rowNumber || 0); }, function(actual) {
    return String(actual.status || '').toUpperCase() === 'REVOKED';
  });

  const profileSourceRowsById = Object.create(null);
  students.forEach(function(row) { profileSourceRowsById[String(row.UserID || '').trim()] = Number(row._rowNumber || 0); });
  const premiumSourceRowsById = Object.create(null);
  MAT_driveSyncLatestBy_(premium, function(r) { return String(r.UserID || '').trim(); })
    .forEach(function(row) { premiumSourceRowsById[String(row.UserID || '').trim()] = Number(row._rowNumber || 0); });
  const adminSourceRowsByEmail = Object.create(null);
  MAT_driveSyncLatestBy_(admins, function(r) { return String(r.Email || '').trim().toLowerCase(); })
    .forEach(function(row) { adminSourceRowsByEmail[String(row.Email || '').trim().toLowerCase()] = Number(row._rowNumber || 0); });

  const profileMissingRows = profileRows.missingKeys.map(function(key) { return profileSourceRowsById[key]; }).filter(Boolean);
  const premiumMissingRows = premiumRows.missingKeys.map(function(key) { return premiumSourceRowsById[key]; }).filter(Boolean);
  const adminMissingRows = adminRows.missingKeys.map(function(key) { return adminSourceRowsByEmail[key]; }).filter(Boolean);
  const mismatchProfileRows = profileRows.mismatchedKeys.map(function(key) { return profileSourceRowsById[key]; }).filter(Boolean);
  const mismatchPremiumRows = premiumRows.mismatchedKeys.map(function(key) { return premiumSourceRowsById[key]; }).filter(Boolean);
  const mismatchAdminRows = adminRows.mismatchedKeys.map(function(key) { return adminSourceRowsByEmail[key]; }).filter(Boolean);

  const issues = profileRows.missingKeys.length + profileRows.mismatchedKeys.length + profileRows.targetOnlyCount +
    adminRows.missingKeys.length + adminRows.mismatchedKeys.length + adminRows.targetOnlyUnexpectedCount +
    premiumRows.missingKeys.length + premiumRows.mismatchedKeys.length + premiumRows.targetOnlyUnexpectedCount;

  return {
    success: true,
    verified: issues === 0,
    readOnly: true,
    writesPerformed: 0,
    deletionsPerformed: 0,
    verifiedAt: new Date().toISOString(),
    source: 'Google Drive',
    counts: {
      students: { source: expectedProfiles.length, target: targetProfiles.length },
      promoAdmins: { source: expectedAdminRows.length, target: targetAdmins.length },
      premiumNameAccess: { source: expectedPremium.length, target: targetPremium.length }
    },
    missingInSupabase: {
      students: profileRows.missingKeys.length,
      promoAdmins: adminRows.missingKeys.length,
      premiumNameAccess: premiumRows.missingKeys.length
    },
    mismatchedInSupabase: {
      students: profileRows.mismatchedKeys.length,
      promoAdmins: adminRows.mismatchedKeys.length,
      premiumNameAccess: premiumRows.mismatchedKeys.length
    },
    sourceRowsToReview: {
      missingStudents: profileMissingRows,
      mismatchedStudents: mismatchProfileRows,
      missingPromoAdmins: adminMissingRows,
      mismatchedPromoAdmins: mismatchAdminRows,
      missingPremiumNameAccess: premiumMissingRows,
      mismatchedPremiumNameAccess: mismatchPremiumRows
    },
    targetOnlyRows: {
      students: profileRows.targetOnlyCount,
      promoAdmins: adminRows.targetOnlyCount,
      premiumNameAccess: premiumRows.targetOnlyCount
    },
    unexpectedActiveTargetRows: {
      promoAdmins: adminRows.targetOnlyUnexpectedCount,
      premiumNameAccess: premiumRows.targetOnlyUnexpectedCount
    },
    warnings: [
      profileRows.targetOnlyCount ? 'Supabase contains profile rows not present in the current Students sheet. They were not deleted; review them manually.' : null,
      adminRows.targetOnlyUnexpectedCount ? 'Supabase contains admin mirror rows not present in Drive that are not marked REMOVED.' : null,
      premiumRows.targetOnlyUnexpectedCount ? 'Supabase contains premium mirror rows not present in Drive that are not marked REVOKED.' : null
    ].filter(Boolean),
    note: 'This compares the current sheet snapshot with current Supabase rows. It does not repair differences or modify any records.'
  };
}

function MAT_driveSyncReadRestRows_(baseUrl, serviceKey, table, select, orderField) {
  const pageSize = 1000;
  const maxRows = 50000;
  const rows = [];
  for (let offset = 0; offset < maxRows; offset += pageSize) {
    const query = '?select=' + encodeURIComponent(select) + '&order=' + encodeURIComponent(orderField + '.asc');
    const response = UrlFetchApp.fetch(baseUrl + '/rest/v1/' + table + query, {
      method: 'get',
      headers: {
        apikey: serviceKey,
        Authorization: 'Bearer ' + serviceKey,
        Accept: 'application/json',
        'Range-Unit': 'items',
        Range: offset + '-' + (offset + pageSize - 1)
      },
      muteHttpExceptions: true
    });
    const code = response.getResponseCode();
    const body = response.getContentText();
    if (code < 200 || code >= 300) {
      throw new Error('Supabase verification read failed for ' + table + ' (' + code + '): ' + body.slice(0, 500));
    }
    let page;
    try { page = body ? JSON.parse(body) : []; } catch (error) {
      throw new Error('Supabase verification returned invalid JSON for ' + table + '.');
    }
    if (!Array.isArray(page)) throw new Error('Supabase verification returned an unexpected response for ' + table + '.');
    rows.push.apply(rows, page);
    if (page.length < pageSize) return rows;
  }
  throw new Error('Supabase verification exceeded the safe 50,000-row limit for ' + table + '.');
}

function MAT_driveSyncCompareRows_(expectedRows, actualRows, keyField, compare, rowNumber, targetOnlyIsValid) {
  const actualByKey = Object.create(null);
  actualRows.forEach(function(row) { actualByKey[String(row[keyField] || '').trim()] = row; });
  const expectedKeys = Object.create(null);
  const missingKeys = [];
  const mismatchedKeys = [];
  expectedRows.forEach(function(row) {
    const key = String(row[keyField] || '').trim();
    expectedKeys[key] = true;
    const actual = actualByKey[key];
    if (!actual) missingKeys.push(key);
    else if (!compare(row, actual)) mismatchedKeys.push(key);
  });
  const targetOnlyKeys = Object.keys(actualByKey).filter(function(key) { return !expectedKeys[key]; });
  const targetOnlyUnexpectedCount = targetOnlyIsValid
    ? targetOnlyKeys.filter(function(key) { return !targetOnlyIsValid(actualByKey[key]); }).length
    : 0;
  return {
    missingKeys: missingKeys,
    mismatchedKeys: mismatchedKeys,
    targetOnlyCount: targetOnlyKeys.length,
    targetOnlyUnexpectedCount: targetOnlyUnexpectedCount
  };
}

function MAT_driveSyncSameTimestamp_(expected, actual) {
  if (expected === null || expected === undefined || expected === '') {
    return actual === null || actual === undefined || actual === '';
  }
  const expectedTime = new Date(expected).getTime();
  const actualTime = new Date(actual).getTime();
  return !isNaN(expectedTime) && !isNaN(actualTime) && expectedTime === actualTime;
}

function MAT_driveSyncCanonicalJson_(value) {
  if (Array.isArray(value)) return value.map(MAT_driveSyncCanonicalJson_);
  if (value && typeof value === 'object') {
    const result = {};
    Object.keys(value).sort().forEach(function(key) { result[key] = MAT_driveSyncCanonicalJson_(value[key]); });
    return result;
  }
  return value;
}

function MAT_driveSyncSameValue_(expected, actual) {
  if (expected === null || expected === undefined || expected === '') {
    return actual === null || actual === undefined || actual === '';
  }
  if (expected && typeof expected === 'object') {
    return JSON.stringify(MAT_driveSyncCanonicalJson_(expected)) ===
      JSON.stringify(MAT_driveSyncCanonicalJson_(actual === null || actual === undefined ? (Array.isArray(expected) ? [] : {}) : actual));
  }
  return String(expected) === String(actual);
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

function MAT_driveSyncValidateRows_(rows, keyField, mapper) {
  return rows.map(function(row, index) {
    try {
      if (!String(row[keyField] || '').trim()) throw new Error('Missing ' + keyField + '.');
      mapper(row);
      return null;
    } catch (error) {
      return {
        rowNumber: Number(row._rowNumber || index + 2),
        reason: error && error.message ? String(error.message) : 'Invalid row.'
      };
    }
  }).filter(function(result) { return result !== null; });
}

function MAT_driveSyncDuplicateKeys_(rows, keyFn) {
  const seen = Object.create(null);
  const duplicates = Object.create(null);
  rows.forEach(function(row) {
    const key = String(keyFn(row) || '').trim();
    if (!key) return;
    if (seen[key]) duplicates[key] = true;
    seen[key] = true;
  });
  return Object.keys(duplicates);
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

/**
 * Read-only diagnostic for Drive -> Supabase setup.
 *
 * Run MAT_driveSyncDiagnostics() when Preview/Sync reports an error.
 * It prints the selected workbook, configured property status (never values
 * or secrets), available tab names, near-matches, and required-header checks.
 * It performs no writes and does not call Supabase/UrlFetch.
 */
function MAT_driveSyncDiagnostics() {
  const startedAt = new Date();
  const props = PropertiesService.getScriptProperties();
  const configuredId = String(props.getProperty('MAT_DRIVE_PROFILE_SPREADSHEET_ID') || '').trim();
  const spreadsheetId = configuredId || MAT_DRIVE_SYNC_CONFIG.DEFAULT_SPREADSHEET_ID;
  const report = {
    diagnostic: 'MAT Drive Sync Diagnostics',
    checkedAt: startedAt.toISOString(),
    readOnly: true,
    externalRequests: 0,
    properties: {
      MAT_DRIVE_PROFILE_SPREADSHEET_ID: configuredId ? 'SET (override)' : 'NOT SET (using code default)',
      MAT_DRIVE_SUPABASE_URL: props.getProperty('MAT_DRIVE_SUPABASE_URL') ? 'SET' : 'MISSING',
      MAT_DRIVE_SUPABASE_SERVICE_ROLE_KEY: props.getProperty('MAT_DRIVE_SUPABASE_SERVICE_ROLE_KEY') ? 'SET (value hidden)' : 'MISSING',
      MAT_SUPER_ADMIN_EMAIL: props.getProperty('MAT_SUPER_ADMIN_EMAIL') ? 'SET (value hidden)' : 'MISSING'
    },
    spreadsheet: { id: spreadsheetId, opened: false, name: null, url: null },
    sheets: [],
    checks: [],
    errors: [],
    warnings: [],
    nextAction: ''
  };

  try {
    if (!spreadsheetId) throw new Error('Spreadsheet ID is blank. Set MAT_DRIVE_PROFILE_SPREADSHEET_ID.');
    const ss = SpreadsheetApp.openById(spreadsheetId);
    report.spreadsheet.opened = true;
    report.spreadsheet.name = ss.getName();
    report.spreadsheet.url = ss.getUrl();

    const allSheets = ss.getSheets();
    const names = allSheets.map(function(sheet) { return sheet.getName(); });
    report.sheets = allSheets.map(function(sheet) {
      return {
        name: sheet.getName(),
        rows: sheet.getLastRow(),
        columns: sheet.getLastColumn(),
        hidden: sheet.isSheetHidden()
      };
    });

    const required = [
      { name: MAT_DRIVE_SYNC_CONFIG.STUDENTS_SHEET, headers: [
        'UserID','Name','AccountType','Email','College','Batch','Avatar',
        'Bio','Address','ShowBio','ShowAddress','ProfileNote','ProfileNoteExpiresAt',
        'Interests','ProfileStatus','ProfileStatusExpiresAt','ShowStudySummary','ShowGoldName'
      ] },
      { name: MAT_DRIVE_SYNC_CONFIG.ADMINS_SHEET, headers:
        ['Email','Role','Status','AddedAt','AddedBy','SuspendedUntil','UpdatedAt','UpdatedBy'] },
      { name: MAT_DRIVE_SYNC_CONFIG.PREMIUM_SHEET, headers:
        ['UserID','Email','Name','Status','GrantedAt','GrantedBy','UpdatedAt','UpdatedBy'] }
    ];

    required.forEach(function(item) {
      const exact = ss.getSheetByName(item.name);
      const normalized = names.find(function(n) {
        return String(n).trim().toLowerCase() === item.name.toLowerCase();
      });
      if (!exact) {
        const message = 'Required tab "' + item.name + '" was not found.';
        const detail = normalized
          ? 'A tab named "' + normalized + '" exists but has different spacing/capitalization.'
          : 'Available tabs: ' + (names.length ? names.join(' | ') : '(none)');
        report.checks.push({ item: item.name, status: 'FAIL', detail: detail });
        report.errors.push(message + ' ' + detail);
        return;
      }
      const lastRow = exact.getLastRow();
      const lastColumn = exact.getLastColumn();
      if (lastRow < 1 || lastColumn < 1) {
        report.checks.push({ item: item.name, status: 'FAIL', detail: 'Tab is empty; header row is missing.' });
        report.errors.push('Tab "' + item.name + '" has no header row.');
        return;
      }
      const headers = exact.getRange(1, 1, 1, lastColumn).getDisplayValues()[0]
        .map(function(v) { return String(v || '').trim(); });
      const missing = item.headers.filter(function(h) { return headers.indexOf(h) < 0; });
      if (missing.length) {
        report.checks.push({ item: item.name, status: 'FAIL', detail: 'Missing headers: ' + missing.join(', ') });
        report.errors.push('Tab "' + item.name + '" is missing required columns: ' + missing.join(', '));
      } else {
        report.checks.push({ item: item.name, status: 'PASS', detail: 'Required headers found; data rows=' + Math.max(0, lastRow - 1) });
      }
    });

    if (report.properties.MAT_DRIVE_SUPABASE_URL === 'MISSING') {
      report.warnings.push('MAT_DRIVE_SUPABASE_URL is missing. Preview can still inspect Drive, but Sync cannot run.');
    }
    if (report.properties.MAT_DRIVE_SUPABASE_SERVICE_ROLE_KEY === 'MISSING') {
      report.warnings.push('MAT_DRIVE_SUPABASE_SERVICE_ROLE_KEY is missing. Sync cannot run.');
    }
    if (report.properties.MAT_SUPER_ADMIN_EMAIL === 'MISSING') {
      report.warnings.push('MAT_SUPER_ADMIN_EMAIL is missing. Sync cannot run.');
    }
  } catch (error) {
    const message = error && error.message ? error.message : String(error);
    report.errors.push(message);
    if (/permission|access|not found|does not exist|invalid argument/i.test(message)) {
      report.warnings.push('Check that the spreadsheet ID points to the canonical workbook and that this Apps Script account has access.');
    }
  }

  report.success = report.errors.length === 0;
  report.nextAction = report.success
    ? 'All required tabs and headers are present. Run MAT_driveSyncPreview() next; do not run Sync until its output is reviewed.'
    : 'Fix the reported workbook/tab/header/configuration issue, then run MAT_driveSyncDiagnostics() again. Do not run MAT_driveSyncNow().';

  Logger.log('========== MAT DRIVE SYNC DIAGNOSTICS ==========');
  Logger.log(JSON.stringify(report, null, 2));
  Logger.log('========== END MAT DIAGNOSTICS ==========');
  return report;
}
