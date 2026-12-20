import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import { createRemoteJWKSet, jwtVerify } from "npm:jose@5.10.0";

const PROJECT_ID = "medical-admission-pro";
const LEGACY_API = "https://script.google.com/macros/s/AKfycbz6QTW_MW2cb--RJti96Wv0hQpCOQPZZ8XUpmrBN3W-Nzi1xGuIs-M0TtBmo29_he2ITg/exec";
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
async function authenticate(payload: Record<string, unknown>) {
  const guestToken = String(payload.guestToken || "").trim();
  if (guestToken) {
    const tokenHash = await sha256(guestToken);
    const { data, error } = await supabase.from("mat_students").select("*")
      .eq("guest_token_hash", tokenHash).eq("account_type", "GUEST").maybeSingle();
    if (error || !data) throw new Error("Guest session expired or invalid. Create a new Guest session.");
    await supabase.from("mat_students").update({ last_seen_at: new Date().toISOString() }).eq("user_id", data.user_id);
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
async function resolvePresenceIdentity(payload: Record<string, unknown>) {
  const guestToken = String(payload.guestToken || "").trim();
  if (guestToken) {
    const tokenHash = await sha256(guestToken);
    const { data, error } = await supabase.from("mat_user_state")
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
    supabase.from("mat_user_state").update({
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
    const { data, error } = await supabase.from("mat_user_state")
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
    college: row.college, batch: row.batch, avatar: row.avatar,
    xp: Number(row.xp || 0), level: Number(row.level || 1),
    rank: row.rank, rp: Number(row.rp || 0), rankPoints: Number(row.rp || 0),
    totalRP: Number(row.total_rp || 0), lifetimeRP: Number(row.total_rp || 0),
    pb: Number(row.pb || 0), pendingPB: Number(row.pb || 0),
    streak: Number(row.streak || 0), highestStreak: Number(row.highest_streak || 0),
    createdAt: row.created_at, updatedAt: row.updated_at,
    isAdmin: row.admin_metadata?.isAdmin === true,
    isGoldName: extra.isGoldName === true, showGoldName: extra.showGoldName !== false,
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
  if (!privateFields) delete out.email;
  return out;
}
const LEGACY_REQUEST_TIMEOUT_MS = 9000;

async function fetchLegacy(url: string, init: RequestInit) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), LEGACY_REQUEST_TIMEOUT_MS);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } catch (error) {
    if (controller.signal.aborted) {
      throw new Error("Legacy Apps Script API timed out after " + LEGACY_REQUEST_TIMEOUT_MS + "ms.");
    }
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}

let legacyCircuitFailures = 0;
let legacyCircuitOpenUntil = 0;
let legacyCircuitProbeInFlight = false;
const LEGACY_CIRCUIT_FAILURE_THRESHOLD = 2;
const LEGACY_CIRCUIT_COOLDOWN_MS = 30000;

function legacyCircuitFailure() {
  legacyCircuitFailures += 1;
  if (legacyCircuitFailures >= LEGACY_CIRCUIT_FAILURE_THRESHOLD) {
    legacyCircuitOpenUntil = Date.now() + LEGACY_CIRCUIT_COOLDOWN_MS;
  }
}

function legacyCircuitSuccess() {
  legacyCircuitFailures = 0;
  legacyCircuitOpenUntil = 0;
}

async function legacyFallback(request: Request, payload: Record<string, unknown>, action: string) {
  const origin = request.headers.get("Origin") || "";
  const now = Date.now();
  const halfOpen = legacyCircuitOpenUntil > 0 && now >= legacyCircuitOpenUntil;

  if (legacyCircuitOpenUntil > now) {
    return json({
      success: false,
      error: "Legacy backend is temporarily unavailable. Please retry shortly.",
      fallback: "legacy-circuit-open",
      retryAfterSeconds: Math.ceil((legacyCircuitOpenUntil - now) / 1000)
    }, 503, origin);
  }
  if (halfOpen && legacyCircuitProbeInFlight) {
    return json({
      success: false,
      error: "Legacy backend recovery is being checked. Please retry shortly.",
      fallback: "legacy-circuit-half-open"
    }, 503, origin);
  }
  if (halfOpen) legacyCircuitProbeInFlight = true;

  try {
    const incoming = new URL(request.url);
    let upstream = LEGACY_API;
    let response: Response;
    if (request.method === "GET") {
      const params = new URLSearchParams();
      for (const [key, value] of incoming.searchParams.entries()) params.set(key, value);
      upstream += "?" + params.toString();
      response = await fetchLegacy(upstream, {
        method: "GET",
        redirect: "follow",
        headers: { "Accept": "application/json,text/plain,*/*" }
      });
    } else {
      response = await fetchLegacy(upstream, {
        method: "POST",
        redirect: "follow",
        headers: {
          "Content-Type": "text/plain;charset=utf-8",
          "Accept": "application/json,text/plain,*/*"
        },
        body: JSON.stringify(payload)
      });
    }

    if (response.status === 429 || response.status >= 500) {
      legacyCircuitFailure();
    } else {
      legacyCircuitSuccess();
    }
    return new Response(response.body, {
      status: response.status,
      headers: {
        "Content-Type": response.headers.get("Content-Type") || "application/json",
        "Cache-Control": "no-store"
      }
    });
  } catch (error) {
    legacyCircuitFailure();
    const message = error instanceof Error ? error.message : "Legacy backend request failed.";
    const status = /timed out after \d+ms/i.test(message) ? 504 : 502;
    return json({
      success: false,
      error: message,
      fallback: legacyCircuitOpenUntil > Date.now() ? "legacy-circuit-open" : "legacy-unavailable"
    }, status, origin);
  } finally {
    if (halfOpen) legacyCircuitProbeInFlight = false;
  }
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
        apiVersion: "2026.12.21.3",
        backend: "Supabase Postgres + Edge Functions",
        database: databaseStatus,
        ...(databaseError ? { databaseError } : {}),
        capabilities: ["supabase-profile-storage","firebase-id-token-verification","guest-token-authentication","atomic-idempotent-exam-rewards","legacy-api-compatibility-fallback","bounded-legacy-fallback-timeout","legacy-circuit-breaker","supabase-site-likes","firebase-verified-like-identity","supabase-presence-heartbeat"]
      }, healthy ? 200 : 503, origin);
    }

    if (action === "leaderboard" || action === "getLeaderboard") {
      const period = String(payload.period || "monthly").toLowerCase();
      if (period === "friends") {
        const response = await legacyFallback(request,payload,action);
        const body = await response.text();
        return new Response(body,{status:response.status,headers:{"Content-Type":response.headers.get("Content-Type") || "application/json","Cache-Control":"no-store",...cors(origin)}});
      }
      const parseIds = (value: unknown) => Array.isArray(value)
        ? value.map(v=>String(v||"").trim()).filter(Boolean)
        : String(value||"").split(",").map(v=>v.trim()).filter(Boolean);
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
          avatar: String(payload.avatar || "").slice(0,500), last_seen_at: new Date().toISOString()
        });
        if (error && error.code !== "23505") throw error;
      } else {
        const { error } = await supabase.from("mat_students").update({
          email: String(claims.email || existing.email || ""), last_seen_at: new Date().toISOString(), updated_at: new Date().toISOString()
        }).eq("user_id", uid);
        if (error) throw error;
      }
      const { data: user, error } = await supabase.from("mat_students").select("*").eq("user_id", uid).single();
      if (error) throw error;
      return json({ success: true, created: !existing, user: publicProfile(user), message: existing ? "Profile loaded." : "Registered profile created." }, 200, origin);
    }

    if (action === "createGuest" || action === "guestCreate") {
      const token = String(payload.guestToken || "").trim();
      if (token) {
        const { data: existing, error } = await supabase.from("mat_students").select("*").eq("guest_token_hash", await sha256(token)).eq("account_type","GUEST").maybeSingle();
        if (error || !existing) throw new Error("This Guest session is no longer available. A new Guest account will not be created automatically.");
        await supabase.from("mat_students").update({ last_seen_at: new Date().toISOString() }).eq("user_id", existing.user_id);
        return json({ success: true, user: publicProfile(existing), guestToken: token, existing: true }, 200, origin);
      }
      const name = String(payload.name || "").trim().slice(0,80);
      const college = String(payload.college || "").trim().slice(0,120);
      const batch = String(payload.batch || "").trim().slice(0,40);
      if (!name || !college || !batch) throw new Error("নতুন Guest account তৈরির জন্য নাম, College ও Batch পূরণ করুন।");
      const guestToken = crypto.randomUUID() + "-" + crypto.randomUUID();
      const userId = "guest_" + crypto.randomUUID().replaceAll("-","").toLowerCase();
      const { data: user, error } = await supabase.from("mat_students").insert({
        user_id: userId, account_type: "GUEST", name, college, batch,
        guest_token_hash: await sha256(guestToken), last_seen_at: new Date().toISOString()
      }).select("*").single();
      if (error) throw error;
      return json({ success: true, user: publicProfile(user), guestToken, existing: false }, 200, origin);
    }

    if (["profile","getProfile","progress","getProgress","updateProfile","saveProfile","submitExam","recordExam","gameEnd"].includes(action)) {
      const user = await authenticate(payload);
      if (action === "profile" || action === "getProfile") {
        const { data: latest, error } = await supabase.from("mat_students").select("*").eq("user_id",user.user_id).single();
        if (error) throw error;
        return json({ success: true, user: publicProfile(latest) }, 200, origin);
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

    // Keep not-yet-migrated features working against their existing authoritative API.
    const response = await legacyFallback(request,payload,action);
    const body = await response.text();
    return new Response(body,{status:response.status,headers:{"Content-Type":response.headers.get("Content-Type") || "application/json", "Cache-Control":"no-store",...cors(origin)}});
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unexpected backend error.";
    const status = /timed out after \d+ms/i.test(message) ? 504 : 400;
    return json({ success:false,error:message },status,origin);
  }
});
