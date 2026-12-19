import { escapeHtml, formatKoreanDate, getTodayLocalIso, showToast, calcStreakDays } from "./utils.js?v=32";
import {
  getRecord,
  hasAnyRecordActivity,
  persistRecords,
  saveWeryeProgress,
  saveQtReminder
} from "./storage.js?v=32";
import {
  deleteQtRecordFromDb,
  upsertWeryeProgressInDb,
  getUserDisplayName,
  upsertPushSubscriptionInDb,
  updateReminderTimeInDb
} from "./supabaseSync.js?v=32";
import { VAPID_PUBLIC_KEY } from "./pushConfig.js?v=32";

const AVAILABLE_MONTHS = ["2026-11", "2026-12"];

const SCOPE_LABELS = {
  all: "성경 전체",
  ot: "구약 전체",
  nt: "신약 전체",
  gospels: "복음서",
  psalms_proverbs: "시편·잠언"
};

function formatShortPct(done, total) {
  if (!total || done <= 0) return "0%";
  const pct = (done / total) * 100;
  if (pct < 1) return `${pct.toFixed(1)}%`;
  return `${Math.round(pct)}%`;
}

function formatKoreanTimePadded(timeStr) {
  const safe = typeof timeStr === "string" && /^\d{2}:\d{2}$/.test(timeStr) ? timeStr : "06:00";
  const [hStr, mStr] = safe.split(":");
  const h = Number(hStr);
  const period = h < 12 ? "오전" : "오후";
  const h12 = h === 0 ? 12 : h > 12 ? h - 12 : h;
  return `${period} ${String(h12).padStart(2, "0")}:${mStr}`;
}

function formatKoreanTimeOption(timeStr) {
  const safe = typeof timeStr === "string" && /^\d{2}:\d{2}$/.test(timeStr) ? timeStr : "06:00";
  const [hStr, mStr] = safe.split(":");
  const h = Number(hStr);
  const period = h < 12 ? "오전" : "오후";
  const h12 = h === 0 ? 12 : h > 12 ? h - 12 : h;
  return `${period} ${h12}:${mStr}`;
}

