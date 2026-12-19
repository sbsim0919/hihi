import { SUPABASE_URL, SUPABASE_ANON_KEY } from "./supabaseConfig.js?v=32";
import { showToast } from "./utils.js?v=32";

let supabaseClient = null;
let initPromise = null;
const qtSaveTimers = new Map();

export async function getSupabase() {
  if (supabaseClient) return supabaseClient;
  if (initPromise) return initPromise;

  initPromise = (async () => {
    try {
      const mod = await import("https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm");
      supabaseClient = mod.createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
        auth: {
          persistSession: true,
          autoRefreshToken: true,
          detectSessionInUrl: true
        }
      });
      return supabaseClient;
    } catch {
      initPromise = null;
      return null;
    }
  })();

  return initPromise;
}

export function getUserDisplayName(user) {
  if (!user) return "";
  const metaName = user.user_metadata && user.user_metadata.full_name;
  if (metaName && String(metaName).trim()) return String(metaName).trim();
  if (user.email) return user.email.split("@")[0];
  return "성도";
}

export function translateAuthError(error) {
  const raw = String((error && error.message) || "").trim();
  const msg = raw.toLowerCase();
  if (msg.includes("invalid login credentials")) {
    return "이메일 또는 비밀번호가 올바르지 않습니다.";
  }
  if (msg.includes("user already registered")) {
    return "이미 가입된 이메일입니다. 로그인해 주세요.";
  }
  if (msg.includes("email not confirmed")) {
    return "이메일 인증이 필요합니다. 받은 편지함을 확인하거나 관리자에게 문의해 주세요.";
  }
  if (msg.includes("password should be at least")) {
    return "비밀번호는 6자 이상으로 입력해 주세요.";
  }
  if (msg.includes("invalid email") || msg.includes("unable to validate email")) {
    return "올바른 이메일 주소 형식으로 입력해 주세요.";
  }
  if (
    msg.includes("for security purposes") ||
    msg.includes("rate limit") ||
    msg.includes("over_email_send_rate_limit")
  ) {
    return "보안을 위해 잠시 후(약 1분 뒤) 다시 시도해 주세요.";
  }
  if (msg.includes("signup is disabled")) {
    return "현재 회원가입이 일시 중지되어 있습니다. 관리자에게 문의해 주세요.";
  }
  if (msg.includes("failed to fetch") || msg.includes("network") || raw.includes("인터넷 연결")) {
    return "서버에 연결할 수 없습니다. 인터넷 연결을 확인한 뒤 다시 시도해 주세요.";
  }
  return "요청 처리 중 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.";
}

export async function signUpWithEmail({ name, email, password }) {
  const sb = await getSupabase();
  if (!sb) throw new Error("인터넷 연결을 확인해 주세요.");
  const { data, error } = await sb.auth.signUp({
    email,
    password,
    options: {
      data: { full_name: name }
    }
  });
  if (error) throw error;
  return data;
}

export async function signInWithEmail({ email, password }) {
  const sb = await getSupabase();
  if (!sb) throw new Error("인터넷 연결을 확인해 주세요.");
  const { data, error } = await sb.auth.signInWithPassword({ email, password });
  if (error) throw error;
  return data;
}

export async function signOutUser() {
  const sb = await getSupabase();
  if (!sb) return;
  await sb.auth.signOut();
}

