/**
 * MAT owner-only Google Drive mirror.
 *
 * Direction: Supabase -> Google Sheets only.
 * This is a manually run reporting/export tool, never a website runtime API.
 *
 * Exactly three business-data groups are exported:
 *   1. User Data: profile/identity fields only (no balances, tokens or exam data)
 *   2. Admin Management: admin membership + administrative audit
 *   3. Golden Name: Premium/Golden Name access grants
 *
 * Excluded: XP/RP/PB, exam attempts, rewards, activity/notifications, friends,
 * likes, promo codes/redemptions, guest tokens, auth secrets and operational state.
 *
 * Required Script Properties:
 *   MAT_DRIVE_SUPABASE_URL
 *   MAT_DRIVE_SUPABASE_SERVICE_ROLE_KEY
 * Optional:
 *   MAT_DRIVE_MIRROR_SPREADSHEET_ID (created automatically by the Create function)
 *
 * No time trigger is installed. Website requests never call this script.
 */
const MAT_SUPABASE_DRIVE_MIRROR = Object.freeze({
  PAGE_SIZE: 500,
  MAX_ADMIN_AUDIT_ROWS: 1000,
  WORKBOOK_NAME: 'MAT Supabase Owner Mirror',
  SHEETS: { USERS: 'User Data', ADMINS: 'Admin Management', GOLDEN: 'Golden Name' },
  USER_COLUMNS: [
    'user_id','account_type','email','name','college','batch','avatar',
    'mobile','blood_group','public_profile','created_at','updated_at'
  ],
  ADMIN_COLUMNS: [
    'email','user_id','role','status','added_at','added_by',
    'suspended_until','updated_at','updated_by'
  ],
  AUDIT_COLUMNS: ['id','actor_user_id','target_user_id','action','details','created_at'],
  GOLDEN_COLUMNS: [
    'user_id','email','name_snapshot','status','granted_at',
    'granted_by','updated_at','updated_by'
  ]
});

function MAT_supabaseDriveMirrorCreate() {
  const props = PropertiesService.getScriptProperties();
  const existing = String(props.getProperty('MAT_DRIVE_MIRROR_SPREADSHEET_ID') || '').trim();
  if (existing) {
    const existingBook = SpreadsheetApp.openById(existing);
    return { success: true, created: false, spreadsheetId: existing, url: existingBook.getUrl() };
  }
  const book = SpreadsheetApp.create(MAT_SUPABASE_DRIVE_MIRROR.WORKBOOK_NAME);
  book.getSheets()[0].setName(MAT_SUPABASE_DRIVE_MIRROR.SHEETS.USERS);
  book.insertSheet(MAT_SUPABASE_DRIVE_MIRROR.SHEETS.ADMINS);
  book.insertSheet(MAT_SUPABASE_DRIVE_MIRROR.SHEETS.GOLDEN);
  props.setProperty('MAT_DRIVE_MIRROR_SPREADSHEET_ID', book.getId());
  return { success: true, created: true, spreadsheetId: book.getId(), url: book.getUrl() };
}

