import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import { createRemoteJWKSet, jwtVerify } from "npm:jose@5.10.0";

const PROJECT_ID = "medical-admission-pro";
const supabase = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  { auth: { persistSession: false, autoRefreshToken: false } }
);
const firebaseJwks = createRemoteJWKSet(new URL("https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com"));
const PRIMARY_ORIGIN = "https://medical-admission-tracker.pages.dev";
const allowedOrigin = (origin: string) => origin === PRIMARY_ORIGIN || origin === "https://serakib.github.io" || /^https:\/\/localhost(?::\d+)?$/.test(origin);
const cors = (origin: string) => ({
  "Access-Control-Allow-Origin": allowedOrigin(origin) ? origin : PRIMARY_ORIGIN,
  "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
  "Access-Control-Allow-Headers": "authorization,content-type,apikey,x-client-info",
  "Access-Control-Max-Age": "86400",
  "Vary": "Origin"
});
const json = (data: unknown, status = 200, origin = "") =>
  new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json; charset=utf-8", ...cors(origin) } });

async function sha256(value: string) {
  const bytes = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest)).map(v => v.toString(16).padStart(2, "0")).join("");
}
async function authenticate(
  payload: Record<string, unknown>,
  options: { allowGuestDeletion?: boolean } = {}
) {
  const guestToken = String(payload.guestToken || "").trim();
  if (guestToken) {
    if (!options.allowGuestDeletion) {
      throw new Error("Guest Mode is temporarily disabled. Please sign in with a Registered Account.");
    }
    const tokenHash = await sha256(guestToken);
    const { data, error } = await supabase.from("mat_students").select("*")
      .eq("guest_token_hash", tokenHash).eq("account_type", "GUEST").maybeSingle();
    if (error) throw error;
    if (!data) throw new Error("Guest session expired or invalid.");
    await supabase.from("mat_students").update({ last_seen_at: new Date().toISOString() })
      .eq("user_id", data.user_id).eq("account_type", "GUEST");
    return data;
  }
  const token = String(payload.idToken || payload.firebaseIdToken || "").trim();
  if (!token) throw new Error("Authentication required: send Firebase idToken or guestToken.");
  const { payload: claims } = await jwtVerify(token, firebaseJwks, {
    issuer: "https://securetoken.google.com/" + PROJECT_ID,
    audience: PROJECT_ID
  });
  const uid = String(claims.sub || "");
  if (!uid) throw new Error("Firebase identity could not be verified.");
  const { data, error } = await supabase.from("mat_students").select("*").eq("user_id", uid).maybeSingle();
  if (error) throw error;
  if (!data) throw new Error("Registered profile not found. Call registerUser once after login.");
  await supabase.from("mat_students").update({ email: String(claims.email || data.email || ""), last_seen_at: new Date().toISOString() }).eq("user_id", uid);
  return data;
}
async function activeAdminRole(emailValue: unknown) {
  const email = String(emailValue || "").trim().toLowerCase();
  if (!email) return "";
  const rootEmail = String(Deno.env.get("MAT_SUPER_ADMIN_EMAIL") || "").trim().toLowerCase();
  if (rootEmail && email === rootEmail) return "SUPER_ADMIN";
  const { data, error } = await supabase.from("mat_admin_members")
    .select("role,status,suspended_until").eq("email",email).maybeSingle();
  if (error) throw error;
  if (!data) return "";
  const status = String(data.status || "").trim().toUpperCase();
  const suspendedUntil = data.suspended_until ? Date.parse(data.suspended_until) : NaN;
  const active = status === "ACTIVE" ||
    (status === "SUSPENDED" && Number.isFinite(suspendedUntil) && suspendedUntil <= Date.now());
  return active ? String(data.role || "ADMIN").trim().toUpperCase() : "";
}

async function requireAdmin(payload: Record<string, unknown>, superOnly = false) {
  const token = String(payload.idToken || payload.firebaseIdToken || "").trim();
  if (!token) throw new Error("Registered Admin sign-in required.");
  const { payload: claims } = await jwtVerify(token, firebaseJwks, {
    issuer: "https://securetoken.google.com/" + PROJECT_ID,
    audience: PROJECT_ID
  });
  if (claims.email_verified !== true) throw new Error("Admin account email must be verified in Firebase.");
  const uid = String(claims.sub || "");
  const email = String(claims.email || "").trim().toLowerCase();
  if (!uid || !email) throw new Error("Verified Admin identity could not be resolved.");
  const { data: user, error } = await supabase.from("mat_students").select("*").eq("user_id",uid).maybeSingle();
  if (error) throw error;
  if (!user || String(user.account_type || "").toUpperCase() !== "REGISTERED") {
    throw new Error("A registered account is required for Admin operations.");
  }
  if (String(user.email || "").trim().toLowerCase() !== email) {
    throw new Error("Authenticated email does not match the registered profile.");
  }
  const role = await activeAdminRole(email);
  if (!role) throw new Error("Admin access required.");
  const rootEmail = String(Deno.env.get("MAT_SUPER_ADMIN_EMAIL") || "").trim().toLowerCase();
  const isSuperAdmin = !!rootEmail && email === rootEmail;
  if (superOnly && !isSuperAdmin) throw new Error("Only Super Admin can perform this operation.");
  return { user, email, role: isSuperAdmin ? "SUPER_ADMIN" : role, isSuperAdmin };
}

async function recordAdminAudit(actor: any, action: string, targetUserId = "", details: Record<string, unknown> = {}) {
  const { error } = await supabase.from("mat_admin_audit").insert({
    actor_user_id: actor.user.user_id,
    target_user_id: targetUserId || null,
    action,
    details: { ...details, actorEmail: actor.email, actorRole: actor.role, source: "supabase-mat-api" }
  });
  if (error) throw error;
}

function promoPeriod(value: unknown, fallback = "DAILY") {
  const period = String(value || fallback).trim().toUpperCase();
  if (!["DAILY","WEEKLY","MONTHLY","UNLIMITED"].includes(period)) {
    throw new Error("Choose a valid redemption limit period.");
  }
  return period;
}
function promoNonNegativeInt(value: unknown, label: string, allowBlank = false) {
  if ((value === "" || value == null) && allowBlank) return null;
  const number = Number(value);
  if (!Number.isSafeInteger(number) || number < 0 || number > 1000000000) {
    throw new Error(label + " must be a whole number between 0 and 1,000,000,000.");
  }
  return number;
}
function validateCustomPromoCode(value: unknown, allowEmpty = false) {
  const code = String(value || "").trim().toUpperCase();
  if (!code && allowEmpty) return "";
  if (code.length < 3 || code.length > 80) throw new Error("Promo Code must be 3–80 characters.");
  if (/^DAILY \\d{2}-\\d{2}-\\d{4}$/.test(code) ||
      /^WEEK \\d{2} [A-Z]{3} - \\d{2} [A-Z]{3}$/.test(code)) {
    throw new Error("This code format is reserved for the automatic Daily/Weekly promo.");
  }
  return code;
}

async function resolvePresenceIdentity(payload: Record<string, unknown>) {
  const guestToken = String(payload.guestToken || "").trim();
  if (guestToken) {
    const tokenHash = await sha256(guestToken);
    const { data, error } = await supabase.from("mat_students")
      .select("user_id").eq("guest_token_hash", tokenHash).eq("account_type", "GUEST").maybeSingle();
    if (error) throw error;
    if (!data?.user_id) throw new Error("Guest session expired or invalid. Create a new Guest session.");
    return String(data.user_id);
  }

  const idToken = String(payload.idToken || payload.firebaseIdToken || "").trim();
  if (!idToken) throw new Error("Authentication required: send Firebase idToken or guestToken.");
  const { payload: claims } = await jwtVerify(idToken, firebaseJwks, {
    issuer: "https://securetoken.google.com/" + PROJECT_ID,
    audience: PROJECT_ID
  });
  const uid = String(claims.sub || "");
  if (!uid) throw new Error("Firebase identity could not be verified.");
  return uid;
}

async function recordPresenceHeartbeat(payload: Record<string, unknown>) {
  const userId = await resolvePresenceIdentity(payload);
  const now = new Date();
  const lastActiveAt = now.toISOString();
  const expiresAt = new Date(now.getTime() + 2 * 60 * 1000).toISOString();
  const [{ error: presenceError }, { error: stateError }] = await Promise.all([
    supabase.from("mat_user_presence").upsert({
      user_id: userId, last_seen_at: lastActiveAt, expires_at: expiresAt,
      metadata: { source: "web" }, updated_at: lastActiveAt
    }, { onConflict: "user_id" }),
    supabase.from("mat_students").update({
      last_seen_at: lastActiveAt, updated_at: lastActiveAt
    }).eq("user_id", userId)
  ]);
  if (presenceError) throw presenceError;
  if (stateError) throw stateError;
  return { success: true, userId, lastActiveAt, online: true };
}

async function resolveSiteLikeIdentity(payload: Record<string, unknown>) {
  const guestToken = String(payload.guestToken || "").trim();
  if (guestToken) {
    const tokenHash = await sha256(guestToken);
    const { data, error } = await supabase.from("mat_students")
      .select("user_id").eq("guest_token_hash", tokenHash).eq("account_type", "GUEST").maybeSingle();
    if (error) throw error;
    if (!data?.user_id) throw new Error("Guest session expired or invalid. Create a new Guest session.");
    return await sha256("account:GUEST:" + String(data.user_id));
  }

  const idToken = String(payload.idToken || payload.firebaseIdToken || "").trim();
  if (idToken) {
    const { payload: claims } = await jwtVerify(idToken, firebaseJwks, {
      issuer: "https://securetoken.google.com/" + PROJECT_ID,
      audience: PROJECT_ID
    });
    const uid = String(claims.sub || "");
    if (!uid) throw new Error("Firebase identity could not be verified.");
    // Students.UserID is the Firebase localId for registered accounts.
    return await sha256("account:REGISTERED:" + uid);
  }

  const visitorId = String(payload.visitorId || "").trim();
  if (!/^(?:[a-f0-9]{32}|[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})$/i.test(visitorId)) {
    throw new Error("A valid visitor identifier is required.");
  }
  return await sha256(visitorId);
}

async function getSiteLikes(payload: Record<string, unknown>) {
  const identityHash = await resolveSiteLikeIdentity(payload);
  const [{ count, error: countError }, { data, error: ownError }] = await Promise.all([
    supabase.from("mat_site_likes").select("visitor_hash", { count: "exact", head: true }).eq("liked", true),
    supabase.from("mat_site_likes").select("liked").eq("visitor_hash", identityHash).maybeSingle()
  ]);
  if (countError) throw countError;
  if (ownError) throw ownError;
  return { success: true, count: Number(count || 0), liked: data?.liked === true };
}

async function setSiteLike(payload: Record<string, unknown>) {
  if (typeof payload.liked !== "boolean") throw new Error("Like state must be true or false.");
  const identityHash = await resolveSiteLikeIdentity(payload);
  const { data: existing, error: readError } = await supabase.from("mat_site_likes")
    .select("created_at").eq("visitor_hash", identityHash).maybeSingle();
  if (readError) throw readError;
  const now = new Date().toISOString();
  const { error: writeError } = await supabase.from("mat_site_likes").upsert({
    visitor_hash: identityHash,
    liked: payload.liked,
    created_at: existing?.created_at || now,
    updated_at: now
  }, { onConflict: "visitor_hash" });
  if (writeError) throw writeError;
  const [{ count, error: countError }, { data, error: ownError }] = await Promise.all([
    supabase.from("mat_site_likes").select("visitor_hash", { count: "exact", head: true }).eq("liked", true),
    supabase.from("mat_site_likes").select("liked").eq("visitor_hash", identityHash).maybeSingle()
  ]);
  if (countError) throw countError;
  if (ownError) throw ownError;
  return { success: true, count: Number(count || 0), liked: data?.liked === true };
}