export async function fetchUserAllData(userId) {
  const sb = await getSupabase();
  if (!sb || !userId) return null;

  const [qtRes, bibleRes, plansRes, weryeRes] = await Promise.all([
    sb.from("qt_records").select("*").eq("user_id", userId),
    sb.from("bible_reading_logs").select("*").eq("user_id", userId).eq("is_completed", true),
    sb.from("custom_reading_plans").select("*").eq("user_id", userId).order("created_at", { ascending: true }),
    sb.from("werye_program_progress").select("*").eq("user_id", userId)
  ]);

  if (qtRes.error || bibleRes.error || plansRes.error) {
    return { error: qtRes.error || bibleRes.error || plansRes.error };
  }

  const qtRecords = {};
  (qtRes.data || []).forEach((row) => {
    qtRecords[row.qt_date] = {
      copyText: row.verse_text || "",
      copyDone: Boolean(row.copy_done),
      blanks: Array.isArray(row.blanks_json) ? row.blanks_json : [],
      noteText: row.reflection_text || "",
      sermonNoteText: row.prayer_text || "",
      completed: Boolean(row.is_completed),
      updatedAt: row.updated_at || row.created_at || null
    };
  });

  const defaultDoneSet = new Set();
  const planDoneMap = new Map();
  (bibleRes.data || []).forEach((row) => {
    const pid = row.plan_id || "default-365";
    const dayNum = Number(row.day_num);
    if (!dayNum) return;
    if (pid === "default-365") {
      defaultDoneSet.add(dayNum);
    } else {
      if (!planDoneMap.has(pid)) planDoneMap.set(pid, []);
      planDoneMap.get(pid).push(dayNum);
    }
  });

  const customPlans = (plansRes.data || []).map((row) => ({
    id: row.plan_id,
    title: row.title,
    scope: row.scope,
    totalDays: Number(row.total_days) || 90,
    createdAt: row.created_at,
    doneDays: (planDoneMap.get(row.plan_id) || []).sort((a, b) => a - b)
  }));

  const weryeProgress = {};
  if (!weryeRes.error && Array.isArray(weryeRes.data)) {
    weryeRes.data.forEach((row) => {
      if (!row || !row.program_id) return;
      weryeProgress[row.program_id] = {
        joined: Boolean(row.is_joined),
        checkedDates: Array.isArray(row.checked_dates)
          ? [...new Set(row.checked_dates.map(String).filter(Boolean))].sort()
          : []
      };
    });
  }

  return { qtRecords, defaultDoneSet, customPlans, weryeProgress };
}

export async function fetchWeryeProgress(userId) {
  if (!userId) return {};
  const sb = await getSupabase();
  if (!sb) return {};
  const { data, error } = await sb
    .from("werye_program_progress")
    .select("*")
    .eq("user_id", userId);
  if (error || !Array.isArray(data)) return {};
  const progress = {};
  data.forEach((row) => {
    if (!row || !row.program_id) return;
    progress[row.program_id] = {
      joined: Boolean(row.is_joined),
      checkedDates: Array.isArray(row.checked_dates)
        ? [...new Set(row.checked_dates.map(String).filter(Boolean))].sort()
        : []
    };
  });
  return progress;
}

export async function upsertWeryeProgressInDb(userId, programId, { joined, checkedDates }) {
  if (!userId || !programId) return false;
  const sb = await getSupabase();
  if (!sb) return false;
  const cleanDates = Array.isArray(checkedDates)
    ? [...new Set(checkedDates.map(String).filter(Boolean))].sort()
    : [];
  const { error } = await sb.from("werye_program_progress").upsert(
    {
      user_id: userId,
      program_id: programId,
      is_joined: Boolean(joined),
      checked_dates: cleanDates,
      updated_at: new Date().toISOString()
    },
    { onConflict: "user_id,program_id" }
  );
  if (error) {
    showToast("클라우드 저장 중 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.");
    return false;
  }
  return true;
}

export function scheduleQtUpsert(userId, dateStr, record) {
  if (!userId || !dateStr) return;
  if (qtSaveTimers.has(dateStr)) {
    clearTimeout(qtSaveTimers.get(dateStr));
  }
  const timer = setTimeout(async () => {
    qtSaveTimers.delete(dateStr);
    const sb = await getSupabase();
    if (!sb) return;
    const payload = {
      user_id: userId,
      qt_date: dateStr,
      verse_text: record.copyText || "",
      reflection_text: record.noteText || "",
      prayer_text: record.sermonNoteText || "",
      copy_done: Boolean(record.copyDone),
      blanks_json: Array.isArray(record.blanks) ? record.blanks : [],
      is_completed: Boolean(record.completed),
      updated_at: new Date().toISOString()
    };
    const { error } = await sb
      .from("qt_records")
      .upsert(payload, { onConflict: "user_id,qt_date" });
    if (error) {
      showToast("클라우드 저장 중 오류가 발생했습니다. SQL 테이블 설정을 확인해 주세요.");
    }
  }, 350);
  qtSaveTimers.set(dateStr, timer);
}

export async function deleteQtRecordFromDb(userId, dateStr) {
  if (!userId || !dateStr) return true;
  const sb = await getSupabase();
  if (!sb) return false;
  const { error } = await sb
    .from("qt_records")
    .delete()
    .eq("user_id", userId)
    .eq("qt_date", dateStr);
  return !error;
}