function MAT_supabaseDriveMirrorPreview() {
  const cfg = MAT_supabaseDriveMirrorConfig_();
  const users = MAT_supabaseDriveMirrorFetchAll_(cfg, 'mat_students', MAT_SUPABASE_DRIVE_MIRROR.USER_COLUMNS, 'user_id');
  const admins = MAT_supabaseDriveMirrorFetchAll_(cfg, 'mat_admin_members', MAT_SUPABASE_DRIVE_MIRROR.ADMIN_COLUMNS, 'email');
  const golden = MAT_supabaseDriveMirrorFetchAll_(cfg, 'mat_premium_name_access', MAT_SUPABASE_DRIVE_MIRROR.GOLDEN_COLUMNS, 'user_id');
  const audit = MAT_supabaseDriveMirrorFetchAll_(cfg, 'mat_admin_audit', MAT_SUPABASE_DRIVE_MIRROR.AUDIT_COLUMNS, 'id', MAT_SUPABASE_DRIVE_MIRROR.MAX_ADMIN_AUDIT_ROWS);
  return {
    success: true, readOnly: true, source: 'Supabase',
    target: 'Private Google Sheets owner mirror',
    counts: { userProfiles: users.length, adminMembers: admins.length, adminAuditEvents: audit.length, goldenNameGrants: golden.length },
    exportedGroups: ['User Data', 'Admin Management', 'Golden Name'],
    excludedOperationalData: [
      'XP/RP/PB balances and ledgers','exam attempts','activity/notifications',
      'friends','likes','promo configuration/redemptions','guest tokens','secrets'
    ],
    writesPerformed: 0,
    nextStep: 'After reviewing the counts, run MAT_supabaseDriveMirrorNow() to refresh the private mirror.'
  };
}

function MAT_supabaseDriveMirrorNow() {
  const cfg = MAT_supabaseDriveMirrorConfig_();
  const bookId = String(PropertiesService.getScriptProperties().getProperty('MAT_DRIVE_MIRROR_SPREADSHEET_ID') || '').trim();
  if (!bookId) throw new Error('First run MAT_supabaseDriveMirrorCreate() and keep the created workbook private.');
  const book = SpreadsheetApp.openById(bookId);

  // Fetch and validate the complete snapshot before touching the mirror workbook.
  const users = MAT_supabaseDriveMirrorFetchAll_(cfg, 'mat_students', MAT_SUPABASE_DRIVE_MIRROR.USER_COLUMNS, 'user_id');
  const admins = MAT_supabaseDriveMirrorFetchAll_(cfg, 'mat_admin_members', MAT_SUPABASE_DRIVE_MIRROR.ADMIN_COLUMNS, 'email');
  const audit = MAT_supabaseDriveMirrorFetchAll_(cfg, 'mat_admin_audit', MAT_SUPABASE_DRIVE_MIRROR.AUDIT_COLUMNS, 'id', MAT_SUPABASE_DRIVE_MIRROR.MAX_ADMIN_AUDIT_ROWS);
  const golden = MAT_supabaseDriveMirrorFetchAll_(cfg, 'mat_premium_name_access', MAT_SUPABASE_DRIVE_MIRROR.GOLDEN_COLUMNS, 'user_id');

  const userRows = [MAT_SUPABASE_DRIVE_MIRROR.USER_COLUMNS].concat(users.map(r =>
    MAT_SUPABASE_DRIVE_MIRROR.USER_COLUMNS.map(k => MAT_supabaseDriveMirrorCell_(r[k]))
  ));
  const adminHeaders = ['record_type'].concat(MAT_SUPABASE_DRIVE_MIRROR.ADMIN_COLUMNS, ['audit_id','actor_user_id','target_user_id','action','details','audit_created_at']);
  const adminRows = [adminHeaders];
  admins.forEach(r => adminRows.push(['ADMIN_MEMBER'].concat(
    MAT_SUPABASE_DRIVE_MIRROR.ADMIN_COLUMNS.map(k => MAT_supabaseDriveMirrorCell_(r[k])), ['','','','','','']
  )));
  audit.forEach(r => adminRows.push(['ADMIN_AUDIT'].concat(
    Array(MAT_SUPABASE_DRIVE_MIRROR.ADMIN_COLUMNS.length).fill(''),
    MAT_SUPABASE_DRIVE_MIRROR.AUDIT_COLUMNS.map(k => MAT_supabaseDriveMirrorCell_(r[k]))
  )));
  const goldenRows = [MAT_SUPABASE_DRIVE_MIRROR.GOLDEN_COLUMNS].concat(golden.map(r =>
    MAT_SUPABASE_DRIVE_MIRROR.GOLDEN_COLUMNS.map(k => MAT_supabaseDriveMirrorCell_(r[k]))
  ));

  MAT_supabaseDriveMirrorWrite_(book, MAT_SUPABASE_DRIVE_MIRROR.SHEETS.USERS, userRows);
  MAT_supabaseDriveMirrorWrite_(book, MAT_SUPABASE_DRIVE_MIRROR.SHEETS.ADMINS, adminRows);
  MAT_supabaseDriveMirrorWrite_(book, MAT_SUPABASE_DRIVE_MIRROR.SHEETS.GOLDEN, goldenRows);

  return {
    success: true, direction: 'Supabase -> Google Sheets', spreadsheetUrl: book.getUrl(),
    counts: { userProfiles: users.length, adminMembers: admins.length, adminAuditEvents: audit.length, goldenNameGrants: golden.length },
    operationalDataExported: false, websiteDependency: false, triggersInstalled: 0
  };
}