function publicProfile(row: Record<string, any>, privateFields = true) {
  const extra = row.public_profile || {};
  const out: Record<string, unknown> = {
    userId: row.user_id, uid: row.user_id, playerId: row.user_id,
    name: row.name, username: row.name, accountType: row.account_type,
    email: privateFields ? row.email : undefined,
    mobile: privateFields ? String(row.mobile || "") : undefined,
    bloodGroup: privateFields ? String(row.blood_group || "") : undefined,
    college: row.college, batch: row.batch, avatar: row.avatar,
    xp: Number(row.xp || 0), level: Number(row.level || 1),
    rank: row.rank, rp: Number(row.rp || 0), rankPoints: Number(row.rp || 0),
    totalRP: Number(row.total_rp || 0), lifetimeRP: Number(row.total_rp || 0),
    pb: Number(row.pb || 0), pendingPB: Number(row.pb || 0),
    promoPB: privateFields ? Number(row.promo_pb || 0) : undefined,
    streak: Number(row.streak || 0), highestStreak: Number(row.highest_streak || 0),
    createdAt: row.created_at, updatedAt: row.updated_at,
    isAdmin: row.admin_metadata?.isAdmin === true,
    isGoldName: extra.isGoldName === true, showGoldName: extra.showGoldName !== false,
    includePendingFriends: row.account_settings?.includePendingFriends === true,
    bio: privateFields ? String(extra.bio || "") : (extra.showBio ? String(extra.bio || "") : ""),
    address: privateFields ? String(extra.address || "") : (extra.showAddress ? String(extra.address || "") : ""),
    showBio: extra.showBio === true, showAddress: extra.showAddress === true,
    interests: Array.isArray(extra.interests) ? extra.interests : [],
    status: String(extra.status || ""), statusExpiresAt: String(extra.statusExpiresAt || ""),
    showStudySummary: extra.showStudySummary === true,
    note: privateFields ? String(extra.note || "") : "",
    noteExpiresAt: privateFields ? String(extra.noteExpiresAt || "") : "",
    accountDeletionPending: Boolean(row.guest_deletion_scheduled_at),
    accountDeletionScheduledAt: row.guest_deletion_scheduled_at || "",
    guestDeletionPending: row.account_type === "GUEST" && Boolean(row.guest_deletion_scheduled_at),
    guestDeletionReason: row.guest_deletion_reason || "",
    lastActiveAt: row.last_seen_at || ""
  };
  if (!privateFields) { delete out.email; delete out.mobile; delete out.bloodGroup; delete out.promoPB; }
  return out;
}

async function connectionSnapshot(userId: string) {
  const [{ data: asA, error: aError }, { data: asB, error: bError }] = await Promise.all([
    supabase.from("mat_friend_connections").select("*").eq("user_a",userId),
    supabase.from("mat_friend_connections").select("*").eq("user_b",userId)
  ]);
  if (aError) throw aError;
  if (bError) throw bError;
  const rows = [...(asA || []), ...(asB || [])];
  const accepted = rows.filter((r:any)=>r.status==="accepted");
  const pending = rows.filter((r:any)=>r.status==="pending");
  const friendIds = Array.from(new Set(accepted.map((r:any)=>String(r.user_a===userId?r.user_b:r.user_a))));
  const relatedIds = Array.from(new Set(rows.map((r:any)=>String(r.user_a===userId?r.user_b:r.user_a)).filter(Boolean)));
  const { data: profiles, error: profileError } = relatedIds.length
    ? await supabase.from("mat_students").select("*").in("user_id",relatedIds)
    : { data: [], error: null };
  if (profileError) throw profileError;
  const byId = new Map((profiles || []).map((p:any)=>[String(p.user_id),p]));
  const publicRows = (ids:string[]) => ids.map(id=>byId.get(id)).filter(Boolean).map((p:any)=>publicProfile(p,false));
  const incoming = pending.filter((r:any)=>r.to_user_id===userId).map((r:any)=>({
    id:r.record_id,requestId:r.record_id,fromUid:r.from_user_id,toUid:r.to_user_id,
    fromName:byId.get(String(r.from_user_id))?.name || "Student",
    toName:byId.get(String(r.to_user_id))?.name || "Student",status:r.status,direction:"incoming",createdAt:r.created_at
  }));
  const outgoing = pending.filter((r:any)=>r.from_user_id===userId).map((r:any)=>({
    id:r.record_id,requestId:r.record_id,fromUid:r.from_user_id,toUid:r.to_user_id,
    fromName:byId.get(String(r.from_user_id))?.name || "Student",
    toName:byId.get(String(r.to_user_id))?.name || "Student",status:r.status,direction:"outgoing",createdAt:r.created_at
  }));
  return { success:true,friendIds,friends:publicRows(friendIds),incoming,outgoing };
}

async function createFriendNotification(fromUserId:string,toUserId:string,eventType:string,message:string,sourceKey:string) {
  const { error } = await supabase.from("mat_activity_events").insert({
    event_id:"evt_"+crypto.randomUUID(),user_id:fromUserId,recipient_user_id:toUserId,
    event_type:eventType,message,notification_status:"pending",
    metadata:{source:"friend-system"},source_event_key:sourceKey
  });
  if (error && error.code !== "23505") throw error;
}