export async function syncBibleDayInDb(userId, planId, dayNum, refInfo, isCompleted) {
  if (!userId) return;
  const sb = await getSupabase();
  if (!sb) return;

  if (isCompleted) {
    await sb.from("bible_reading_logs").upsert(
      {
        user_id: userId,
        plan_id: planId,
        day_num: dayNum,
        book_name: (refInfo && refInfo.bookName) || "",
        chapter: Number((refInfo && refInfo.chapter) || 1),
        is_completed: true,
        updated_at: new Date().toISOString()
      },
      { onConflict: "user_id,plan_id,day_num" }
    );
  } else {
    await sb
      .from("bible_reading_logs")
      .delete()
      .eq("user_id", userId)
      .eq("plan_id", planId)
      .eq("day_num", dayNum);
  }
}

export async function resetBiblePlanInDb(userId, planId) {
  if (!userId) return;
  const sb = await getSupabase();
  if (!sb) return;
  await sb
    .from("bible_reading_logs")
    .delete()
    .eq("user_id", userId)
    .eq("plan_id", planId);
}

export async function upsertCustomPlanInDb(userId, plan) {
  if (!userId || !plan) return;
  const sb = await getSupabase();
  if (!sb) return;
  await sb.from("custom_reading_plans").upsert(
    {
      user_id: userId,
      plan_id: plan.id,
      title: plan.title,
      scope: plan.scope,
      total_days: Number(plan.totalDays) || 90
    },
    { onConflict: "user_id,plan_id" }
  );
}

export async function deleteCustomPlanInDb(userId, planId) {
  if (!userId || !planId) return;
  const sb = await getSupabase();
  if (!sb) return;
  await Promise.all([
    sb.from("custom_reading_plans").delete().eq("user_id", userId).eq("plan_id", planId),
    sb.from("bible_reading_logs").delete().eq("user_id", userId).eq("plan_id", planId)
  ]);
}

/* ==========================================================================
   다락방 (소그룹 묵상·기도 나눔) Supabase API
   ========================================================================== */

export async function fetchMyDarakbang(userId) {
  if (!userId) return null;
  const sb = await getSupabase();
  if (!sb) return null;

  const { data: memberships, error: memErr } = await sb
    .from("darakbang_members")
    .select("id, darakbang_id, user_id, display_name, role, joined_at")
    .eq("user_id", userId)
    .order("joined_at", { ascending: false })
    .limit(1);

  if (memErr || !memberships || !memberships.length) return null;
  const membership = memberships[0];

  const [roomRes, membersRes] = await Promise.all([
    sb
      .from("darakbangs")
      .select("id, name, invite_code, notice, leader_id, created_at")
      .eq("id", membership.darakbang_id)
      .single(),
    sb
      .from("darakbang_members")
      .select("user_id, display_name, role")
      .eq("darakbang_id", membership.darakbang_id)
      .order("joined_at", { ascending: true })
  ]);

  if (roomRes.error || !roomRes.data) return null;
  const members = Array.isArray(membersRes.data) ? membersRes.data : [];

  return {
    room: roomRes.data,
    membership,
    memberCount: members.length || 1,
    members
  };
}

export async function createDarakbangRoom({ name, notice = "", displayName = "순장" }) {
  const sb = await getSupabase();
  if (!sb) throw new Error("인터넷 연결을 확인해 주세요.");

  const { data, error } = await sb.rpc("create_darakbang_room", {
    p_name: name,
    p_notice: notice,
    p_display_name: displayName
  });
  if (error) throw error;
  return Array.isArray(data) ? data[0] : data;
}

export async function joinDarakbangByCode({ inviteCode, displayName = "성도" }) {
  const sb = await getSupabase();
  if (!sb) throw new Error("인터넷 연결을 확인해 주세요.");

  const { data, error } = await sb.rpc("join_darakbang_by_code", {
    p_invite_code: inviteCode,
    p_display_name: displayName
  });
  if (error) throw error;
  return Array.isArray(data) ? data[0] : data;
}

export async function updateDarakbangNotice(darakbangId, notice) {
  const sb = await getSupabase();
  if (!sb || !darakbangId) return false;
  const { error } = await sb
    .from("darakbangs")
    .update({ notice: String(notice || "").trim() })
    .eq("id", darakbangId);
  return !error;
}

export async function leaveDarakbang(darakbangId, userId) {
  const sb = await getSupabase();
  if (!sb || !darakbangId || !userId) return false;
  const { error } = await sb
    .from("darakbang_members")
    .delete()
    .eq("darakbang_id", darakbangId)
    .eq("user_id", userId);
  return !error;
}