function MAT_supabaseDriveMirrorConfig_() {
  const props = PropertiesService.getScriptProperties();
  const baseUrl = String(props.getProperty('MAT_DRIVE_SUPABASE_URL') || '').trim().replace(/\/$/, '');
  const serviceKey = String(props.getProperty('MAT_DRIVE_SUPABASE_SERVICE_ROLE_KEY') || '').trim();
  if (!/^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(baseUrl)) throw new Error('Set a valid MAT_DRIVE_SUPABASE_URL in Script Properties.');
  if (serviceKey.length < 40) throw new Error('MAT_DRIVE_SUPABASE_SERVICE_ROLE_KEY is missing or invalid. Its value is never displayed.');
  return { baseUrl: baseUrl, serviceKey: serviceKey };
}

function MAT_supabaseDriveMirrorFetchAll_(cfg, table, columns, orderBy, hardLimit) {
  const output = [];
  const pageSize = MAT_SUPABASE_DRIVE_MIRROR.PAGE_SIZE;
  const maxRows = Math.max(0, Number(hardLimit || 100000));
  for (let offset = 0; offset < maxRows; offset += pageSize) {
    const limit = Math.min(pageSize, maxRows - offset);
    const query = '?select=' + encodeURIComponent(columns.join(',')) +
      '&order=' + encodeURIComponent(orderBy + '.asc') + '&limit=' + limit + '&offset=' + offset;
    const response = UrlFetchApp.fetch(cfg.baseUrl + '/rest/v1/' + table + query, {
      method: 'get', muteHttpExceptions: true,
      headers: {
        apikey: cfg.serviceKey, Authorization: 'Bearer ' + cfg.serviceKey,
        Accept: 'application/json', 'Accept-Profile': 'public', Prefer: 'count=exact'
      }
    });
    const code = response.getResponseCode();
    if (code < 200 || code >= 300) throw new Error('Supabase mirror read failed for ' + table + ' (HTTP ' + code + '). No Drive sheet was changed.');
    const page = JSON.parse(response.getContentText() || '[]');
    if (!Array.isArray(page)) throw new Error('Supabase returned an invalid row set for ' + table + '.');
    output.push.apply(output, page);
    if (page.length < limit) break;
  }
  return output;
}

function MAT_supabaseDriveMirrorWrite_(book, name, rows) {
  let sheet = book.getSheetByName(name);
  if (!sheet) sheet = book.insertSheet(name);
  sheet.clearContents();
  if (rows.length && rows[0].length) {
    sheet.getRange(1, 1, rows.length, rows[0].length).setValues(rows);
    sheet.setFrozenRows(1);
    sheet.getRange(1, 1, 1, rows[0].length).setFontWeight('bold');
    sheet.autoResizeColumns(1, rows[0].length);
  }
}

function MAT_supabaseDriveMirrorCell_(value) {
  if (value === null || value === undefined) return '';
  let text = typeof value === 'object' ? JSON.stringify(value) : String(value);
  if (/^[=+@]/.test(text) || /^-[=+@]/.test(text)) text = "'" + text;
  return text;
}