Deno.serve(async (request: Request) => {
  const origin = request.headers.get("Origin") || "";
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors(origin) });
  try {
    const url = new URL(request.url);
    let payload: Record<string, any> = {};
    if (request.method === "GET") {
      url.searchParams.forEach((value, key) => { payload[key] = value; });
    } else if (request.method === "POST") {
      const raw = await request.text();
      try { payload = raw ? JSON.parse(raw) : {}; } catch { return json({ success: false, error: "Invalid JSON payload." }, 400, origin); }
    } else return json({ success: false, error: "Method not allowed." }, 405, origin);

    const action = String(payload.action || "health").trim();
    const suppliedGuestToken = String(payload.guestToken || "").trim();
    const authToken = String(payload.idToken || payload.firebaseIdToken || "").trim();
    const authOnlyActions = ["registerUser", "signup", "login"];
    if (suppliedGuestToken) {
      throw new Error("Guest Mode is permanently unavailable. Please sign in with a Registered Account.");
    }
    if (!authToken && !["health", "capabilities", ...authOnlyActions].includes(action)) {
      throw new Error("Authentication required. Public visitors cannot perform server-side account actions.");
    }
    if (["createGuest", "guestCreate", "requestGuestDeletion", "cancelGuestDeletion"].includes(action) ||
        action.startsWith("adminListGuest") || action.startsWith("adminCreateGuest") ||
        action.startsWith("adminResolveGuest") || action.startsWith("adminExtendGuest") ||
        action.startsWith("adminCancelGuest") || action.startsWith("adminDeleteGuest")) {
      throw new Error("Guest Mode has been removed from production.");
    }
    if (action === "health" || action === "capabilities") {
      let databaseStatus = "ok";
      let databaseError = "";
      let healthTimer: ReturnType<typeof setTimeout> | undefined;
      try {
        const probe = supabase.from("mat_system_state").select("state_key").limit(1);
        const timedProbe = new Promise<{ data: null; error: Error }>(resolve => {
          healthTimer = setTimeout(() => resolve({
            data: null,
            error: new Error("Database health check timed out.")
          }), 4000);
        });
        const result = await Promise.race([probe, timedProbe]);
        if (result.error) throw result.error;
      } catch (error) {
        databaseStatus = "unavailable";
        databaseError = error instanceof Error ? error.message : "Database health check failed.";
      } finally {
        if (healthTimer) clearTimeout(healthTimer);
      }
      const healthy = databaseStatus === "ok";
      return json({
        success: healthy,
        status: healthy ? "ok" : "degraded",
        apiVersion: "2026.12.22.01",
        backend: "Supabase Postgres + Edge Functions",
        database: databaseStatus,
        ...(databaseError ? { databaseError } : {}),
        capabilities: ["supabase-profile-storage","firebase-id-token-verification","registered-account-only-authentication","logged-out-public-practice-limited-to-50","guest-mode-removed-from-production","atomic-idempotent-exam-rewards","supabase-only-runtime","no-apps-script-runtime-dependency","supabase-site-likes","firebase-verified-like-identity","supabase-presence-heartbeat","fixed-two-hour-exam-pb-ledger","scheduled-exam-pb-settlement","supabase-notification-state-sync","supabase-notification-state-rpc","supabase-private-profile-fields","supabase-registered-account-deletion","supabase-guest-deletion-schedule","supabase-promo-redemption-ledger","supabase-activity-notification-feed","supabase-admin-role-bootstrap","supabase-admin-member-management","supabase-admin-promo-management","supabase-premium-name-access-management","supabase-guest-deletion-review","supabase-guest-deletion-audit","supabase-atomic-pb-conversion"]
      }, healthy ? 200 : 503, origin);
    }

    if (action === "leaderboard" || action === "getLeaderboard") {
      const period = String(payload.period || "monthly").toLowerCase();
      const parseIds = (value: unknown) => Array.isArray(value)
        ? value.map(v=>String(v||"").trim()).filter(Boolean).slice(0,500)
        : String(value||"").split(",").map(v=>v.trim()).filter(Boolean).slice(0,500);
      const userIds = parseIds(payload.userIds || payload.ids);
      const includeUserIds = parseIds(payload.includeUserIds || payload.includeIds);
      const { data, error } = await supabase.rpc("mat_get_leaderboard", {
        p_period: period === "weekly" ? "weekly" : "monthly",
        p_user_ids: userIds.length ? userIds : null,
        p_include_user_ids: includeUserIds.length ? includeUserIds : null
      });
      if (error) throw error;
      return json(data,200,origin);
    }

    if (action === "presenceHeartbeat") {
      return json(await recordPresenceHeartbeat(payload), 200, origin);
    }

    if (action === "siteLikes") {
      return json(await getSiteLikes(payload), 200, origin);
    }
    if (action === "setSiteLike") {
      return json(await setSiteLike(payload), 200, origin);
    }

    if (action === "registerUser" || action === "signup" || action === "login") {
      const token = String(payload.idToken || payload.firebaseIdToken || "").trim();
      if (!token) throw new Error("Firebase ID token is required.");
      const { payload: claims } = await jwtVerify(token, firebaseJwks, {
        issuer: "https://securetoken.google.com/" + PROJECT_ID, audience: PROJECT_ID
      });
      const uid = String(claims.sub || "");
      if (!uid) throw new Error("Firebase identity could not be verified.");
      const { data: existing } = await supabase.from("mat_students").select("*").eq("user_id", uid).maybeSingle();
      if (!existing) {
        const email = String(claims.email || "").slice(0, 180);
        const display = String(payload.name || claims.name || (email ? email.split("@")[0] : "Medical Student " + uid.slice(-4))).slice(0, 80);
        const { error } = await supabase.from("mat_students").insert({
          user_id: uid, account_type: "REGISTERED", email, name: display,
          college: String(payload.college || "").slice(0,120), batch: String(payload.batch || "").slice(0,40),
          avatar: String(payload.avatar || "").slice(0,500), mobile: String(payload.mobile || "").slice(0,24),
          blood_group: String(payload.bloodGroup || "").slice(0,20), last_seen_at: new Date().toISOString()
        });
        if (error && error.code !== "23505") throw error;
      } else {
        const { error } = await supabase.from("mat_students").update({
          email: String(claims.email || existing.email || ""), last_seen_at: new Date().toISOString(), updated_at: new Date().toISOString()
        }).eq("user_id", uid);
        if (error) throw error;
      }
      const guestToken = String(payload.guestToken || "").trim();
      let guestClaim = null;
      if (guestToken) {
        guestClaim = await supabase.rpc("mat_claim_guest_account", {
          p_guest_token_hash: await sha256(guestToken),
          p_registered_user_id: uid
        });
        if (guestClaim.error) throw guestClaim.error;
      }
      const { data: user, error } = await supabase.from("mat_students").select("*").eq("user_id", uid).single();
      if (error) throw error;
      return json({
        success: true,
        created: !existing,
        guestClaim: guestClaim?.data || null,
        user: publicProfile(user),
        message: guestClaim?.data?.claimed
          ? "Registered profile created and Guest data transferred."
          : (existing ? "Profile loaded." : "Registered profile created.")
      }, 200, origin);
    }

    if (action === "createGuest" || action === "guestCreate") {
      throw new Error("Guest Mode is temporarily disabled. Please use a Registered Account.");
      /* Reversible legacy Guest restore/create implementation retained below.
      const token = String(payload.guestToken || "").trim();
      if (token) {
        const { data: existing, error } = await supabase.from("mat_students").select("*").eq("guest_token_hash", await sha256(token)).eq("account_type","GUEST").maybeSingle();
        if (error || !existing) throw new Error("This Guest session is no longer available. A new Guest account will not be created automatically.");
        await supabase.from("mat_students").update({ last_seen_at: new Date().toISOString() }).eq("user_id", existing.user_id);
        return json({ success: true, user: publicProfile(existing), guestToken: token, existing: true }, 200, origin);
      }
      throw new Error("Guest Mode is temporarily disabled. New Guest accounts cannot be created.");
      // Reversible legacy Guest creation implementation retained below.
      // Guest identity is created automatically on first entry. Optional profile
      // details can be completed later; never block the default Guest session.
      const name = String(payload.name || "Guest Student").trim().slice(0,80) || "Guest Student";
      const college = String(payload.college || "").trim().slice(0,120);
      const batch = String(payload.batch || "").trim().slice(0,40);
      const guestToken = crypto.randomUUID() + "-" + crypto.randomUUID();
      const userId = "guest_" + crypto.randomUUID().replaceAll("-","").toLowerCase();
      const { data: user, error } = await supabase.from("mat_students").insert({
        user_id: userId, account_type: "GUEST", name, college, batch,
        guest_token_hash: await sha256(guestToken), last_seen_at: new Date().toISOString()
      }).select("*").single();
      if (error) throw error;
      return json({ success: true, user: publicProfile(user), guestToken, existing: false }, 200, origin);
      */
    }


    if (action === "convertPB") {
      const user = await authenticate(payload);
      const amount = Number(payload.amount);
      const kind = String(payload.kind || payload.target || "").trim().toLowerCase();
      const conversionId = String(payload.conversionId || "").trim();
      if (!Number.isSafeInteger(amount) || amount < 1 || amount > 1000000000) {
        throw new Error("PB amount must be a whole number between 1 and 1,000,000,000.");
      }
      if (kind !== "xp" && kind !== "rp") {
        throw new Error("Conversion target must be xp or rp.");
      }
      if (!/^[A-Za-z0-9_-]{8,100}$/.test(conversionId)) {
        throw new Error("A valid conversionId is required for safe retries.");
      }
      const { data: conversion, error: conversionError } = await supabase.rpc("mat_convert_pb", {
        p_user_id: user.user_id,
        p_conversion_id: conversionId,
        p_amount: amount,
        p_kind: kind
      });
      if (conversionError) throw conversionError;
      if (!conversion || conversion.success !== true) {
        return json(conversion || { success:false, error:"PB conversion could not be completed." }, 409, origin);
      }
      const { data: latest, error: profileError } = await supabase.from("mat_students")
        .select("*").eq("user_id", user.user_id).single();
      if (profileError) throw profileError;
      return json({ ...conversion, user: publicProfile(latest, true) }, 200, origin);
    }

    if (action === "getPublicProfile") {
      const targetId = String(payload.userId || payload.uid || "").trim();
      if (!targetId) throw new Error("A userId is required.");
      const { data: profile, error } = await supabase.from("mat_students").select("*").eq("user_id",targetId).maybeSingle();
      if (error) throw error;
      if (!profile) return json({success:false,error:"Profile not found."},404,origin);
      const visible = publicProfile(profile,false) as Record<string,any>;
      const extra = profile.public_profile || {};
      const expiry = Date.parse(String(extra.noteExpiresAt || ""));
      visible.note = extra.note && Number.isFinite(expiry) && expiry > Date.now() ? String(extra.note).slice(0,180) : "";
      visible.noteExpiresAt = visible.note ? String(extra.noteExpiresAt) : "";
      return json({success:true,profile:visible},200,origin);
    }

    if (["friendConnections","sendFriendRequest","acceptFriendRequest","rejectFriendRequest","cancelFriendRequest","removeFriend","publishProfileNote","searchStudents"].includes(action)) {
      const user = await authenticate(payload);
      if (action === "friendConnections") return json(await connectionSnapshot(user.user_id),200,origin);
      if (action === "searchStudents") {
        const query = String(payload.query || "").trim().slice(0,80);
        if (query.length < 2) return json({success:true,students:[]},200,origin);
        const { data, error } = await supabase.from("mat_students")
          .select("user_id,name,college,batch,avatar,rank,level,xp")
          .ilike("name","%"+query.replace(/[%_]/g,"\\$&")+"%")
          .neq("user_id",user.user_id).limit(Math.max(1,Math.min(30,Number(payload.limit)||20)));
        if (error) throw error;
        return json({success:true,students:(data||[]).map((p:any)=>({
          userId:p.user_id,uid:p.user_id,playerId:p.user_id,name:p.name,college:p.college,
          batch:p.batch,avatar:p.avatar,rank:p.rank,level:p.level,xp:Number(p.xp||0)
        }))},200,origin);
      }
      if (action === "publishProfileNote") {
        const note = String(payload.note || "").replace(/[\\u0000-\\u001f\\u007f]/g,"").trim().slice(0,180);
        const current = user.public_profile || {};
        const extra = {...current,note,noteExpiresAt:note ? new Date(Date.now()+24*60*60*1000).toISOString() : ""};
        const { data:saved,error } = await supabase.from("mat_students").update({
          public_profile:extra,updated_at:new Date().toISOString()
        }).eq("user_id",user.user_id).select("*").single();
        if (error) throw error;
        return json({success:true,user:publicProfile(saved)},200,origin);
      }
      const targetId = String(payload.targetUserId || "").trim();
      if (action === "sendFriendRequest") {
        if (!targetId || targetId===user.user_id) throw new Error("Choose another valid student.");
        const { data: target,error: targetError } = await supabase.from("mat_students").select("user_id").eq("user_id",targetId).maybeSingle();
        if (targetError) throw targetError;
        if (!target) throw new Error("Student not found.");
        const userA = [user.user_id,targetId].sort()[0], userB = [user.user_id,targetId].sort()[1];
        const { data: existing,error: existingError } = await supabase.from("mat_friend_connections").select("*")
          .eq("user_a",userA).eq("user_b",userB).in("status",["pending","accepted"]).maybeSingle();
        if (existingError) throw existingError;
        if (!existing) {
          const recordId = crypto.randomUUID();
          const { error } = await supabase.from("mat_friend_connections").insert({
            record_id:recordId,user_a:userA,user_b:userB,from_user_id:user.user_id,
            to_user_id:targetId,status:"pending",metadata:{source:"web"}
          });
          if (error) throw error;
          await createFriendNotification(user.user_id,targetId,"friend_request","You received a new friend request.",recordId);
        }
        return json(await connectionSnapshot(user.user_id),200,origin);
      }
      const requestId = String(payload.requestId || "").trim();
      if (action === "acceptFriendRequest" || action === "rejectFriendRequest" || action === "cancelFriendRequest") {
        if (!requestId) throw new Error("A requestId is required.");
        const { data:request,error } = await supabase.from("mat_friend_connections").select("*").eq("record_id",requestId).eq("status","pending").maybeSingle();
        if (error) throw error;
        if (!request) throw new Error("Friend request not found or already processed.");
        const authorized = action==="acceptFriendRequest" || action==="rejectFriendRequest"
          ? request.to_user_id===user.user_id : request.from_user_id===user.user_id;
        if (!authorized) throw new Error("You are not allowed to update this friend request.");
        const status = action==="acceptFriendRequest" ? "accepted" : action==="rejectFriendRequest" ? "rejected" : "cancelled";
        const { error:updateError } = await supabase.from("mat_friend_connections").update({status,updated_at:new Date().toISOString()}).eq("record_id",requestId);
        if (updateError) throw updateError;
        if (status==="accepted") await createFriendNotification(user.user_id,request.from_user_id,"friend_request_accepted","Your friend request was accepted.",requestId);
        return json(await connectionSnapshot(user.user_id),200,origin);
      }
      if (action === "removeFriend") {
        if (!targetId || targetId===user.user_id) throw new Error("Choose a valid friend.");
        const userA = [user.user_id,targetId].sort()[0], userB = [user.user_id,targetId].sort()[1];
        const { data:connection,error } = await supabase.from("mat_friend_connections").select("record_id")
          .eq("user_a",userA).eq("user_b",userB).eq("status","accepted").maybeSingle();
        if (error) throw error;
        if (!connection) throw new Error("Accepted friend connection not found.");
        const { error:updateError } = await supabase.from("mat_friend_connections").update({status:"removed",updated_at:new Date().toISOString()}).eq("record_id",connection.record_id);
        if (updateError) throw updateError;
        return json(await connectionSnapshot(user.user_id),200,origin);
      }
    }

    if (action === "requestGuestDeletion" || action === "cancelGuestDeletion") {
      const user = await authenticate(payload, { allowGuestDeletion: true });
      if (user.account_type !== "GUEST") throw new Error("This flow is only for Guest accounts.");
      const now = new Date();
      const existingDeadline = user.guest_deletion_scheduled_at ? Date.parse(user.guest_deletion_scheduled_at) : 0;
      if (action === "requestGuestDeletion") {
        if (Number.isFinite(existingDeadline) && existingDeadline > now.getTime()) {
          return json({success:true,pending:true,requestedAt:user.guest_deletion_requested_at || null,
            scheduledAt:user.guest_deletion_scheduled_at,user:publicProfile(user)},200,origin);
        }
        const requestedAt = now.toISOString();
        const scheduledAt = new Date(now.getTime()+72*60*60*1000).toISOString();
        const {data:saved,error:updateError} = await supabase.from("mat_students").update({
          guest_deletion_requested_at:requestedAt,guest_deletion_scheduled_at:scheduledAt,
          guest_deletion_reason:"",last_seen_at:requestedAt,updated_at:requestedAt
        }).eq("user_id",user.user_id).select("*").single();
        if (updateError) throw updateError;
        const requestId = crypto.randomUUID();
        const {error:requestError} = await supabase.from("mat_guest_deletion_requests").insert({
          request_id:requestId,target_user_id:user.user_id,status:"PENDING",requested_by:user.user_id,
          requested_at:requestedAt,reason:"",scheduled_at:scheduledAt,metadata:{source:"self-service"}
        });
        if (requestError) throw requestError;
        const {error:auditError} = await supabase.from("mat_guest_deletion_audit").insert({
          event_id:"evt_"+crypto.randomUUID(),target_user_id:user.user_id,event:"SELF_DELETION_REQUESTED",
          actor_email:user.email || null,actor_role:"GUEST",event_at:requestedAt,
          previous_deadline:user.guest_deletion_scheduled_at || null,new_deadline:scheduledAt,
          notes:"Guest initiated deletion",metadata:{requestId}
        });
        if (auditError) throw auditError;
        return json({success:true,pending:true,requestedAt,scheduledAt,user:publicProfile(saved)},200,origin);
      }
      if (!Number.isFinite(existingDeadline) || !user.guest_deletion_scheduled_at || existingDeadline <= now.getTime()) {
        throw new Error("The deletion window has ended or no deletion is pending.");
      }
      const {data:saved,error:updateError} = await supabase.from("mat_students").update({
        guest_deletion_requested_at:null,guest_deletion_scheduled_at:null,guest_deletion_reason:"",
        last_seen_at:now.toISOString(),updated_at:now.toISOString()
      }).eq("user_id",user.user_id).select("*").single();
      if (updateError) throw updateError;
      const {error:requestError} = await supabase.from("mat_guest_deletion_requests").update({
        status:"CANCELLED",updated_at:now.toISOString()
      }).eq("target_user_id",user.user_id).eq("status","PENDING");
      if (requestError) throw requestError;
      const {error:auditError} = await supabase.from("mat_guest_deletion_audit").insert({
        event_id:"evt_"+crypto.randomUUID(),target_user_id:user.user_id,event:"SELF_DELETION_CANCELLED",
        actor_email:user.email || null,actor_role:"GUEST",event_at:now.toISOString(),
        previous_deadline:user.guest_deletion_scheduled_at,new_deadline:null,
        notes:"Guest cancelled own deletion",metadata:{}
      });
      if (auditError) throw auditError;
      return json({success:true,pending:false,user:publicProfile(saved)},200,origin);
    }

    if (action === "deleteAccount") {
      const idToken = String(payload.idToken || payload.firebaseIdToken || "").trim();
      if (!idToken) throw new Error("Reauthentication is required before account deletion.");
      const { payload: claims } = await jwtVerify(idToken,firebaseJwks,{
        issuer:"https://securetoken.google.com/"+PROJECT_ID,audience:PROJECT_ID
      });
      const uid = String(claims.sub || "");
      if (!uid) throw new Error("Firebase identity could not be verified.");
      const authTime = Number(claims.auth_time || 0);
      if (!authTime || Date.now()/1000-authTime > 600) {
        throw new Error("Please reauthenticate and retry account deletion.");
      }
      const { data: profile,error: profileError } = await supabase.from("mat_students")
        .select("user_id,account_type,email").eq("user_id",uid).maybeSingle();
      if (profileError) throw profileError;
      if (!profile) throw new Error("Registered profile not found.");
      if (profile.account_type !== "REGISTERED") throw new Error("A registered account is required for this deletion flow.");
      if (claims.email && profile.email && String(claims.email).toLowerCase() !== String(profile.email).toLowerCase()) {
        throw new Error("Authenticated email does not match the stored profile.");
      }
      const { data: result,error } = await supabase.rpc("mat_delete_user_operational_data",{p_user_id:uid});
      if (error) throw error;
      return json({...result,success:true,deleted:true},200,origin);
    }

    if (action === "getPromoInfo" || action === "redeemPromoCode") {
      const now = new Date();
      const parts = new Intl.DateTimeFormat("en-US",{
        timeZone:"Asia/Dhaka",year:"numeric",month:"2-digit",day:"2-digit",weekday:"short"
      }).formatToParts(now);
      const part = (name:string) => parts.find(x=>x.type===name)?.value || "";
      const year=part("year"),month=part("month"),day=part("day"),weekday=part("weekday");
      const dateKey = year+"-"+month+"-"+day;
      const monthNames=["JAN","FEB","MAR","APR","MAY","JUN","JUL","AUG","SEP","OCT","NOV","DEC"];
      const dynamicDate = new Date(dateKey+"T00:00:00Z");
      let publicPromo:any;
      if (weekday==="Sat") {
        const endDate = new Date(dynamicDate);
        endDate.setUTCDate(endDate.getUTCDate()+6);
        const endDay=String(endDate.getUTCDate()).padStart(2,"0");
        const endMonth=monthNames[endDate.getUTCMonth()];
        publicPromo={code:"WEEK "+day+" "+monthNames[Number(month)-1]+" - "+endDay+" "+endMonth,type:"weekly",period:dateKey,reward:800};
      } else {
        publicPromo={code:"DAILY "+day+"-"+month+"-"+year,type:"daily",period:dateKey,reward:200};
      }
      const [{data:configRows,error:configError},{data:memberRows,error:memberError}] = await Promise.all([
        supabase.from("mat_promo_configs").select("config_key,config"),
        action==="getPromoInfo" ? supabase.from("mat_member_promos").select("user_id,promo_kind,config,active").eq("active",true) :
          supabase.from("mat_member_promos").select("user_id,promo_kind,config,active").eq("active",true)
      ]);
      if(configError) throw configError;
      if(memberError) throw memberError;
      const configs = new Map((configRows||[]).map((row:any)=>[String(row.config_key),row.config||{}]));
      // A request carrying a Firebase ID token is an authenticated request.
      // Never downgrade an invalid/stale signed-in session to a public visitor:
      // that silently hides Admin status and masks missing profile synchronization.
      const suppliedIdToken=String(payload.idToken||payload.firebaseIdToken||"").trim();
      let user:any=null;
      if (suppliedIdToken) user=await authenticate(payload);
      const adminRole = async (candidate:any) => {
        if(!candidate) return "";
        const email=String(candidate.email||"").trim().toLowerCase();
        const rootEmail=String(Deno.env.get("MAT_SUPER_ADMIN_EMAIL")||"").trim().toLowerCase();
        if(email && rootEmail && email===rootEmail) return "SUPER_ADMIN";
        if(!email) return "";
        const {data,error}=await supabase.from("mat_admin_members").select("role,status,suspended_until")
          .eq("email",email).maybeSingle();
        if(error) throw error;
        if(!data) return "";
        const status=String(data.status||"").toUpperCase();
        const suspendedUntil=data.suspended_until?Date.parse(data.suspended_until):0;
        if(status==="ACTIVE" || (status==="SUSPENDED" && Number.isFinite(suspendedUntil) && suspendedUntil<=Date.now())) {
          return String(data.role||"ADMIN").toUpperCase();
        }
        return "";
      };
      const memberFor = (candidate:any,kind:string) => (memberRows||[]).find((row:any)=>
        String(row.user_id)===String(candidate?.user_id||"") && String(row.promo_kind||"MEMBER").toUpperCase()===kind
      );
      const globalConfig:any = configs.get("global") || {};
      const fixedConfig:any = configs.get("fixed") || {};
      const memberRow=user?memberFor(user,"MEMBER"):null;
      const adminRow=user?memberFor(user,"ADMIN"):null;
      const memberConfig:any=memberRow?.config||{};
      const adminMemberConfig:any=adminRow?.config||{};
      const role=user?await adminRole(user):"";
      const isAdmin=!!role;
      if(action==="getPromoInfo") {
        if(!user) return json({success:true,visitor:true,publicCode:publicPromo.code,publicType:publicPromo.type,
          rewardPB:publicPromo.reward,promoPB:null,isAdmin:false,adminCode:"",assignedCode:""},200,origin);
        const effective = memberConfig.enabled!==false && memberConfig.code ? memberConfig :
          globalConfig.enabled!==false && globalConfig.code ? globalConfig : {};
        const fixed = isAdmin ? (adminMemberConfig.code?adminMemberConfig:fixedConfig) : {};
        const fixedEnabled = isAdmin && fixed.enabled!==false && !!fixed.code;
        return json({success:true,visitor:false,publicCode:publicPromo.code,publicType:publicPromo.type,
          rewardPB:Number(effective.rewardPB ?? publicPromo.reward),promoPB:Number(user.promo_pb||0),
          assignedCode:String(effective.code||""),assignedRewardPB:effective.rewardPB==null?null:Number(effective.rewardPB),
          isAdmin,adminCode:fixedEnabled?String(fixed.code||""):"",
          adminCodeEnabled:fixedEnabled,adminCodeRewardPB:fixedEnabled?Number(fixed.rewardPB||100000):null},200,origin);
      }

      const userForRedeem = await authenticate(payload);
      const code=String(payload.code||"").trim().toUpperCase();
      if(!code) throw new Error("Promo Code লিখুন।");
      let type="",periodKey="",reward=0,limitCount=0,limitPeriod="UNLIMITED";
      const memberCfg:any=memberFor(userForRedeem,"MEMBER")?.config||{};
      const adminCfg:any=memberFor(userForRedeem,"ADMIN")?.config||{};
      const roleForRedeem=await adminRole(userForRedeem);
      const fixed:any=configs.get("fixed")||{};
      const global:any=configs.get("global")||{};
      const matches=(cfg:any)=>cfg && cfg.enabled!==false && String(cfg.code||"").trim().toUpperCase()===code;
      if(code===publicPromo.code.toUpperCase()) {
        type=publicPromo.type.toUpperCase();
        periodKey=publicPromo.period;
        reward=publicPromo.reward;
        limitCount=1;
        limitPeriod=publicPromo.type==="weekly"?"WEEKLY":"DAILY";
      } else if(matches(memberCfg)) {
        type="MEMBER";reward=Number(memberCfg.rewardPB||0);limitCount=Number(memberCfg.limitCount||0);
        limitPeriod=String(memberCfg.limitPeriod||"DAILY").toUpperCase();
      } else if(matches(global)) {
        type="GLOBAL";reward=Number(global.rewardPB||0);limitCount=Number(global.limitCount||0);
        limitPeriod=String(global.limitPeriod||"DAILY").toUpperCase();
      } else if(roleForRedeem && (matches(adminCfg) || matches(fixed))) {
        const selected=matches(adminCfg)?adminCfg:fixed;
        type="ADMIN";reward=Number(selected.rewardPB||100000);limitCount=Number(selected.limitCount||0);
        limitPeriod=String(selected.limitPeriod||"UNLIMITED").toUpperCase();
      } else {
        throw new Error("এই Promo Code এখন valid নয়।");
      }
      if(!Number.isSafeInteger(reward)||reward<1) throw new Error("এই Promo Code-এর reward configuration সঠিক নয়।");
      if(!Number.isSafeInteger(limitCount)||limitCount<0) throw new Error("এই Promo Code-এর redemption limit সঠিক নয়।");
      if(!["DAILY","WEEKLY","MONTHLY","UNLIMITED"].includes(limitPeriod)) throw new Error("এই Promo Code-এর limit period সঠিক নয়।");
      const weekDay=new Date(dateKey+"T00:00:00Z").getUTCDay();
      const weekStart=new Date(dateKey+"T00:00:00Z");
      weekStart.setUTCDate(weekStart.getUTCDate()-((weekDay+1)%7));
      const weekKey=weekStart.toISOString().slice(0,10);
      const limitWindow=limitPeriod==="UNLIMITED"?"ALL":limitPeriod==="MONTHLY"?dateKey.slice(0,7):limitPeriod==="WEEKLY"?weekKey:dateKey;
      const codeHash=await sha256(code);
      const redemptionKey=crypto.randomUUID();
      const {data:redeemed,error:redeemError}=await supabase.rpc("mat_redeem_promo_atomic",{
        p_user_id:userForRedeem.user_id,p_code_hash:codeHash,p_redemption_key:redemptionKey,
        p_promo_type:type,p_period_key:periodKey,p_limit_period:limitPeriod,p_limit_window:limitWindow,
        p_limit_count:limitCount,p_reward_pb:reward,p_code:code
      });
      if(redeemError) throw redeemError;
      const {data:updated,error:profileError}=await supabase.from("mat_students").select("*")
        .eq("user_id",userForRedeem.user_id).single();
      if(profileError) throw profileError;
      return json({success:true,rewardPB:Number(redeemed.rewardPB||reward),promoPB:Number(redeemed.promoPB||0),
        user:publicProfile(updated,true)},200,origin);
    }

    if (["getNotificationState","saveNotificationState","deleteNotificationState"].includes(action)) {
      const user = await authenticate(payload);
      if (action === "getNotificationState") {
        const { data, error } = await supabase.from("mat_user_notification_states")
          .select("state,updated_at").eq("user_id",user.user_id).maybeSingle();
        if (error) throw error;
        return json({success:true,userId:user.user_id,state:data?.state || null,updatedAt:data?.updated_at || null},200,origin);
      }
      if (action === "deleteNotificationState") {
        const { error } = await supabase.from("mat_user_notification_states").delete().eq("user_id",user.user_id);
        if (error) throw error;
        return json({success:true,deleted:true},200,origin);
      }
      const input = payload.state;
      if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error("A notification state object is required.");
      if (new TextEncoder().encode(JSON.stringify(input)).length > 512 * 1024) {
        throw new Error("Notification state exceeds the 512 KB account limit.");
      }
      const state = {...input};
      for (const key of ["notifications","trash"]) {
        if (state[key] != null && !Array.isArray(state[key])) throw new Error("Invalid notification state: " + key);
        state[key] = Array.isArray(state[key]) ? state[key].slice(0,250) : [];
      }
      for (const key of ["deletedIds","restoredIds","purgedIds"]) {
        if (state[key] != null && !Array.isArray(state[key])) throw new Error("Invalid notification state: " + key);
        state[key] = Array.isArray(state[key]) ? state[key].map((v:any)=>String(v||"").slice(0,180)).filter(Boolean).slice(-1000) : [];
      }
      if (!state.trophyEvents || typeof state.trophyEvents !== "object" || Array.isArray(state.trophyEvents)) state.trophyEvents = {};
      const now = new Date().toISOString();
      const { error } = await supabase.from("mat_user_notification_states").upsert({
        user_id:user.user_id,state,updated_at:now
      },{onConflict:"user_id"});
      if (error) throw error;
      return json({success:true,saved:true,userId:user.user_id,updatedAt:now},200,origin);
    }

    const adminActions = [
      "adminListMembers","adminAddMember","adminRemoveMember","adminSuspendMember","adminReactivateMember",
      "adminPromoStatus","adminGetPromoConfig","adminListPromoTargets","adminSavePromoConfig",
      "adminSaveFixedPromoCode","adminSetUnlimitedEnabled","adminSaveMemberPromo","adminDeleteMemberPromo",
      "adminListPremiumNameAccess","adminSetPremiumNameAccess"
    ];
    if (adminActions.includes(action)) {
      const superActions = new Set([
        "adminAddMember","adminRemoveMember","adminSuspendMember","adminReactivateMember",
        "adminSaveFixedPromoCode","adminSetUnlimitedEnabled","adminListPremiumNameAccess","adminSetPremiumNameAccess"
      ]);
      const actor = await requireAdmin(payload, superActions.has(action));
      const now = new Date().toISOString();
      const rootEmail = String(Deno.env.get("MAT_SUPER_ADMIN_EMAIL") || "").trim().toLowerCase();

      if (action === "adminListMembers") {
        const { data: adminRows, error: adminError } = await supabase.from("mat_admin_members")
          .select("email,user_id,role,status,added_at,added_by,suspended_until,updated_at")
          .neq("status","REMOVED").order("added_at",{ascending:true});
        if (adminError) throw adminError;
        const emails = Array.from(new Set([rootEmail,...(adminRows||[]).map((row:any)=>String(row.email||"").trim().toLowerCase())].filter(Boolean)));
        const { data: profiles, error: profileError } = emails.length
          ? await supabase.from("mat_students").select("*").in("email",emails)
          : { data:[], error:null };
        if (profileError) throw profileError;
        const byEmail = new Map((profiles||[]).map((row:any)=>[String(row.email||"").trim().toLowerCase(),row]));
        const rootProfile = rootEmail ? byEmail.get(rootEmail) : null;
        const members:any[] = [{
          email:actor.isSuperAdmin ? rootEmail : "",
          role:"SUPER_ADMIN",status:"ACTIVE",suspendedUntil:"",
          userId:rootProfile?.user_id || "",websiteName:rootProfile?.name || "",
          profile:rootProfile ? publicProfile(rootProfile,false) : null
        }];
        for (const row of adminRows||[]) {
          const email = String(row.email||"").trim().toLowerCase();
          const profile = byEmail.get(email) || null;
          const storedStatus = String(row.status||"ACTIVE").toUpperCase();
          const until = row.suspended_until ? Date.parse(row.suspended_until) : NaN;
          const status = storedStatus==="SUSPENDED" && Number.isFinite(until) && until<=Date.now() ? "ACTIVE" : storedStatus;
          members.push({
            email:actor.isSuperAdmin ? email : "",
            role:String(row.role||"ADMIN").toUpperCase(),
            status,
            suspendedUntil:status==="SUSPENDED" ? row.suspended_until : "",
            userId:profile?.user_id || row.user_id || "",
            websiteName:profile?.name || "",
            profile:profile ? publicProfile(profile,false) : null
          });
        }
        return json({success:true,canManage:actor.isSuperAdmin,members},200,origin);
      }

      if (action === "adminAddMember") {
        const email = String(payload.email||"").trim().toLowerCase();
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error("Valid registered email required.");
        if (email===rootEmail) throw new Error("Already Super Admin.");
        const {data:target,error:targetError} = await supabase.from("mat_students")
          .select("user_id,email,account_type").ilike("email",email).maybeSingle();
        if (targetError) throw targetError;
        if (!target || String(target.account_type||"").toUpperCase()!=="REGISTERED") {
          throw new Error("এই email দিয়ে আগে website-এ একবার sign in করতে হবে।");
        }
        const {error} = await supabase.from("mat_admin_members").upsert({
          email,user_id:target.user_id,role:"ADMIN",status:"ACTIVE",suspended_until:null,
          added_by:actor.user.user_id,updated_by:actor.user.user_id,updated_at:now
        },{onConflict:"email"});
        if (error) throw error;
        await recordAdminAudit(actor,"ADMIN_MEMBER_ADDED",target.user_id,{email});
        return json({success:true,verified:true,email,status:"ACTIVE"},200,origin);
      }

      if (action === "adminRemoveMember" || action === "adminSuspendMember" || action === "adminReactivateMember") {
        const email = String(payload.email||"").trim().toLowerCase();
        if (!email || email===rootEmail) throw new Error("Super Admin cannot be changed.");
        const {data:target,error:targetError} = await supabase.from("mat_admin_members")
          .select("email,user_id,role,status").eq("email",email).maybeSingle();
        if (targetError) throw targetError;
        if (!target || String(target.role||"").toUpperCase()==="SUPER_ADMIN" || String(target.status||"").toUpperCase()==="REMOVED") {
          throw new Error("Active Admin Member not found.");
        }
        let update:any = {updated_by:actor.user.user_id,updated_at:now};
        let event = "";
        if (action==="adminRemoveMember") {
          update.status="REMOVED"; update.suspended_until=null; event="ADMIN_MEMBER_REMOVED";
        } else if (action==="adminSuspendMember") {
          const minutes = Number(payload.durationMinutes);
          if (!Number.isSafeInteger(minutes) || minutes<1 || minutes>525600) {
            throw new Error("Suspension must be between 1 minute and 365 days.");
          }
          update.status="SUSPENDED";
          update.suspended_until=new Date(Date.now()+minutes*60000).toISOString();
          event="ADMIN_MEMBER_SUSPENDED";
        } else {
          update.status="ACTIVE"; update.suspended_until=null; event="ADMIN_MEMBER_REACTIVATED";
        }
        const {error} = await supabase.from("mat_admin_members").update(update).eq("email",email);
        if (error) throw error;
        await recordAdminAudit(actor,event,target.user_id,{email,...update});
        return json({
          success:true,verified:true,email,status:update.status,
          ...(update.suspended_until?{suspendedUntil:update.suspended_until}:{})
        },200,origin);
      }

      if (action === "adminPromoStatus") {
        const {count,error} = await supabase.from("mat_promo_redemptions")
          .select("id",{count:"exact",head:true});
        if (error) throw error;
        const fixed = await supabase.from("mat_promo_configs").select("config")
          .eq("config_key","fixed").maybeSingle();
        if (fixed.error) throw fixed.error;
        const fixedConfig:any = fixed.data?.config || {};
        const parts = new Intl.DateTimeFormat("en-US",{
          timeZone:"Asia/Dhaka",year:"numeric",month:"2-digit",day:"2-digit",weekday:"short"
        }).formatToParts(new Date());
        const part = (name:string) => parts.find(x=>x.type===name)?.value || "";
        const year=part("year"),month=part("month"),day=part("day"),weekday=part("weekday");
        const names=["JAN","FEB","MAR","APR","MAY","JUN","JUL","AUG","SEP","OCT","NOV","DEC"];
        let publicCode="",publicType="daily",publicRewardPB=200;
        if (weekday==="Sat") {
          const end=new Date(year+"-"+month+"-"+day+"T00:00:00Z"); end.setUTCDate(end.getUTCDate()+6);
          publicCode="WEEK "+day+" "+names[Number(month)-1]+" - "+String(end.getUTCDate()).padStart(2,"0")+" "+names[end.getUTCMonth()];
          publicType="weekly"; publicRewardPB=800;
        } else publicCode="DAILY "+day+"-"+month+"-"+year;
        return json({success:true,publicCode,publicType,publicRewardPB,redemptions:Number(count||0),
          unlimitedEnabled:fixedConfig.enabled!==false},200,origin);
      }

      if (action === "adminGetPromoConfig") {
        const {data,error} = await supabase.from("mat_promo_configs").select("config_key,config");
        if (error) throw error;
        const configs = new Map((data||[]).map((row:any)=>[String(row.config_key),row.config||{}]));
        const global:any = configs.get("global") || {};
        const fixed:any = configs.get("fixed") || {};
        return json({success:true,canManage:actor.isSuperAdmin,
          global:{
            code:String(global.code||""),
            rewardPB:global.rewardPB==null?"":Number(global.rewardPB),
            limitCount:global.limitCount==null?"":Number(global.limitCount),
            limitPeriod:promoPeriod(global.limitPeriod,"DAILY"),
            enabled:global.enabled!==false
          },
          fixedCode:actor.isSuperAdmin?String(fixed.code||""):"",
          fixedRewardPB:actor.isSuperAdmin?Number(fixed.rewardPB??100000):null,
          fixedLimitCount:actor.isSuperAdmin?Number(fixed.limitCount??0):null,
          fixedLimitPeriod:actor.isSuperAdmin?promoPeriod(fixed.limitPeriod,"UNLIMITED"):"",
          fixedEnabled:actor.isSuperAdmin?fixed.enabled!==false:false
        },200,origin);
      }

      if (action === "adminListPromoTargets") {
        const {data:students,error:studentError} = await supabase.from("mat_students")
          .select("user_id,name,email,account_type").eq("account_type","REGISTERED")
          .order("name",{ascending:true}).limit(2000);
        if (studentError) throw studentError;
        const ids=(students||[]).map((row:any)=>String(row.user_id));
        const [{data:promos,error:promoError},{data:admins,error:adminError}] = await Promise.all([
          ids.length ? supabase.from("mat_member_promos").select("user_id,promo_kind,config,active").in("user_id",ids).eq("active",true) : {data:[],error:null},
          supabase.from("mat_admin_members").select("email,role,status,suspended_until").neq("status","REMOVED")
        ]);
        if (promoError) throw promoError; if (adminError) throw adminError;
        const adminEmails=new Set((admins||[]).filter((row:any)=>{
          const status=String(row.status||"").toUpperCase();
          const until=row.suspended_until?Date.parse(row.suspended_until):NaN;
          return status==="ACTIVE" || (status==="SUSPENDED" && Number.isFinite(until) && until<=Date.now());
        }).map((row:any)=>String(row.email||"").toLowerCase()));
        const promoByKey=new Map((promos||[]).map((row:any)=>[String(row.user_id)+":"+String(row.promo_kind||"MEMBER").toUpperCase(),row.config||{}]));
        const members=(students||[]).map((student:any)=>{
          const isAdmin=adminEmails.has(String(student.email||"").toLowerCase()) ||
            (!!rootEmail && String(student.email||"").toLowerCase()===rootEmail);
          const reveal=!isAdmin || actor.isSuperAdmin;
          const config:any=promoByKey.get(String(student.user_id)+":"+(isAdmin?"ADMIN":"MEMBER"))||{};
          const hasOverride=reveal && Object.keys(config).length>0;
          return {
            userId:String(student.user_id),name:String(student.name||""),email:String(student.email||""),
            isAdmin,code:reveal?String(config.code||""):"",
            rewardPB:reveal?(config.rewardPB==null?"":config.rewardPB):"",
            limitCount:reveal?(config.limitCount==null?"":config.limitCount):"",
            limitPeriod:reveal?String(config.limitPeriod||""):"",
            enabled:reveal?config.enabled!==false:true,hasOverride
          };
        });
        return json({success:true,members},200,origin);
      }

      if (action === "adminSavePromoConfig" || action === "adminSaveFixedPromoCode") {
        if (action==="adminSaveFixedPromoCode" && !actor.isSuperAdmin) throw new Error("Only Super Admin can change the Admin-only Promo Code settings.");
        const isFixed=action==="adminSaveFixedPromoCode";
        const code=isFixed ? validateCustomPromoCode(payload.code,false) : validateCustomPromoCode(payload.code,true);
        if (isFixed && (code.length<3 || code.length>80)) throw new Error("Admin-only Promo Code must be 3–80 characters.");
        const rewardPB=promoNonNegativeInt(payload.rewardPB,isFixed?"Master Admin Reward PB":"Reward PB",!isFixed);
        const limitCount=promoNonNegativeInt(payload.limitCount,isFixed?"Master Admin redemption limit":"Redemption limit",!isFixed);
        const limitPeriod=promoPeriod(payload.limitPeriod,isFixed?"UNLIMITED":"DAILY");
        const enabled=payload.enabled!==false && String(payload.enabled).toLowerCase()!=="false";
        const configKey=isFixed?"fixed":"global";
        const config={code,rewardPB,limitCount,limitPeriod,enabled};
        const {error}=await supabase.from("mat_promo_configs").upsert({
          config_key:configKey,config,updated_by:actor.user.user_id,updated_at:now
        },{onConflict:"config_key"});
        if (error) throw error;
        await recordAdminAudit(actor,isFixed?"ADMIN_FIXED_PROMO_SAVED":"ADMIN_GLOBAL_PROMO_SAVED","",{configKey,...config});
        return json({success:true,verified:true,config,...(isFixed?{code}:{global:config})},200,origin);
      }

      if (action === "adminSetUnlimitedEnabled") {
        if (!actor.isSuperAdmin) throw new Error("Only Super Admin can change this setting.");
        const enabled=payload.enabled===true || String(payload.enabled).toLowerCase()==="true";
        const {data:old,error:readError}=await supabase.from("mat_promo_configs").select("config")
          .eq("config_key","fixed").maybeSingle();
        if (readError) throw readError;
        const config={...(old?.config||{}),enabled};
        const {error}=await supabase.from("mat_promo_configs").upsert({
          config_key:"fixed",config,updated_by:actor.user.user_id,updated_at:now
        },{onConflict:"config_key"});
        if (error) throw error;
        await recordAdminAudit(actor,"ADMIN_FIXED_PROMO_TOGGLED","",{enabled});
        return json({success:true,verified:true,enabled},200,origin);
      }

      if (action === "adminSaveMemberPromo" || action === "adminDeleteMemberPromo") {
        const userId=String(payload.userId||"").trim();
        if (!userId) throw new Error("Select a registered member.");
        const {data:target,error:targetError}=await supabase.from("mat_students")
          .select("user_id,name,email,account_type").eq("user_id",userId).maybeSingle();
        if (targetError) throw targetError;
        if (!target || String(target.account_type||"").toUpperCase()!=="REGISTERED") {
          throw new Error("Registered member not found.");
        }
        const targetRole=await activeAdminRole(target.email);
        const promoKind=targetRole?"ADMIN":"MEMBER";
        if (targetRole && !actor.isSuperAdmin) throw new Error("Only Super Admin can edit Admin-only Promo Code settings.");
        const {data:existingRows,error:existingError}=await supabase.from("mat_member_promos")
          .select("id,promo_code_hash,config,active").eq("user_id",userId).eq("promo_kind",promoKind)
          .order("id",{ascending:false}).limit(10);
        if (existingError) throw existingError;
        const existing=(existingRows||[]).find((row:any)=>row.active) || (existingRows||[])[0] || null;
        if (action==="adminDeleteMemberPromo") {
          if (existing) {
            const {error}=await supabase.from("mat_member_promos").update({
              active:false,config:{},updated_by:actor.user.user_id,updated_at:now
            }).eq("id",existing.id);
            if (error) throw error;
          }
          await recordAdminAudit(actor,promoKind==="ADMIN"?"ADMIN_OVERRIDE_REMOVED":"MEMBER_PROMO_OVERRIDE_REMOVED",userId,{promoKind});
          return json({success:true,verified:true,userId},200,origin);
        }
        const code=validateCustomPromoCode(payload.code,true);
        const rewardPB=promoNonNegativeInt(payload.rewardPB,"Reward PB",true);
        const limitCount=promoNonNegativeInt(payload.limitCount,"Redemption limit",true);
        const period=String(payload.limitPeriod||"").trim()?promoPeriod(payload.limitPeriod):"";
        const enabled=payload.enabled!==false && String(payload.enabled).toLowerCase()!=="false";
        const config={code,rewardPB,limitCount,limitPeriod:period,enabled};
        const codeHash=await sha256(code || ("mat-promo-override:"+promoKind+":"+userId));
        if (existing) {
          const {error}=await supabase.from("mat_member_promos").update({
            promo_code_hash:codeHash,config,active:true,updated_by:actor.user.user_id,updated_at:now
          }).eq("id",existing.id);
          if (error) throw error;
        } else {
          const {error}=await supabase.from("mat_member_promos").insert({
            user_id:userId,promo_kind:promoKind,promo_code_hash:codeHash,target_email:target.email,
            config,active:true,updated_by:actor.user.user_id
          });
          if (error) throw error;
        }
        await recordAdminAudit(actor,promoKind==="ADMIN"?"ADMIN_OVERRIDE_SAVED":"MEMBER_PROMO_OVERRIDE_SAVED",userId,{promoKind,config});
        return json({success:true,verified:true,userId,isAdmin:promoKind==="ADMIN"},200,origin);
      }

      if (action === "adminListPremiumNameAccess") {
        if (!actor.isSuperAdmin) throw new Error("Only Super Admin can view Premium Name access.");
        const {data:access,error} = await supabase.from("mat_premium_name_access")
          .select("user_id,email,name_snapshot,status,granted_at,granted_by").eq("status","ACTIVE")
          .order("granted_at",{ascending:false});
        if (error) throw error;
        return json({success:true,access:(access||[]).map((row:any)=>({
          userId:row.user_id,email:row.email||"",name:row.name_snapshot||"Student",status:row.status
        }))},200,origin);
      }

      if (action === "adminSetPremiumNameAccess") {
        if (!actor.isSuperAdmin) throw new Error("Only Super Admin can manage Premium Name access.");
        const userId=String(payload.userId||"").trim();
        if (!userId) throw new Error("Select a registered member.");
        const enabled=payload.enabled===true || String(payload.enabled).toLowerCase()==="true";
        const {data:target,error:targetError}=await supabase.from("mat_students")
          .select("user_id,email,name,account_type,public_profile").eq("user_id",userId).maybeSingle();
        if (targetError) throw targetError;
        if (!target || String(target.account_type||"").toUpperCase()!=="REGISTERED") throw new Error("Only registered members can receive Premium Name access.");
        const targetRole=await activeAdminRole(target.email);
        if (targetRole) throw new Error("Admin members already have automatic Golden Name access.");
        const email=String(target.email||"").trim().toLowerCase();
        if (!email) throw new Error("Member email is not available.");
        if (enabled) {
          const {data:duplicate,error:duplicateError}=await supabase.from("mat_premium_name_access")
            .select("user_id").eq("status","ACTIVE").eq("email",email).neq("user_id",userId).maybeSingle();
          if (duplicateError) throw duplicateError;
          if (duplicate) throw new Error("Premium Name access is already assigned to another account with this email.");
        }
        const {data:previous,error:previousError}=await supabase.from("mat_premium_name_access")
          .select("granted_at,granted_by").eq("user_id",userId).maybeSingle();
        if (previousError) throw previousError;
        const {error:accessError}=await supabase.from("mat_premium_name_access").upsert({
          user_id:userId,email,name_snapshot:String(target.name||"Student"),status:enabled?"ACTIVE":"REVOKED",
          granted_at:previous?.granted_at || now,granted_by:previous?.granted_by || actor.user.user_id,
          updated_by:actor.user.user_id,updated_at:now
        },{onConflict:"user_id"});
        if (accessError) throw accessError;
        const profile={...(target.public_profile||{}),isGoldName:enabled};
        const {data:saved,error:profileError}=await supabase.from("mat_students")
          .update({public_profile:profile,updated_at:now}).eq("user_id",userId).select("*").single();
        if (profileError) throw profileError;
        await recordAdminAudit(actor,enabled?"GOLDEN_NAME_GRANTED":"GOLDEN_NAME_REVOKED",userId,{email});
        return json({success:true,verified:true,enabled,user:publicProfile(saved,true)},200,origin);
      }
    }

    if (action === "adminBootstrapStatus") {
      const user = await authenticate(payload);
      const email = String(user.email || "").trim().toLowerCase();
      const rootEmail = String(Deno.env.get("MAT_SUPER_ADMIN_EMAIL") || "").trim().toLowerCase();
      if (email && rootEmail && email === rootEmail) {
        return json({success:true,isAdmin:true,isSuperAdmin:true,role:"SUPER_ADMIN"},200,origin);
      }
      if (!email) {
        return json({success:true,isAdmin:false,isSuperAdmin:false,role:null},200,origin);
      }
      const {data,error} = await supabase.from("mat_admin_members")
        .select("role,status,suspended_until,user_id")
        .eq("email",email).maybeSingle();
      if (error) throw error;
      const status = String(data?.status || "").toUpperCase();
      const suspendedUntil = data?.suspended_until ? Date.parse(data.suspended_until) : 0;
      const active = status === "ACTIVE" ||
        (status === "SUSPENDED" && Number.isFinite(suspendedUntil) && suspendedUntil > 0 && suspendedUntil <= Date.now());
      const role = active ? String(data?.role || "ADMIN").toUpperCase() : "";
      return json({
        success:true,
        isAdmin:!!role,
        isSuperAdmin:role === "SUPER_ADMIN",
        role:role || null
      },200,origin);
    }

    if (action === "getActivityNotifications") {
      const user = await authenticate(payload);
      const limit = Math.min(100, Math.max(1, Number(payload.limit) || 50));
      const { data, error } = await supabase.from("mat_activity_events")
        .select("event_id,user_id,event_type,message,notification_status,metadata,source_event_key,created_at")
        .eq("recipient_user_id", user.user_id)
        .order("created_at", { ascending: false })
        .limit(limit);
      if (error) throw error;
      return json({ success:true, events:data || [] }, 200, origin);
    }

    if (["profile","getProfile","progress","getProgress","updateProfile","saveProfile","submitExam","recordExam","gameEnd","getAccountSettings","saveAccountSettings","setGoldNameVisibility","syncStreak"].includes(action)) {
      const user = await authenticate(payload);
      if (action === "profile" || action === "getProfile") {
        const { data: latest, error } = await supabase.from("mat_students").select("*").eq("user_id",user.user_id).single();
        if (error) throw error;
        return json({ success: true, user: publicProfile(latest) }, 200, origin);
      }
      if (action === "getAccountSettings") {
        return json({success:true,settings:user.account_settings || {}},200,origin);
      }
      if (action === "saveAccountSettings") {
        const settings = {...(user.account_settings || {}),includePendingFriends:payload.includePendingFriends === true};
        const { data:saved,error } = await supabase.from("mat_students").update({
          account_settings:settings,updated_at:new Date().toISOString()
        }).eq("user_id",user.user_id).select("*").single();
        if (error) throw error;
        return json({success:true,settings,user:publicProfile(saved)},200,origin);
      }
      if (action === "setGoldNameVisibility") {
        const current = user.public_profile || {};
        if (current.isGoldName !== true) throw new Error("Golden Name access required.");
        const extra = {...current,showGoldName:payload.showGoldName === true};
        const { data:saved,error } = await supabase.from("mat_students").update({
          public_profile:extra,updated_at:new Date().toISOString()
        }).eq("user_id",user.user_id).select("*").single();
        if (error) throw error;
        return json({success:true,showGoldName:extra.showGoldName,user:publicProfile(saved)},200,origin);
      }
      if (action === "syncStreak") {
        const supplied = Array.isArray(payload.streakActivityDates) ? payload.streakActivityDates : [];
        const dates = Array.from(new Set(supplied.map((v:any)=>String(v||"").slice(0,10))
          .filter((v:string)=>/^\\d{4}-\\d{2}-\\d{2}$/.test(v)))).sort().slice(-366);
        const today = new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Dhaka"}).format(new Date());
        const lastDate = dates.length ? dates[dates.length-1] : "";
        let cursor = dates.includes(today) ? today : lastDate;
        let streak = 0;
        if (cursor) {
          const set = new Set(dates);
          while (set.has(cursor)) {
            streak++;
            const d = new Date(cursor+"T12:00:00+06:00");
            d.setDate(d.getDate()-1);
            cursor = new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Dhaka"}).format(d);
          }
        }
        const highestStreak = Math.max(Number(user.highest_streak||0),Number(payload.highestStreak||0),streak);
        const { data:saved,error } = await supabase.from("mat_students").update({
          streak,highest_streak:highestStreak,last_streak_activity_date:lastDate || null,
          streak_activity_dates:dates,last_seen_at:new Date().toISOString(),updated_at:new Date().toISOString()
        }).eq("user_id",user.user_id).select("*").single();
        if (error) throw error;
        return json({success:true,synced:true,streak,highestStreak,lastStreakActivityDate:lastDate,
          streakActivityDates:dates,user:publicProfile(saved)},200,origin);
      }
      if (action === "progress" || action === "getProgress") {
        const [{ data: latest, error: profileError }, { data: attempts, error: attemptsError }] = await Promise.all([
          supabase.from("mat_students").select("*").eq("user_id",user.user_id).single(),
          supabase.from("mat_exam_attempts").select("attempt_id,exam_mode,subject,exam_year,time_used_seconds,total_questions,correct,wrong,score,question_ids,submitted_at")
            .eq("user_id",user.user_id).order("submitted_at",{ascending:false}).limit(500)
        ]);
        if (profileError) throw profileError; if (attemptsError) throw attemptsError;
        const rows = (attempts || []).map((a: any) => ({
          attemptId:a.attempt_id, date:new Date(a.submitted_at).toLocaleDateString("en-CA",{timeZone:"Asia/Dhaka"}),
          mode:a.exam_mode, subject:a.subject, year:a.exam_year || "", score:Number(a.score || 0).toFixed(2),
          total:a.total_questions, accuracy:(a.correct+a.wrong ? (a.correct/(a.correct+a.wrong)*100).toFixed(1)+"%" : "0.0%"),
          timeUsed:String(Math.floor(a.time_used_seconds/60)).padStart(2,"0")+":"+String(a.time_used_seconds%60).padStart(2,"0"),
          questionIds:Array.isArray(a.question_ids)?a.question_ids:[],correct:a.correct,wrong:a.wrong,submittedAt:a.submitted_at
        }));
        return json({ success:true,user:publicProfile(latest),attempts:rows,completedExams:rows.length,source:"Supabase" },200,origin);
      }
      if (action === "updateProfile" || action === "saveProfile") {
        const current = user.public_profile || {};
        const extra = { ...current };
        const update: Record<string, any> = { updated_at:new Date().toISOString(),last_seen_at:new Date().toISOString() };
        for (const key of ["name","college","batch","avatar"]) {
          if (Object.prototype.hasOwnProperty.call(payload,key)) {
            const max = key==="name"?80:key==="college"?120:key==="batch"?40:500;
            let value = String(payload[key] ?? "").replace(/[\u0000-\u001f\u007f]/g,"").trim().slice(0,max);
            if (key==="name" && value.length<2) throw new Error("Name must contain at least 2 characters.");
            update[key] = value;
          }
        }
        if (Object.prototype.hasOwnProperty.call(payload,"mobile")) {
          update.mobile = String(payload.mobile ?? "").replace(/[^0-9+() -]/g,"").trim().slice(0,24);
        }
        if (Object.prototype.hasOwnProperty.call(payload,"bloodGroup")) {
          const bloodGroup = String(payload.bloodGroup ?? "").trim().toUpperCase().slice(0,20);
          if (bloodGroup && !["A+","A-","B+","B-","AB+","AB-","O+","O-"].includes(bloodGroup)) {
            throw new Error("Choose a valid blood group or leave it blank.");
          }
          update.blood_group = bloodGroup;
        }
        const fieldMap: Record<string,string> = { bio:"bio",address:"address",showBio:"showBio",showAddress:"showAddress",interests:"interests",status:"status",statusExpiresAt:"statusExpiresAt",showStudySummary:"showStudySummary" };
        for (const [input,output] of Object.entries(fieldMap)) {
          if (Object.prototype.hasOwnProperty.call(payload,input)) extra[output] = payload[input];
        }
        update.public_profile = extra;
        const { data: saved, error } = await supabase.from("mat_students").update(update).eq("user_id",user.user_id).select("*").single();
        if (error) throw error;
        return json({ success:true,user:publicProfile(saved) },200,origin);
      }
      const attemptId = String(payload.attemptId || payload.AttemptID || payload.gameId || "").trim().slice(0,160);
      const total = Number(payload.totalQuestions ?? payload.total ?? payload.catches ?? 0);
      const correct = Number(payload.correctCount ?? payload.correctCatches ?? payload.correct ?? 0);
      const wrong = Number(payload.wrongCount ?? payload.wrongCatches ?? payload.wrong ?? 0);
      const timeText = String(payload.timeUsed || "");
      let seconds = Number(payload.timeUsedSeconds || 0);
      if (!seconds && /^\d{1,4}:\d{2}$/.test(timeText)) { const parts=timeText.split(":").map(Number); seconds=parts[0]*60+parts[1]; }
      if (!attemptId) throw new Error("A unique attemptId is required.");
      const { data: reward, error } = await supabase.rpc("mat_submit_exam", {
        p_user_id:user.user_id,p_attempt_id:attemptId,p_exam_mode:String(payload.examMode || payload.mode || "Exam").slice(0,60),
        p_subject:String(payload.subject || "").slice(0,80),p_exam_year:String(payload.year || "").slice(0,40),
        p_time_used_seconds:Math.max(0,Math.floor(seconds)),p_total:Math.floor(total),p_correct:Math.floor(correct),p_wrong:Math.floor(wrong),
        p_question_ids:Array.isArray(payload.questionIds)?payload.questionIds.slice(0,1000):[],
        p_source_payload:{client:"web",submittedAt:new Date().toISOString()}
      });
      if (error) throw error;
      return json(reward,200,origin);
    }


    const guestAdminActions = [
      "adminListGuestDeletionTargets","adminCreateGuestDeletionRequest","adminListGuestDeletionRequests",
      "adminResolveGuestDeletionRequest","adminExtendGuestDeletion","adminCancelGuestDeletion",
      "adminListGuestDeletionAudit","adminDeleteGuestDeletionAudit"
    ];
    if (guestAdminActions.includes(action)) {
      const superOnly = new Set([
        "adminListGuestDeletionRequests","adminResolveGuestDeletionRequest","adminExtendGuestDeletion",
        "adminCancelGuestDeletion","adminListGuestDeletionAudit","adminDeleteGuestDeletionAudit"
      ]);
      const actor = await requireAdmin(payload, superOnly.has(action));
      const now = new Date();
      const nowIso = now.toISOString();

      if (action === "adminListGuestDeletionTargets") {
        const { data, error } = await supabase.from("mat_students")
          .select("user_id,name,college,batch,avatar,account_type,public_profile,guest_deletion_requested_at,guest_deletion_scheduled_at,guest_deletion_reason,last_seen_at,updated_at")
          .eq("account_type","GUEST").order("last_seen_at",{ascending:false}).limit(1000);
        if (error) throw error;
        const guests = (data || []).map((row:any) => ({
          userId:String(row.user_id),
          name:String(row.name || "Guest Student"),
          deletionPending:!!row.guest_deletion_scheduled_at,
          scheduledAt:row.guest_deletion_scheduled_at || "",
          reason:String(row.guest_deletion_reason || ""),
          profile:publicProfile(row,false)
        }));
        return json({success:true,guests},200,origin);
      }

      if (action === "adminCreateGuestDeletionRequest") {
        const userId = String(payload.userId || "").trim().slice(0,160);
        const reason = String(payload.reason || "").replace(/[\\u0000-\\u001f\\u007f]/g,"").trim().slice(0,500);
        if (!userId) throw new Error("Choose a Guest account.");
        if (reason.length < 5) throw new Error("A reason of at least 5 characters is required.");
        const {data:target,error:targetError} = await supabase.from("mat_students")
          .select("user_id,name,account_type,guest_deletion_scheduled_at").eq("user_id",userId).maybeSingle();
        if (targetError) throw targetError;
        if (!target || String(target.account_type || "").toUpperCase() !== "GUEST") throw new Error("Guest account not found.");
        if (target.guest_deletion_scheduled_at) throw new Error("This Guest account already has a deletion schedule.");
        const requestId = crypto.randomUUID();
        const {data:existing,error:existingError} = await supabase.from("mat_guest_deletion_requests")
          .select("request_id").eq("target_user_id",userId).eq("status","PENDING").maybeSingle();
        if (existingError) throw existingError;
        if (existing) throw new Error("A pending deletion request already exists for this Guest account.");
        const {error:insertError} = await supabase.from("mat_guest_deletion_requests").insert({
          request_id:requestId,target_user_id:userId,status:"PENDING",requested_by:actor.user.user_id,
          requested_at:nowIso,reason,metadata:{source:"admin-review",actorEmail:actor.email,actorRole:actor.role}
        });
        if (insertError) throw insertError;
        try {
          const {error:auditError} = await supabase.from("mat_guest_deletion_audit").insert({
            event_id:"evt_"+crypto.randomUUID(),target_user_id:userId,event:"ADMIN_DELETION_REQUESTED",
            actor_email:actor.email,actor_role:actor.role,event_at:nowIso,notes:reason,
            metadata:{requestId,requestedBy:actor.user.user_id}
          });
          if (auditError) throw auditError;
        } catch (auditError) {
          await supabase.from("mat_guest_deletion_requests").delete().eq("request_id",requestId).eq("status","PENDING");
          throw auditError;
        }
        return json({success:true,verified:true,requestId,status:"PENDING"},200,origin);
      }

      if (action === "adminListGuestDeletionRequests") {
        const {data:requests,error} = await supabase.from("mat_guest_deletion_requests")
          .select("request_id,target_user_id,status,requested_by,requested_at,reason,reviewed_by,reviewed_at,decision,scheduled_at,metadata")
          .eq("status","PENDING").order("requested_at",{ascending:true}).limit(500);
        if (error) throw error;
        const ids=Array.from(new Set((requests||[]).map((row:any)=>String(row.target_user_id))));
        const [{data:profiles,error:profileError},{data:actors,error:actorError}] = await Promise.all([
          ids.length ? supabase.from("mat_students").select("user_id,name,college,batch,avatar,account_type,public_profile").in("user_id",ids) : {data:[],error:null},
          supabase.from("mat_students").select("user_id,name,email").in("user_id",Array.from(new Set((requests||[]).map((row:any)=>String(row.requested_by)))))
        ]);
        if (profileError) throw profileError;
        if (actorError) throw actorError;
        const profileById=new Map((profiles||[]).map((row:any)=>[String(row.user_id),row]));
        const actorById=new Map((actors||[]).map((row:any)=>[String(row.user_id),row]));
        const mapped=(requests||[]).map((row:any)=>{
          const profile=profileById.get(String(row.target_user_id)) || null;
          const requestedBy=actorById.get(String(row.requested_by)) || null;
          return {
            requestId:String(row.request_id),userId:String(row.target_user_id),status:String(row.status),
            requestedBy:String(requestedBy?.name || requestedBy?.email || row.requested_by),
            requestedAt:row.requested_at,reason:String(row.reason || ""),
            name:String(profile?.name || "Guest Student"),
            profile:profile ? publicProfile(profile,false) : null
          };
        });
        return json({success:true,requests:mapped},200,origin);
      }

      if (action === "adminResolveGuestDeletionRequest") {
        const requestId=String(payload.requestId || "").trim().slice(0,160);
        const decision=String(payload.decision || "").trim().toUpperCase();
        if (!requestId || !["APPROVE","REJECT"].includes(decision)) throw new Error("Choose a valid deletion request decision.");
        const {data:req,error:reqError}=await supabase.from("mat_guest_deletion_requests")
          .select("*").eq("request_id",requestId).eq("status","PENDING").maybeSingle();
        if (reqError) throw reqError;
        if (!req) throw new Error("Pending Guest deletion request not found.");
        const {data:target,error:targetError}=await supabase.from("mat_students")
          .select("user_id,account_type,guest_deletion_requested_at,guest_deletion_scheduled_at,guest_deletion_reason")
          .eq("user_id",req.target_user_id).maybeSingle();
        if (targetError) throw targetError;
        if (!target || String(target.account_type || "").toUpperCase() !== "GUEST") throw new Error("Target Guest account no longer exists.");
        const scheduledAt=decision==="APPROVE" ? new Date(now.getTime()+2*60*60*1000).toISOString() : null;
        const requestUpdate:any={
          status:decision==="APPROVE"?"APPROVED":"REJECTED",reviewed_by:actor.user.user_id,
          reviewed_at:nowIso,decision,scheduled_at:scheduledAt,updated_at:nowIso
        };
        if (decision==="APPROVE") {
          const {error:updateStudentError}=await supabase.from("mat_students").update({
            guest_deletion_requested_at:nowIso,guest_deletion_scheduled_at:scheduledAt,
            guest_deletion_reason:String(req.reason || "").slice(0,500),updated_at:nowIso,last_seen_at:nowIso
          }).eq("user_id",req.target_user_id).eq("account_type","GUEST");
          if (updateStudentError) throw updateStudentError;
        }
        const {data:updatedRequest,error:updateRequestError}=await supabase.from("mat_guest_deletion_requests")
          .update(requestUpdate).eq("request_id",requestId).eq("status","PENDING").select("request_id").maybeSingle();
        if (updateRequestError || !updatedRequest) {
          if (decision==="APPROVE") await supabase.from("mat_students").update({
            guest_deletion_requested_at:target.guest_deletion_requested_at || null,
            guest_deletion_scheduled_at:target.guest_deletion_scheduled_at || null,
            guest_deletion_reason:target.guest_deletion_reason || "",updated_at:nowIso
          }).eq("user_id",req.target_user_id);
          if (updateRequestError) throw updateRequestError;
          throw new Error("This Guest deletion request was already reviewed. Refresh the queue.");
        }
        try {
          const {error:auditError}=await supabase.from("mat_guest_deletion_audit").insert({
            event_id:"evt_"+crypto.randomUUID(),target_user_id:req.target_user_id,
            event:decision==="APPROVE"?"ADMIN_DELETION_APPROVED":"ADMIN_DELETION_REJECTED",
            actor_email:actor.email,actor_role:actor.role,event_at:nowIso,
            previous_deadline:target.guest_deletion_scheduled_at || null,new_deadline:scheduledAt,
            notes:String(req.reason || ""),metadata:{requestId,decision}
          });
          if (auditError) throw auditError;
        } catch (auditError) {
          await supabase.from("mat_guest_deletion_requests").update({
            status:"PENDING",reviewed_by:null,reviewed_at:null,decision:null,scheduled_at:null,updated_at:nowIso
          }).eq("request_id",requestId);
          if (decision==="APPROVE") await supabase.from("mat_students").update({
            guest_deletion_requested_at:target.guest_deletion_requested_at || null,
            guest_deletion_scheduled_at:target.guest_deletion_scheduled_at || null,
            guest_deletion_reason:target.guest_deletion_reason || "",updated_at:nowIso
          }).eq("user_id",req.target_user_id);
          throw auditError;
        }
        return json({success:true,verified:true,requestId,decision,scheduledAt},200,origin);
      }

      if (action === "adminExtendGuestDeletion") {
        const userId=String(payload.userId || "").trim().slice(0,160);
        const minutes=Number(payload.extensionMinutes);
        const reason=String(payload.reason || "").replace(/[\\u0000-\\u001f\\u007f]/g,"").trim().slice(0,500);
        if (!userId || !Number.isSafeInteger(minutes) || minutes<1 || minutes>525600) throw new Error("Extension must be between 1 minute and 365 days.");
        if (reason.length<5) throw new Error("A reason of at least 5 characters is required.");
        const {data:target,error:targetError}=await supabase.from("mat_students")
          .select("user_id,account_type,guest_deletion_scheduled_at").eq("user_id",userId).maybeSingle();
        if (targetError) throw targetError;
        const deadline=Date.parse(target?.guest_deletion_scheduled_at || "");
        if (!target || String(target.account_type || "").toUpperCase()!=="GUEST" || !Number.isFinite(deadline) || deadline<=now.getTime()) {
          throw new Error("An active approved Guest deletion schedule was not found.");
        }
        const nextDeadline=new Date(deadline+minutes*60000).toISOString();
        const {error:updateError}=await supabase.from("mat_students").update({
          guest_deletion_scheduled_at:nextDeadline,updated_at:nowIso,last_seen_at:nowIso
        }).eq("user_id",userId).eq("account_type","GUEST");
        if (updateError) throw updateError;
        const {data:req,error:reqError}=await supabase.from("mat_guest_deletion_requests")
          .select("request_id,scheduled_at,status,decision").eq("target_user_id",userId)
          .in("status",["APPROVED","PENDING"]).order("reviewed_at",{ascending:false}).limit(1).maybeSingle();
        if (reqError) throw reqError;
        if (req) {
          const {error:updateRequestError}=await supabase.from("mat_guest_deletion_requests")
            .update({scheduled_at:nextDeadline,updated_at:nowIso}).eq("request_id",req.request_id);
          if (updateRequestError) {
            await supabase.from("mat_students").update({guest_deletion_scheduled_at:target.guest_deletion_scheduled_at,updated_at:nowIso}).eq("user_id",userId);
            throw updateRequestError;
          }
        }
        const {error:auditError}=await supabase.from("mat_guest_deletion_audit").insert({
          event_id:"evt_"+crypto.randomUUID(),target_user_id:userId,event:"ADMIN_DELETION_EXTENDED",
          actor_email:actor.email,actor_role:actor.role,event_at:nowIso,
          previous_deadline:target.guest_deletion_scheduled_at,new_deadline:nextDeadline,
          notes:reason,metadata:{extensionMinutes:minutes}
        });
        if (auditError) {
          await supabase.from("mat_students").update({
            guest_deletion_scheduled_at:target.guest_deletion_scheduled_at,updated_at:nowIso
          }).eq("user_id",userId).eq("account_type","GUEST");
          if (req) await supabase.from("mat_guest_deletion_requests").update({
            scheduled_at:req.scheduled_at,updated_at:nowIso
          }).eq("request_id",req.request_id);
          throw auditError;
        }
        return json({success:true,verified:true,userId,scheduledAt:nextDeadline},200,origin);
      }

      if (action === "adminCancelGuestDeletion") {
        const userId=String(payload.userId || "").trim().slice(0,160);
        if (!userId) throw new Error("Guest account ID is required.");
        const {data:target,error:targetError}=await supabase.from("mat_students")
          .select("user_id,account_type,guest_deletion_requested_at,guest_deletion_scheduled_at,guest_deletion_reason")
          .eq("user_id",userId).maybeSingle();
        if (targetError) throw targetError;
        if (!target || String(target.account_type || "").toUpperCase()!=="GUEST" || !target.guest_deletion_scheduled_at) {
          throw new Error("An approved Guest deletion schedule was not found.");
        }
        const {error:updateError}=await supabase.from("mat_students").update({
          guest_deletion_requested_at:null,guest_deletion_scheduled_at:null,guest_deletion_reason:"",
          updated_at:nowIso,last_seen_at:nowIso
        }).eq("user_id",userId).eq("account_type","GUEST");
        if (updateError) throw updateError;
        const {data:req,error:reqError}=await supabase.from("mat_guest_deletion_requests")
          .select("request_id,status,decision,scheduled_at").eq("target_user_id",userId)
          .in("status",["APPROVED","PENDING"]).order("reviewed_at",{ascending:false}).limit(1).maybeSingle();
        if (reqError) throw reqError;
        if (req) {
          const {error:updateRequestError}=await supabase.from("mat_guest_deletion_requests")
            .update({status:"CANCELLED",decision:"CANCELLED_BY_SUPER_ADMIN",updated_at:nowIso}).eq("request_id",req.request_id);
          if (updateRequestError) {
            await supabase.from("mat_students").update({
              guest_deletion_requested_at:target.guest_deletion_requested_at,
              guest_deletion_scheduled_at:target.guest_deletion_scheduled_at,
              guest_deletion_reason:target.guest_deletion_reason || "",updated_at:nowIso
            }).eq("user_id",userId);
            throw updateRequestError;
          }
        }
        const {error:auditError}=await supabase.from("mat_guest_deletion_audit").insert({
          event_id:"evt_"+crypto.randomUUID(),target_user_id:userId,event:"ADMIN_DELETION_CANCELLED",
          actor_email:actor.email,actor_role:actor.role,event_at:nowIso,
          previous_deadline:target.guest_deletion_scheduled_at,new_deadline:null,
          notes:"Super Admin cancelled approved Guest deletion",metadata:{}
        });
        if (auditError) {
          await supabase.from("mat_students").update({
            guest_deletion_requested_at:target.guest_deletion_requested_at,
            guest_deletion_scheduled_at:target.guest_deletion_scheduled_at,
            guest_deletion_reason:target.guest_deletion_reason || "",updated_at:nowIso
          }).eq("user_id",userId).eq("account_type","GUEST");
          if (req) await supabase.from("mat_guest_deletion_requests").update({
            status:req.status,decision:req.decision,scheduled_at:req.scheduled_at,updated_at:nowIso
          }).eq("request_id",req.request_id);
          throw auditError;
        }
        return json({success:true,verified:true,userId,cancelled:true},200,origin);
      }

      if (action === "adminListGuestDeletionAudit") {
        const {data,error}=await supabase.from("mat_guest_deletion_audit")
          .select("event_id,target_user_id,event,actor_email,actor_role,event_at,previous_deadline,new_deadline,notes")
          .order("event_at",{ascending:false}).limit(200);
        if (error) throw error;
        const events=(data||[]).map((row:any)=>({
          eventId:String(row.event_id),userId:String(row.target_user_id),event:String(row.event),
          actor:String(row.actor_email || "System"),role:String(row.actor_role || "ADMIN"),
          at:row.event_at,previousDeadline:row.previous_deadline || "",newDeadline:row.new_deadline || "",
          notes:String(row.notes || "")
        }));
        return json({success:true,events},200,origin);
      }

      if (action === "adminDeleteGuestDeletionAudit") {
        const ids=Array.isArray(payload.eventIds)
          ? Array.from(new Set(payload.eventIds.map((value:any)=>String(value || "").trim()).filter(Boolean)))
          : [];
        if (!ids.length) throw new Error("Select at least one audit event.");
        if (ids.length>100) throw new Error("Remove no more than 100 audit events per request.");
        const {data,error}=await supabase.from("mat_guest_deletion_audit").delete()
          .in("event_id",ids).select("event_id");
        if (error) throw error;
        const removed=(data||[]).length;
        if (removed!==ids.length) throw new Error("Not all selected audit records were found; refresh the audit list before retrying.");
        return json({success:true,verified:true,removed},200,origin);
      }
    }

    // Never proxy website traffic to Apps Script. Historical records can be
    // imported separately; unsupported actions fail fast instead of hanging
    // the whole website on a quota-limited legacy service.
    return json({
      success:false,
      error:"This feature is not yet migrated to the Supabase backend.",
      code:"FEATURE_NOT_MIGRATED",
      action
    },501,origin);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unexpected backend error.";
    const status = /timed out after \d+ms/i.test(message) ? 504 : 400;
    return json({ success:false,error:message },status,origin);
  }
});