export async function fetchDarakbangFeed(darakbangId, postType, currentUserId) {
  const sb = await getSupabase();
  if (!sb || !darakbangId) return [];

  const [postsRes, reactionsRes, commentsRes] = await Promise.all([
    sb
      .from("darakbang_posts")
      .select("*")
      .eq("darakbang_id", darakbangId)
      .eq("post_type", postType)
      .order("created_at", { ascending: false })
      .limit(60),
    sb
      .from("post_reactions")
      .select("id, post_id, user_id, reaction_type")
      .eq("darakbang_id", darakbangId)
      .eq("reaction_type", "pray"),
    sb
      .from("post_comments")
      .select("id, post_id, user_id, author_name, content, created_at")
      .eq("darakbang_id", darakbangId)
      .order("created_at", { ascending: true })
  ]);

  if (postsRes.error) return [];
  const posts = postsRes.data || [];
  const reactions = reactionsRes.data || [];
  const comments = commentsRes.data || [];

  const reactionMap = new Map();
  reactions.forEach((r) => {
    if (!reactionMap.has(r.post_id)) {
      reactionMap.set(r.post_id, { count: 0, userPrayed: false });
    }
    const entry = reactionMap.get(r.post_id);
    entry.count += 1;
    if (r.user_id === currentUserId) entry.userPrayed = true;
  });

  const commentMap = new Map();
  comments.forEach((c) => {
    if (!commentMap.has(c.post_id)) commentMap.set(c.post_id, []);
    commentMap.get(c.post_id).push(c);
  });

  return posts.map((post) => {
    const rx = reactionMap.get(post.id) || { count: 0, userPrayed: false };
    return {
      ...post,
      prayCount: rx.count,
      userPrayed: rx.userPrayed,
      comments: commentMap.get(post.id) || []
    };
  });
}

export async function fetchSharedQtDates(darakbangId, userId) {
  const sb = await getSupabase();
  if (!sb || !darakbangId || !userId) return new Set();
  const { data, error } = await sb
    .from("darakbang_posts")
    .select("qt_date")
    .eq("darakbang_id", darakbangId)
    .eq("user_id", userId)
    .eq("post_type", "qt");
  if (error || !data) return new Set();
  return new Set(data.map((r) => r.qt_date).filter(Boolean));
}

export async function upsertDarakbangQtPost({
  darakbangId,
  userId,
  authorName,
  qtDate,
  verseRef = "",
  verseText = "",
  content = ""
}) {
  const sb = await getSupabase();
  if (!sb || !darakbangId || !userId || !qtDate) return false;
  const trimmed = String(content || "").trim();
  if (!trimmed) return false;

  const { data: existing } = await sb
    .from("darakbang_posts")
    .select("id")
    .eq("darakbang_id", darakbangId)
    .eq("user_id", userId)
    .eq("post_type", "qt")
    .eq("qt_date", qtDate)
    .maybeSingle();

  if (existing && existing.id) {
    const { error } = await sb
      .from("darakbang_posts")
      .update({
        author_name: authorName || "성도",
        verse_ref: verseRef || "",
        verse_text: verseText || "",
        content: trimmed,
        updated_at: new Date().toISOString()
      })
      .eq("id", existing.id);
    return !error;
  }

  const { error } = await sb.from("darakbang_posts").insert({
    darakbang_id: darakbangId,
    user_id: userId,
    author_name: authorName || "성도",
    post_type: "qt",
    qt_date: qtDate,
    verse_ref: verseRef || "",
    verse_text: verseText || "",
    content: trimmed
  });
  return !error;
}

export async function deleteDarakbangQtPost({ darakbangId, userId, qtDate }) {
  const sb = await getSupabase();
  if (!sb || !darakbangId || !userId || !qtDate) return false;
  const { error } = await sb
    .from("darakbang_posts")
    .delete()
    .eq("darakbang_id", darakbangId)
    .eq("user_id", userId)
    .eq("post_type", "qt")
    .eq("qt_date", qtDate);
  return !error;
}