function buildReminderTimeOptions() {
  const options = [];
  for (let h = 5; h <= 23; h += 1) {
    for (const m of [0, 30]) {
      const val = `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
      options.push({ value: val, label: formatKoreanTimeOption(val) });
    }
  }
  return options;
}

const REMINDER_TIME_OPTIONS = buildReminderTimeOptions();

function urlBase64ToUint8Array(base64String) {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; i += 1) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

function detectReminderEnv() {
  const ua = (typeof navigator !== "undefined" && navigator.userAgent) || "";
  const isInApp = /KAKAOTALK|NAVER|FBAN|FBAV|Instagram|Line/i.test(ua);
  const isIOS =
    /iPad|iPhone|iPod/i.test(ua) ||
    (typeof navigator !== "undefined" &&
      navigator.platform === "MacIntel" &&
      navigator.maxTouchPoints > 1);
  const isStandalone =
    (typeof window !== "undefined" &&
      window.matchMedia &&
      window.matchMedia("(display-mode: standalone)").matches) ||
    (typeof window !== "undefined" && window.navigator && window.navigator.standalone === true);

  if (isInApp) {
    return {
      type: "inapp",
      message: "카카오톡 안에서는 알림이 지원되지 않아요. 우측 하단 ··· → 다른 브라우저로 열기 후 켜주세요."
    };
  }
  if (isIOS && !isStandalone) {
    return {
      type: "ios-browser",
      message: "아이폰은 Safari 하단 공유(□↑) → '홈 화면에 추가'로 설치한 앱에서 알림을 켤 수 있어요."
    };
  }
  return {
    type: "normal",
    message: "홈 화면에 추가해 두시면 매일 설정한 시간에 더 안정적으로 알림이 울려요."
  };
}

export function createNotesModule(state, onOpenQtDate, onDataChanged, callbacks = {}) {
  const {
    onOpenKrvPlan = null,
    onOpenWeryePrograms = null,
    getWeryePrograms = null,
    ensureWeryeProgramsLoaded = null,
    onOpenAuth = null,
    onSignOut = null,
    onOpenDarakbang = null
  } = callbacks;

  const myNoteMenuSection = document.getElementById("myNoteMenuSection");
  const menuCards = document.querySelectorAll(".mynote-hub-card[data-note-section]");
  const notesBackBtns = document.querySelectorAll('[data-notes-back="menu"]');
  const overviewQtMetric = document.getElementById("overviewQtMetric");
  const overviewQtSub = document.getElementById("overviewQtSub");
  const overviewQtProgressFill = document.getElementById("overviewQtProgressFill");
  const overviewKrvMetric = document.getElementById("overviewKrvMetric");
  const overviewKrvSub = document.getElementById("overviewKrvSub");
  const overviewKrvProgressFill = document.getElementById("overviewKrvProgressFill");
  const overviewWeryeDot = document.getElementById("overviewWeryeDot");
  const overviewWeryeMetricText = document.getElementById("overviewWeryeMetricText");
  const overviewWeryeSub = document.getElementById("overviewWeryeSub");
  const overviewProfileDot = document.getElementById("overviewProfileDot");
  const overviewProfileMetricText = document.getElementById("overviewProfileMetricText");
  const overviewProfileSub = document.getElementById("overviewProfileSub");

  const myNoteQtView = document.getElementById("myNoteQtView");
  const myNoteKrvView = document.getElementById("myNoteKrvView");
  const myNoteWeryeView = document.getElementById("myNoteWeryeView");
  const myNoteProfileView = document.getElementById("myNoteProfileView");
  const myNoteKrvList = document.getElementById("myNoteKrvList");
  const myNoteWeryeList = document.getElementById("myNoteWeryeList");
  const myNoteProfileRoot = document.getElementById("myNoteProfileRoot");
  const openWeryeGuideFromNotesBtn = document.getElementById("openWeryeGuideFromNotesBtn");

  const notesSummaryGrid = document.getElementById("notesSummaryGrid");
  const prevMonthBtn = document.getElementById("prevMonthBtn");
  const nextMonthBtn = document.getElementById("nextMonthBtn");
  const calendarMonthTitle = document.getElementById("calendarMonthTitle");
  const calendarGrid = document.getElementById("calendarGrid");
  const notesCalendarCard = document.getElementById("notesCalendarCard");
  const notesDetailCard = document.getElementById("notesDetailCard");
  const notesArchiveListWrap = document.getElementById("notesArchiveListWrap");
  const notesViewCalBtn = document.getElementById("notesViewCalBtn");
  const notesViewListBtn = document.getElementById("notesViewListBtn");
  const notesMonthProgressLabel = document.getElementById("notesMonthProgressLabel");
  const notesMonthProgressPct = document.getElementById("notesMonthProgressPct");
  const notesMonthProgressFill = document.getElementById("notesMonthProgressFill");

  let activeNoteSection = "menu"; // "menu" | "profile" | "qt" | "krv" | "werye"
  let notesViewMode = "calendar"; // "calendar" | "list"
  let loadingWeryeForNotes = false;

  function getWeryeEntry(programId) {
    const map = state.weryeProgress || {};
    const raw = map[programId];
    if (!raw || typeof raw !== "object") {
      return { joined: false, checkedDates: [] };
    }
    return {
      joined: Boolean(raw.joined),
      checkedDates: Array.isArray(raw.checkedDates) ? [...raw.checkedDates] : []
    };
  }

  function getActiveKrvProgress() {
    const custom = (state.customPlans || []).find((p) => p.id === state.activePlanId);
    if (custom) {
      const total = Math.max(1, Number(custom.totalDays) || 1);
      const done = Array.isArray(custom.doneDays) ? custom.doneDays.length : 0;
      const rawTitle = (custom.title || "맞춤 통독").trim();
      const shortTitle = rawTitle.length > 14 ? `${rawTitle.slice(0, 14)}…` : rawTitle;
      return { done, total, pct: Math.min(100, (done / total) * 100), shortTitle };
    }
    const total = (state.readingPlanDays && state.readingPlanDays.length) || 365;
    const done = state.bibleDoneSet ? state.bibleDoneSet.size : 0;
    return { done, total, pct: Math.min(100, (done / total) * 100), shortTitle: "365일 통독표" };
  }

  function getCurrentMonthQtStats() {
    const ym = AVAILABLE_MONTHS[state.calendarMonthIndex] || "2026-12";
    const monthEntries = state.qtEntries.filter((e) => e.date.startsWith(ym));
    let completedCount = 0;
    let copyDoneCount = 0;
    let noteCount = 0;

    monthEntries.forEach((e) => {
      const rec = state.qtRecords[e.date];
      if (!rec) return;
      if (rec.completed) completedCount += 1;
      if (rec.copyDone) copyDoneCount += 1;
      if ((rec.noteText && rec.noteText.trim()) || (rec.sermonNoteText && rec.sermonNoteText.trim())) {
        noteCount += 1;
      }
    });

    const totalMonthDays = monthEntries.length || 1;
    const monthPct = Math.round((completedCount / totalMonthDays) * 100);
    return { ym, monthEntries, completedCount, copyDoneCount, noteCount, totalMonthDays, monthPct };
  }

  function setStatusDotState(dotEl, stateClass) {
    if (!dotEl) return;
    dotEl.classList.remove("is-done", "is-pending", "is-idle");
    dotEl.classList.add(stateClass);
  }

  function renderOverviewCards() {
    // 1. 한구절 묵상
    const { completedCount, monthPct } = getCurrentMonthQtStats();
    const streakDays = calcStreakDays(state.qtRecords);
    if (overviewQtMetric) {
      overviewQtMetric.textContent = `연속 ${streakDays}일`;
      overviewQtMetric.classList.toggle("is-highlight", streakDays >= 1);
    }
    if (overviewQtSub) {
      overviewQtSub.textContent =
        completedCount > 0 ? `이번 달 ${completedCount}일 묵상 완료` : "오늘 첫 묵상을 시작해 보세요";
    }
    if (overviewQtProgressFill) {
      overviewQtProgressFill.style.width = `${Math.min(100, Math.max(0, monthPct))}%`;
    }

    // 2. 성경통독
    const krv = getActiveKrvProgress();
    if (overviewKrvMetric) {
      overviewKrvMetric.textContent = formatShortPct(krv.done, krv.total);
      overviewKrvMetric.classList.toggle("is-highlight", krv.done > 0);
    }
    if (overviewKrvSub) {
      overviewKrvSub.textContent = `${krv.shortTitle} · ${krv.done} / ${krv.total}일 완료`;
    }
    if (overviewKrvProgressFill) {
      overviewKrvProgressFill.style.width = `${Math.min(100, Math.max(0, krv.pct))}%`;
    }

    // 3. WE례교회
    const todayIso = getTodayLocalIso();
    const progressMap = state.weryeProgress || {};
    const joinedEntries = Object.values(progressMap).filter((item) => item && item.joined);
    const joinedCount = joinedEntries.length;
    const todayDoneCount = joinedEntries.filter(
      (item) => Array.isArray(item.checkedDates) && item.checkedDates.includes(todayIso)
    ).length;

    if (joinedCount === 0) {
      setStatusDotState(overviewWeryeDot, "is-idle");
      if (overviewWeryeMetricText) overviewWeryeMetricText.textContent = "참여 전";
      if (overviewWeryeSub) overviewWeryeSub.textContent = "교회 성경읽기 프로그램";
    } else if (todayDoneCount >= joinedCount) {
      setStatusDotState(overviewWeryeDot, "is-done");
      if (overviewWeryeMetricText) overviewWeryeMetricText.textContent = "오늘 완료";
      if (overviewWeryeSub) overviewWeryeSub.textContent = `참여 중 ${joinedCount}개 · 오늘 읽기 완료`;
    } else {
      const remaining = Math.max(1, joinedCount - todayDoneCount);
      setStatusDotState(overviewWeryeDot, "is-pending");
      if (overviewWeryeMetricText) overviewWeryeMetricText.textContent = `오늘 ${remaining}/${joinedCount} 미체크`;
      if (overviewWeryeSub) overviewWeryeSub.textContent = `참여 중 ${joinedCount}개 · 오늘 체크하기`;
    }

    // 4. 내 정보
    const reminder = state.qtReminder || { enabled: false, time: "06:00" };
    if (reminder.enabled) {
      setStatusDotState(overviewProfileDot, "is-done");
      if (overviewProfileMetricText) {
        overviewProfileMetricText.textContent = `알림 ${formatKoreanTimeOption(reminder.time)}`;
      }
    } else {
      setStatusDotState(overviewProfileDot, "is-idle");
      if (overviewProfileMetricText) overviewProfileMetricText.textContent = "알림 꺼짐";
    }

    if (overviewProfileSub) {
      if (state.currentUser) {
        const displayName = getUserDisplayName(state.currentUser);
        const room = state.darakbang && state.darakbang.room ? state.darakbang.room : null;
        overviewProfileSub.textContent =
          room && room.name
            ? `${displayName}님 · ${room.name}`
            : `${displayName}님 · 계정 및 알림 관리`;
      } else {
        overviewProfileSub.textContent = "둘러보기 중 · 로그인하고 기록 보관하기";
      }
    }
  }

  function applyNoteSectionVisibility() {
    if (myNoteMenuSection) myNoteMenuSection.hidden = activeNoteSection !== "menu";
    if (myNoteProfileView) myNoteProfileView.hidden = activeNoteSection !== "profile";
    if (myNoteQtView) myNoteQtView.hidden = activeNoteSection !== "qt";
    if (myNoteKrvView) myNoteKrvView.hidden = activeNoteSection !== "krv";
    if (myNoteWeryeView) myNoteWeryeView.hidden = activeNoteSection !== "werye";
  }

  function setActiveSection(section, { scrollTop = true } = {}) {
    if (
      section !== "menu" &&
      section !== "profile" &&
      section !== "qt" &&
      section !== "krv" &&
      section !== "werye"
    ) {
      return;
    }
    activeNoteSection = section;
    applyNoteSectionVisibility();
    if (activeNoteSection === "menu") {
      renderOverviewCards();
    } else if (activeNoteSection === "profile") {
      renderProfileView();
    } else if (activeNoteSection === "qt") {
      renderQtView();
    } else if (activeNoteSection === "krv") {
      renderKrvView();
    } else if (activeNoteSection === "werye") {
      renderWeryeView();
    }
    if (scrollTop) {
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  }

  function showNotesMenu() {
    setActiveSection("menu", { scrollTop: true });
  }

  async function handleDeleteQtRecord(dateStr) {
    if (!window.confirm(`${dateStr} 날짜의 묵상 기록(필사·빈칸·묵상노트)을 삭제할까요?`)) {
      return;
    }
    delete state.qtRecords[dateStr];
    persistRecords(state.qtRecords);
    if (state.currentUser) {
      await deleteQtRecordFromDb(state.currentUser.id, dateStr);
    }
    renderNotesTab();
    if (typeof onDataChanged === "function") onDataChanged();
    showToast("묵상 기록을 삭제했습니다.");
  }

  function renderArchiveList(entryMap) {
    if (!notesArchiveListWrap) return;
    const savedDates = Object.keys(state.qtRecords)
      .filter((d) => hasAnyRecordActivity(state.qtRecords[d]))
      .sort((a, b) => (a < b ? 1 : -1));

    if (!savedDates.length) {
      notesArchiveListWrap.innerHTML = `
        <article class="paper-card">
          <p class="card-body" style="margin:0;">아직 저장된 묵상 기록이 없습니다. '한구절 묵상'에서 첫 묵상을 남겨보세요!</p>
        </article>
      `;
      return;
    }

    notesArchiveListWrap.innerHTML = savedDates
      .map((dateStr) => {
        const entry = entryMap.get(dateStr) || { date: dateStr, day_of_week: "", title: "묵상 기록", passage_ref: "" };
        const rec = getRecord(state.qtRecords, dateStr);
        const label = entry.day_of_week ? formatKoreanDate(entry) : dateStr;
        return `
          <article class="paper-card">
            <div class="qt-hero-top">
              <span class="qt-day-badge${entry.is_sunday ? " is-sunday" : ""}">${escapeHtml(label)}</span>
              <span class="qt-ref-pill">${escapeHtml(entry.passage_ref || "")}</span>
            </div>
            <h3 class="card-title">${escapeHtml(entry.title || "묵상 기록")}</h3>
            <div class="detail-badges-row">
              <span class="detail-badge${rec.completed ? " is-done" : ""}">${rec.completed ? "묵상 완료 ✓" : "묵상 미완료"}</span>
              ${rec.copyDone ? `<span class="detail-badge is-done">필사 완료 ✓</span>` : ""}
            </div>
            ${rec.noteText.trim() ? `<div class="detail-block"><p class="detail-block-label">묵상노트</p><p class="detail-block-text">${escapeHtml(rec.noteText)}</p></div>` : ""}
            ${rec.sermonNoteText.trim() ? `<div class="detail-block"><p class="detail-block-label">주일 말씀 노트</p><p class="detail-block-text">${escapeHtml(rec.sermonNoteText)}</p></div>` : ""}
            ${rec.copyText.trim() ? `<div class="detail-block"><p class="detail-block-label">한 구절 필사</p><p class="detail-block-text">${escapeHtml(rec.copyText)}</p></div>` : ""}
            <div class="detail-actions-row">
              <button type="button" class="open-qt-btn archive-edit-btn" data-archive-date="${dateStr}">수정하기</button>
              <button type="button" class="delete-qt-record-btn archive-del-btn" data-archive-date="${dateStr}">삭제</button>
            </div>
          </article>
        `;
      })
      .join("");

    notesArchiveListWrap.querySelectorAll(".archive-edit-btn").forEach((btn) => {
      btn.addEventListener("click", () => onOpenQtDate(btn.dataset.archiveDate));
    });
    notesArchiveListWrap.querySelectorAll(".archive-del-btn").forEach((btn) => {
      btn.addEventListener("click", () => handleDeleteQtRecord(btn.dataset.archiveDate));
    });
  }

  function renderQtView() {
    if (!calendarGrid || !notesDetailCard) return;

    const { ym, completedCount, copyDoneCount, noteCount, totalMonthDays, monthPct } = getCurrentMonthQtStats();
    const [yearStr, monthStr] = ym.split("-");
    const year = Number(yearStr);
    const month = Number(monthStr);

    if (calendarMonthTitle) {
      calendarMonthTitle.textContent = `${year}년 ${month}월`;
    }
    if (prevMonthBtn) prevMonthBtn.disabled = state.calendarMonthIndex <= 0;
    if (nextMonthBtn) nextMonthBtn.disabled = state.calendarMonthIndex >= AVAILABLE_MONTHS.length - 1;

    if (!state.selectedCalendarDate.startsWith(ym)) {
      const todayIso = getTodayLocalIso();
      state.selectedCalendarDate = todayIso.startsWith(ym) ? todayIso : `${ym}-01`;
    }

    const streakDays = calcStreakDays(state.qtRecords);
    const streakBadge = document.getElementById("notesStreakBadge");
    if (streakBadge) {
      streakBadge.textContent = streakDays > 0 ? `연속 묵상 🌱 ${streakDays}일째` : "오늘 묵상 시작 🌱";
    }

    if (notesMonthProgressLabel) {
      notesMonthProgressLabel.textContent = `${month}월 묵상 달성률 (${completedCount}/${totalMonthDays}일)`;
    }
    if (notesMonthProgressPct) {
      notesMonthProgressPct.textContent = `${monthPct}%`;
    }
    if (notesMonthProgressFill) {
      notesMonthProgressFill.style.width = `${Math.min(100, monthPct)}%`;
    }

    if (notesSummaryGrid) {
      notesSummaryGrid.innerHTML = `
        <span class="notes-inline-stat">한 구절 필사 <strong>${copyDoneCount}회</strong></span>
        <span class="notes-inline-dot" aria-hidden="true">·</span>
        <span class="notes-inline-stat">작성한 노트 <strong>${noteCount}개</strong></span>
      `;
    }

    const isCal = notesViewMode === "calendar";
    if (notesViewCalBtn) {
      notesViewCalBtn.classList.toggle("is-active", isCal);
      notesViewCalBtn.setAttribute("aria-pressed", String(isCal));
    }
    if (notesViewListBtn) {
      notesViewListBtn.classList.toggle("is-active", !isCal);
      notesViewListBtn.setAttribute("aria-pressed", String(!isCal));
    }
    if (notesCalendarCard) notesCalendarCard.hidden = !isCal;
    if (notesDetailCard) notesDetailCard.hidden = !isCal;
    if (notesArchiveListWrap) notesArchiveListWrap.hidden = isCal;

    const firstWeekday = new Date(year, month - 1, 1).getDay();
    const daysInMonth = new Date(year, month, 0).getDate();
    const todayIso = getTodayLocalIso();
    const entryMap = new Map(state.qtEntries.map((e) => [e.date, e]));

    if (!isCal) {
      renderArchiveList(entryMap);
      return;
    }

    let gridHtml = "";
    for (let i = 0; i < firstWeekday; i += 1) {
      gridHtml += `<div class="calendar-cell-empty" aria-hidden="true"></div>`;
    }

    for (let day = 1; day <= daysInMonth; day += 1) {
      const dayStr = String(day).padStart(2, "0");
      const dateStr = `${ym}-${dayStr}`;
      const hasEntry = entryMap.has(dateStr);
      const rec = state.qtRecords[dateStr];
      const isCompleted = Boolean(rec && rec.completed);
      const hasActivity = hasAnyRecordActivity(rec);
      const isSelected = dateStr === state.selectedCalendarDate;
      const isToday = dateStr === todayIso;

      const classes = [
        "calendar-day",
        isCompleted ? "is-completed" : "",
        !isCompleted && hasActivity ? "has-activity" : "",
        isSelected ? "is-selected" : "",
        isToday ? "is-today" : ""
      ].filter(Boolean).join(" ");

      gridHtml += `
        <button type="button" class="${classes}" data-cal-date="${dateStr}" ${hasEntry ? "" : "disabled"} aria-label="${month}월 ${day}일${isCompleted ? " 묵상 완료" : hasActivity ? " 기록 있음" : ""}">
          <span class="calendar-day-num">${day}</span>
          <span class="calendar-day-dot" aria-hidden="true"></span>
        </button>
      `;
    }

    calendarGrid.innerHTML = gridHtml;
    calendarGrid.querySelectorAll(".calendar-day[data-cal-date]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.selectedCalendarDate = btn.dataset.calDate;
        renderQtView();
      });
    });

    const entry = entryMap.get(state.selectedCalendarDate);
    if (!entry) {
      notesDetailCard.innerHTML = `<p class="card-body">선택한 날짜의 큐티 데이터를 찾을 수 없습니다.</p>`;
      return;
    }

    const rec = getRecord(state.qtRecords, entry.date);
    const filledBlanks = rec.blanks
      .map((b, i) => ({ word: String(b || "").trim(), idx: i + 1 }))
      .filter((item) => item.word.length > 0);
    const hasBlanks = filledBlanks.length > 0;
    const hasNotes = Boolean(rec.noteText.trim() || rec.sermonNoteText.trim() || rec.copyText.trim() || hasBlanks);

    notesDetailCard.innerHTML = `
      <div class="qt-hero-top">
        <span class="qt-day-badge${entry.is_sunday ? " is-sunday" : ""}">${escapeHtml(formatKoreanDate(entry))}</span>
        <span class="qt-ref-pill">${escapeHtml(entry.passage_ref || "")}</span>
      </div>
      <h3 class="card-title">${escapeHtml(entry.title || "")}</h3>

      <div class="detail-badges-row">
        <span class="detail-badge${rec.completed ? " is-done" : ""}">${rec.completed ? "묵상 완료 ✓" : "묵상 미완료"}</span>
        ${!entry.is_sunday ? `<span class="detail-badge${rec.copyDone ? " is-done" : ""}">${rec.copyDone ? "필사 완료 ✓" : "필사 전"}</span>` : ""}
      </div>

      ${rec.noteText.trim() ? `
        <div class="detail-block">
          <p class="detail-block-label">내가 적은 묵상노트</p>
          <p class="detail-block-text">${escapeHtml(rec.noteText)}</p>
        </div>` : ""}

      ${rec.sermonNoteText.trim() ? `
        <div class="detail-block">
          <p class="detail-block-label">주일 말씀 노트</p>
          <p class="detail-block-text">${escapeHtml(rec.sermonNoteText)}</p>
        </div>` : ""}

      ${rec.copyText.trim() ? `
        <div class="detail-block">
          <p class="detail-block-label">한 구절 필사 기록</p>
          <p class="detail-block-text">${escapeHtml(rec.copyText)}</p>
        </div>` : ""}

      ${hasBlanks ? `
        <div class="detail-block">
          <p class="detail-block-label">내가 채운 빈칸</p>
          <p class="detail-block-text">${escapeHtml(filledBlanks.map((b) => `${b.idx}) ${b.word}`).join(" · "))}</p>
        </div>` : ""}

      ${!hasNotes ? `<p class="card-note">아직 이 날 작성한 필사나 묵상노트가 없습니다. 아래 버튼을 눌러 오늘의 말씀을 묵상해 보세요.</p>` : ""}

      <div class="detail-actions-row">
        <button type="button" id="openQtDateBtn" class="open-qt-btn">${hasNotes || rec.completed ? "묵상 수정하기" : "이 날 묵상 열기"}</button>
        ${hasNotes || rec.completed ? `<button type="button" id="deleteQtDateBtn" class="delete-qt-record-btn">삭제</button>` : ""}
      </div>
    `;

    const openQtDateBtn = document.getElementById("openQtDateBtn");
    if (openQtDateBtn) {
      openQtDateBtn.addEventListener("click", () => {
        onOpenQtDate(entry.date);
      });
    }

    const deleteQtDateBtn = document.getElementById("deleteQtDateBtn");
    if (deleteQtDateBtn) {
      deleteQtDateBtn.addEventListener("click", () => {
        handleDeleteQtRecord(entry.date);
      });
    }
  }

  function renderKrvView() {
    if (!myNoteKrvList) return;

    const defaultTotal = (state.readingPlanDays && state.readingPlanDays.length) || 365;
    const defaultDone = state.bibleDoneSet ? state.bibleDoneSet.size : 0;

    const planCards = [
      {
        id: "default-365",
        title: "기본 · 성경 전체 365일 통독",
        subtitle: "개역한글판 · 성경 66권 전체",
        done: defaultDone,
        total: defaultTotal,
        isActive: state.activePlanId === "default-365"
      },
      ...(state.customPlans || []).map((p) => ({
        id: p.id,
        title: p.title,
        subtitle: `맞춤 통독 · ${SCOPE_LABELS[p.scope] || "성경"}`,
        done: Array.isArray(p.doneDays) ? p.doneDays.length : 0,
        total: Math.max(1, Number(p.totalDays) || 1),
        isActive: state.activePlanId === p.id
      }))
    ];

    myNoteKrvList.innerHTML = planCards
      .map((plan) => {
        const pctNum = Math.min(100, (plan.done / plan.total) * 100);
        const pctLabel = formatShortPct(plan.done, plan.total);
        return `
          <article class="paper-card mynote-krv-card${plan.isActive ? " is-active-plan" : ""}">
            <div class="mynote-krv-top">
              <div class="mynote-krv-title-wrap">
                <h3 class="mynote-krv-title">${escapeHtml(plan.title)}</h3>
                <p class="mynote-krv-sub">${escapeHtml(plan.subtitle)}</p>
              </div>
              <strong class="mynote-krv-pct">${escapeHtml(pctLabel)}</strong>
            </div>

            <div class="progress-track" aria-hidden="true">
              <div class="progress-fill is-krv" style="width: ${pctNum}%;"></div>
            </div>

            <div class="mynote-krv-footer">
              <span class="mynote-krv-count">${plan.done} / ${plan.total}일 완료</span>
              <button type="button" class="mynote-krv-open-btn" data-open-krv-plan="${escapeHtml(plan.id)}">
                이어서 읽기 →
              </button>
            </div>
          </article>
        `;
      })
      .join("");

    myNoteKrvList.querySelectorAll("[data-open-krv-plan]").forEach((btn) => {
      btn.addEventListener("click", () => {
        if (typeof onOpenKrvPlan === "function") {
          onOpenKrvPlan(btn.dataset.openKrvPlan);
        }
      });
    });
  }

  function persistWeryeEntry(programId, nextEntry) {
    if (!state.weryeProgress || typeof state.weryeProgress !== "object") {
      state.weryeProgress = {};
    }
    state.weryeProgress[programId] = nextEntry;
    saveWeryeProgress(state.weryeProgress);

    if (state.currentUser) {
      upsertWeryeProgressInDb(state.currentUser.id, programId, nextEntry);
    }
    renderOverviewCards();
    renderWeryeView();
  }

  function renderWeryeView() {
    if (!myNoteWeryeList) return;
    const programs = typeof getWeryePrograms === "function" ? getWeryePrograms() : [];

    if (!programs.length) {
      if (!loadingWeryeForNotes && typeof ensureWeryeProgramsLoaded === "function") {
        loadingWeryeForNotes = true;
        myNoteWeryeList.innerHTML = `
          <article class="paper-card">
            <p class="card-body" style="margin:0;">WE례교회 성경읽기 과정을 불러오고 있습니다...</p>
          </article>
        `;
        ensureWeryeProgramsLoaded().finally(() => {
          loadingWeryeForNotes = false;
          renderOverviewCards();
          renderWeryeView();
        });
        return;
      }
      myNoteWeryeList.innerHTML = `
        <article class="paper-card">
          <p class="card-body" style="margin:0;">WE례교회 성경읽기 과정 정보를 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.</p>
        </article>
      `;
      return;
    }

    const todayIso = getTodayLocalIso();

    myNoteWeryeList.innerHTML = programs
      .map((p) => {
        const isOpen = Boolean(p.is_open);
        const entry = getWeryeEntry(p.id);
        const isJoined = entry.joined;
        const checkedToday = entry.checkedDates.includes(todayIso);
        const totalChecked = entry.checkedDates.length;

        const isRtb = p.id === "rtb-ot" || p.id === "rtb-nt";
        const displayTitle = isRtb && p.subtitle ? `${p.title} · ${p.subtitle}` : (p.title || "");
        const displaySub = p.current_book || p.subtitle || "";

        return `
          <article class="paper-card mynote-werye-card${isJoined ? " is-joined" : ""}">
            <div class="mynote-werye-head">
              <span class="werye-status-badge ${isOpen ? "is-open" : "is-closed"}">
                ${isOpen ? '<span class="werye-status-dot" aria-hidden="true"></span><span>신청 중</span>' : "<span>신청 기간 아님</span>"}
              </span>
              <button
                type="button"
                class="mynote-join-toggle-btn${isJoined ? " is-joined" : ""}"
                data-werye-join="${escapeHtml(p.id)}"
                aria-pressed="${isJoined}"
              >
                ${isJoined ? "참여 중 ✓" : "참여하기"}
              </button>
            </div>

            <div class="mynote-werye-info">
              <h3 class="mynote-werye-title">${escapeHtml(displayTitle)}</h3>
              ${displaySub ? `<p class="mynote-werye-sub">${escapeHtml(displaySub)}</p>` : ""}
            </div>

            ${isJoined ? `
              <div class="mynote-werye-check-row">
                <span class="mynote-werye-total">총 <strong>${totalChecked}일</strong> 읽음</span>
                <button
                  type="button"
                  class="mynote-today-check-btn${checkedToday ? " is-checked" : ""}"
                  data-werye-check="${escapeHtml(p.id)}"
                  aria-pressed="${checkedToday}"
                >
                  ${checkedToday ? "오늘 읽음 ✓" : "오늘 읽음 체크"}
                </button>
              </div>
            ` : ""}
          </article>
        `;
      })
      .join("");

    myNoteWeryeList.querySelectorAll("[data-werye-join]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const pid = btn.dataset.weryeJoin;
        const cur = getWeryeEntry(pid);
        const nextJoined = !cur.joined;
        persistWeryeEntry(pid, {
          joined: nextJoined,
          checkedDates: cur.checkedDates
        });
        showToast(nextJoined ? "참여 중인 과정에 추가했습니다." : "참여 표시를 해제했습니다.");
      });
    });

    myNoteWeryeList.querySelectorAll("[data-werye-check]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const pid = btn.dataset.weryeCheck;
        const cur = getWeryeEntry(pid);
        const set = new Set(cur.checkedDates);
        let nextChecked = false;
        if (set.has(todayIso)) {
          set.delete(todayIso);
          nextChecked = false;
        } else {
          set.add(todayIso);
          nextChecked = true;
        }
        persistWeryeEntry(pid, {
          joined: true,
          checkedDates: [...set].sort()
        });
        showToast(nextChecked ? "오늘의 성경읽기를 완료했습니다!" : "오늘 읽음 체크를 취소했습니다.");
      });
    });
  }

  async function subscribeWebPush(reminderTime) {
    if (!("serviceWorker" in navigator) || !("PushManager" in window)) {
      return { ok: false, reason: "unsupported" };
    }
    try {
      const reg = await navigator.serviceWorker.ready;
      let sub = await reg.pushManager.getSubscription();
      if (!sub) {
        sub = await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC_KEY)
        });
      }
      const subJson = sub && typeof sub.toJSON === "function" ? sub.toJSON() : null;
      const endpoint = subJson && subJson.endpoint;
      const p256dh = subJson && subJson.keys && subJson.keys.p256dh;
      const authKey = subJson && subJson.keys && subJson.keys.auth;
      if (!endpoint || !p256dh || !authKey) {
        return { ok: false, reason: "invalid-subscription" };
      }
      if (state.currentUser) {
        const saved = await upsertPushSubscriptionInDb(state.currentUser.id, {
          endpoint,
          p256dh,
          authKey,
          reminderTime,
          isEnabled: true
        });
        return { ok: saved, reason: saved ? "saved" : "db-error" };
      }
      return { ok: true, reason: "local-only" };
    } catch {
      return { ok: false, reason: "subscribe-error" };
    }
  }

  async function handleReminderToggle(nextEnabled, toggleInputEl) {
    const curTime = (state.qtReminder && state.qtReminder.time) || "06:00";
    const env = detectReminderEnv();

    if (!nextEnabled) {
      state.qtReminder = { enabled: false, time: curTime };
      saveQtReminder(state.qtReminder);
      renderOverviewCards();
      if (state.currentUser) {
        await updateReminderTimeInDb(state.currentUser.id, {
          reminderTime: curTime,
          isEnabled: false
        });
      }
      showToast("매일 묵상 알림을 껐습니다.");
      return;
    }

    if (env.type === "inapp" || !("Notification" in window)) {
      state.qtReminder = { enabled: true, time: curTime };
      saveQtReminder(state.qtReminder);
      renderOverviewCards();
      showToast(
        env.type === "inapp"
          ? "인앱 브라우저에서는 알림이 제한돼요. 외부 브라우저로 열면 알림이 울려요."
          : "이 기기에서는 웹 알림을 지원하지 않지만 설정 시간을 저장했어요."
      );
      return;
    }

    let permission = Notification.permission;
    if (permission === "default") {
      try {
        permission = await Notification.requestPermission();
      } catch {
        permission = "denied";
      }
    }

    if (permission !== "granted") {
      state.qtReminder = { enabled: false, time: curTime };
      saveQtReminder(state.qtReminder);
      if (toggleInputEl) toggleInputEl.checked = false;
      renderOverviewCards();
      showToast("알림 권한이 차단되어 있어요. 브라우저 설정에서 알림을 허용해 주세요.");
      return;
    }

    state.qtReminder = { enabled: true, time: curTime };
    saveQtReminder(state.qtReminder);
    renderOverviewCards();

    if (!state.currentUser) {
      showToast("알림 시간을 저장했어요. 로그인하시면 매일 푸시 알림을 받을 수 있어요.");
      return;
    }

    const res = await subscribeWebPush(curTime);
    if (res.ok) {
      showToast(`매일 ${formatKoreanTimeOption(curTime)}에 한구절 묵상 알림을 보내드릴게요!`);
    } else if (res.reason === "unsupported") {
      showToast("이 브라우저는 백그라운드 푸시를 지원하지 않아요. 홈 화면에 추가 후 이용해 보세요.");
    } else {
      showToast("알림 설정을 저장했어요. 푸시 등록에 잠시 문제가 있어 다시 시도해 주세요.");
    }
  }

  async function handleReminderTimeChange(nextTime) {
    const safeTime = typeof nextTime === "string" && /^\d{2}:\d{2}$/.test(nextTime) ? nextTime : "06:00";
    const curEnabled = Boolean(state.qtReminder && state.qtReminder.enabled);
    state.qtReminder = { enabled: curEnabled, time: safeTime };
    saveQtReminder(state.qtReminder);
    renderOverviewCards();

    if (state.currentUser) {
      await updateReminderTimeInDb(state.currentUser.id, {
        reminderTime: safeTime,
        isEnabled: curEnabled
      });
    }
    showToast(`알림 시간을 ${formatKoreanTimeOption(safeTime)}으로 변경했습니다.`);
  }

  async function handleTestNotification() {
    const env = detectReminderEnv();
    if (env.type === "inapp") {
      showToast("카카오톡 등 인앱 브라우저에서는 알림이 울리지 않아요. 외부 브라우저에서 열어주세요.");
      return;
    }
    if (!("Notification" in window)) {
      showToast("현재 브라우저에서는 알림 기능을 지원하지 않습니다.");
      return;
    }

    let permission = Notification.permission;
    if (permission === "default") {
      try {
        permission = await Notification.requestPermission();
      } catch {
        permission = "denied";
      }
    }

    if (permission !== "granted") {
      showToast("알림 권한을 허용해 주셔야 테스트 알림을 받을 수 있어요.");
      return;
    }

    const title = "위례교회 한구절 묵상";
    const options = {
      body: "매일 설정한 시간에 오늘의 말씀 알림이 도착해요 🌱",
      icon: "./assets/icon-192.png",
      badge: "./assets/icon-192.png",
      tag: "werye-qt-test",
      data: { url: "./" }
    };

    try {
      if ("serviceWorker" in navigator) {
        const reg = await navigator.serviceWorker.ready;
        if (reg && typeof reg.showNotification === "function") {
          await reg.showNotification(title, options);
          showToast("테스트 알림을 보냈습니다!");
          return;
        }
      }
      new Notification(title, options);
      showToast("테스트 알림을 보냈습니다!");
    } catch {
      try {
        new Notification(title, options);
        showToast("테스트 알림을 보냈습니다!");
      } catch {
        showToast("알림 표시 중 오류가 발생했습니다. 기기 알림 설정을 확인해 주세요.");
      }
    }
  }

  function renderProfileView() {
    if (!myNoteProfileRoot) return;

    const user = state.currentUser;
    const displayName = user ? getUserDisplayName(user) : "둘러보기 모드";
    const userEmail = user && user.email ? user.email : "로그인하면 기기 간 기록이 자동 저장돼요";
    const avatarInitial = user ? (displayName.trim().charAt(0) || "성") : "나";

    const room = state.darakbang && state.darakbang.room ? state.darakbang.room : null;
    const membership = state.darakbang && state.darakbang.membership ? state.darakbang.membership : null;
    const isLeader = Boolean(
      room &&
        user &&
        (room.leader_id === user.id || (membership && membership.role === "leader"))
    );
    const roleLabel = isLeader ? "순장" : "순원";

    const reminder = state.qtReminder || { enabled: false, time: "06:00" };
    const env = detectReminderEnv();

    const optionsHtml = REMINDER_TIME_OPTIONS.map(
      (opt) =>
        `<option value="${opt.value}"${opt.value === reminder.time ? " selected" : ""}>${escapeHtml(opt.label)}</option>`
    ).join("");

    myNoteProfileRoot.innerHTML = `
      <article class="paper-card profile-card">
        <p class="card-eyebrow">내 프로필</p>
        <div class="profile-header-row">
          <div class="profile-avatar${user ? "" : " is-guest"}" aria-hidden="true">${escapeHtml(avatarInitial)}</div>
          <div class="profile-user-meta">
            <h3 class="profile-user-name">${escapeHtml(displayName)}</h3>
            <p class="profile-user-email">${escapeHtml(userEmail)}</p>
          </div>
        </div>

        <div class="profile-darakbang-row">
          <div class="profile-darakbang-info">
            <span class="profile-darakbang-label">소속 다락방</span>
            ${
              room
                ? `<div class="profile-darakbang-value">
                     <strong>${escapeHtml(room.name)}</strong>
                     <span class="profile-role-badge${isLeader ? " is-leader" : ""}">${roleLabel}</span>
                   </div>`
                : `<span class="profile-darakbang-empty">소속된 다락방이 없어요</span>`
            }
          </div>
          <button type="button" id="profileOpenDarakbangBtn" class="profile-link-btn">
            ${room ? "다락방 가기 →" : "다락방 참여하기 →"}
          </button>
        </div>

        <button type="button" id="profileAuthActionBtn" class="profile-auth-btn${user ? " is-logout" : " is-login"}">
          ${user ? "로그아웃" : "로그인 / 회원가입"}
        </button>
      </article>

      <article class="paper-card profile-card">
        <div class="reminder-header-row">
          <div class="reminder-title-wrap">
            <p class="card-eyebrow" style="margin-bottom:4px;">한구절 묵상 매일 알림</p>
            <p class="reminder-subtitle">원하는 시간에 오늘의 말씀을 받아보세요</p>
          </div>
          <label class="reminder-toggle-switch" aria-label="한구절 묵상 매일 알림 켜기/끄기">
            <input type="checkbox" id="qtReminderToggle"${reminder.enabled ? " checked" : ""} />
            <span class="reminder-toggle-slider" aria-hidden="true"></span>
          </label>
        </div>

        <div class="reminder-time-row">
          <label class="reminder-time-label" for="qtReminderTimeSelect">알림 받을 시간</label>
          <select id="qtReminderTimeSelect" class="reminder-time-select" aria-label="알림 받을 시간 선택">
            ${optionsHtml}
          </select>
        </div>

        <button type="button" id="qtReminderTestBtn" class="reminder-test-btn">
          🔔 테스트 알림 보내보기
        </button>

        <p class="reminder-env-notice${env.type !== "normal" ? " is-warn" : ""}">
          ${escapeHtml(env.message)}
        </p>
      </article>
    `;

    const openDarakbangBtn = document.getElementById("profileOpenDarakbangBtn");
    if (openDarakbangBtn) {
      openDarakbangBtn.addEventListener("click", () => {
        if (typeof onOpenDarakbang === "function") onOpenDarakbang();
      });
    }

    const authActionBtn = document.getElementById("profileAuthActionBtn");
    if (authActionBtn) {
      authActionBtn.addEventListener("click", () => {
        if (state.currentUser) {
          if (typeof onSignOut === "function") onSignOut();
        } else {
          if (typeof onOpenAuth === "function") onOpenAuth("login");
        }
      });
    }

    const reminderToggle = document.getElementById("qtReminderToggle");
    if (reminderToggle) {
      reminderToggle.addEventListener("change", () => {
        handleReminderToggle(reminderToggle.checked, reminderToggle);
      });
    }

    const reminderTimeSelect = document.getElementById("qtReminderTimeSelect");
    if (reminderTimeSelect) {
      reminderTimeSelect.addEventListener("change", () => {
        handleReminderTimeChange(reminderTimeSelect.value);
      });
    }

    const reminderTestBtn = document.getElementById("qtReminderTestBtn");
    if (reminderTestBtn) {
      reminderTestBtn.addEventListener("click", () => {
        handleTestNotification();
      });
    }
  }

  function renderNotesTab() {
    renderOverviewCards();
    applyNoteSectionVisibility();
    if (activeNoteSection === "qt") {
      renderQtView();
    } else if (activeNoteSection === "krv") {
      renderKrvView();
    } else if (activeNoteSection === "werye") {
      renderWeryeView();
    } else if (activeNoteSection === "profile") {
      renderProfileView();
    }
  }

  menuCards.forEach((card) => {
    card.addEventListener("click", () => {
      setActiveSection(card.dataset.noteSection, { scrollTop: true });
    });
  });

  notesBackBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      setActiveSection("menu", { scrollTop: true });
    });
  });

  if (openWeryeGuideFromNotesBtn) {
    openWeryeGuideFromNotesBtn.addEventListener("click", () => {
      if (typeof onOpenWeryePrograms === "function") {
        onOpenWeryePrograms();
      }
    });
  }

  if (notesViewCalBtn) {
    notesViewCalBtn.addEventListener("click", () => {
      notesViewMode = "calendar";
      renderQtView();
    });
  }

  if (notesViewListBtn) {
    notesViewListBtn.addEventListener("click", () => {
      notesViewMode = "list";
      renderQtView();
    });
  }

  if (prevMonthBtn) {
    prevMonthBtn.addEventListener("click", () => {
      if (state.calendarMonthIndex > 0) {
        state.calendarMonthIndex -= 1;
        renderOverviewCards();
        renderQtView();
      }
    });
  }

  if (nextMonthBtn) {
    nextMonthBtn.addEventListener("click", () => {
      if (state.calendarMonthIndex < AVAILABLE_MONTHS.length - 1) {
        state.calendarMonthIndex += 1;
        renderOverviewCards();
        renderQtView();
      }
    });
  }

  return { renderNotesTab, showNotesMenu };
}