export async function createDarakbangPrayerPost({ darakbangId, userId, authorName, content }) {
  const sb = await getSupabase();
  if (!sb || !darakbangId || !userId) return { error: new Error("로그인이 필요합니다.") };
  const trimmed = String(content || "").trim();
  if (!trimmed) return { error: new Error("기도제목을 입력해 주세요.") };

  return sb.from("darakbang_posts").insert({
    darakbang_id: darakbangId,
    user_id: userId,
    author_name: authorName || "성도",
    post_type: "prayer",
    content: trimmed
  });
}

export async function deleteDarakbangPost(postId) {
  const sb = await getSupabase();
  if (!sb || !postId) return false;
  const { error } = await sb.from("darakbang_posts").delete().eq("id", postId);
  return !error;
}

export async function togglePostPrayReaction({ postId, darakbangId, userId, currentlyPrayed }) {
  const sb = await getSupabase();
  if (!sb || !postId || !darakbangId || !userId) return false;

  if (currentlyPrayed) {
    const { error } = await sb
      .from("post_reactions")
      .delete()
      .eq("post_id", postId)
      .eq("user_id", userId)
      .eq("reaction_type", "pray");
    return !error;
  }

  const { error } = await sb.from("post_reactions").insert({
    post_id: postId,
    darakbang_id: darakbangId,
    user_id: userId,
    reaction_type: "pray"
  });
  return !error;
}

export async function addPostComment({ postId, darakbangId, userId, authorName, content }) {
  const sb = await getSupabase();
  if (!sb || !postId || !darakbangId || !userId) return { error: new Error("로그인이 필요합니다.") };
  const trimmed = String(content || "").trim();
  if (!trimmed) return { error: new Error("댓글 내용을 입력해 주세요.") };

  return sb.from("post_comments").insert({
    post_id: postId,
    darakbang_id: darakbangId,
    user_id: userId,
    author_name: authorName || "성도",
    content: trimmed
  });
}

export async function deletePostComment(commentId) {
  const sb = await getSupabase();
  if (!sb || !commentId) return false;
  const { error } = await sb.from("post_comments").delete().eq("id", commentId);
  return !error;
}

/* ==========================================================================
   사용자 맞춤 한구절 묵상 Web Push 알림 구독 API
   ========================================================================== */

export async function upsertPushSubscriptionInDb(
  userId,
  { endpoint, p256dh, authKey, reminderTime = "06:00", isEnabled = true }
) {
  if (!userId || !endpoint || !p256dh || !authKey) return false;
  const sb = await getSupabase();
  if (!sb) return false;

  const { error } = await sb.from("push_subscriptions").upsert(
    {
      user_id: userId,
      endpoint: String(endpoint),
      p256dh: String(p256dh),
      auth_key: String(authKey),
      reminder_time: String(reminderTime || "06:00"),
      timezone: "Asia/Seoul",
      is_enabled: Boolean(isEnabled),
      updated_at: new Date().toISOString()
    },
    { onConflict: "user_id,endpoint" }
  );
  return !error;
}

export async function updateReminderTimeInDb(userId, { reminderTime, isEnabled }) {
  if (!userId) return false;
  const sb = await getSupabase();
  if (!sb) return false;

  const patch = {
    updated_at: new Date().toISOString()
  };
  if (typeof reminderTime === "string" && /^\d{2}:\d{2}$/.test(reminderTime)) {
    patch.reminder_time = reminderTime;
  }
  if (typeof isEnabled === "boolean") {
    patch.is_enabled = isEnabled;
  }

  const { error } = await sb
    .from("push_subscriptions")
    .update(patch)
    .eq("user_id", userId);
  return !error;
}

export async function disablePushSubscriptionInDb(userId, endpoint) {
  if (!userId) return false;
  const sb = await getSupabase();
  if (!sb) return false;

  let query = sb
    .from("push_subscriptions")
    .update({
      is_enabled: false,
      updated_at: new Date().toISOString()
    })
    .eq("user_id", userId);

  if (endpoint) {
    query = query.eq("endpoint", String(endpoint));
  }

  const { error } = await query;
  return !error;
}

export async function fetchUserReminderSetting(userId) {
  if (!userId) return null;
  const sb = await getSupabase();
  if (!sb) return null;

  const { data, error } = await sb
    .from("push_subscriptions")
    .select("reminder_time, is_enabled")
    .eq("user_id", userId)
    .order("updated_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error || !data) return null;
  return {
    enabled: Boolean(data.is_enabled),
    time:
      typeof data.reminder_time === "string" && /^\d{2}:\d{2}$/.test(data.reminder_time)
        ? data.reminder_time
        : "06:00"
  };
}
