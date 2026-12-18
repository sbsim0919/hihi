import { escapeHtml, formatKoreanDate, getTodayLocalIso, showToast, calcStreakDays } from "./utils.js";
import {
  getRecord,
  hasAnyRecordActivity,
  persistRecords,
  saveWeryeProgress
} from "./storage.js?v=31";
import {
  deleteQtRecordFromDb,
  upsertWeryeProgressInDb
} from "./supabaseSync.js?v=31";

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

export function createNotesModule(state, onOpenQtDate, onDataChanged, callbacks = {}) {
  const {
    onOpenKrvPlan = null,
    onOpenWeryePrograms = null,
    getWeryePrograms = null,
    ensureWeryeProgramsLoaded = null
  } = callbacks;

  const overviewTabs = document.querySelectorAll(".mynote-overview-card[data-note-section]");
  const overviewQtValue = document.getElementById("overviewQtValue");
  const overviewQtBar = document.getElementById("overviewQtBar");
  const overviewKrvValue = document.getElementById("overviewKrvValue");
  const overviewKrvBar = document.getElementById("overviewKrvBar");
  const overviewWeryeValue = document.getElementById("overviewWeryeValue");
  const overviewWeryeSub = document.getElementById("overviewWeryeSub");

  const myNoteQtView = document.getElementById("myNoteQtView");
  const myNoteKrvView = document.getElementById("myNoteKrvView");
  const myNoteWeryeView = document.getElementById("myNoteWeryeView");
  const myNoteKrvList = document.getElementById("myNoteKrvList");
  const myNoteWeryeList = document.getElementById("myNoteWeryeList");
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

  let activeNoteSection = "qt"; // "qt" | "krv" | "werye"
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
      return { done, total, pct: Math.min(100, (done / total) * 100) };
    }
    const total = (state.readingPlanDays && state.readingPlanDays.length) || 365;
    const done = state.bibleDoneSet ? state.bibleDoneSet.size : 0;
    return { done, total, pct: Math.min(100, (done / total) * 100) };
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

  function renderOverviewCards() {
    const { completedCount, monthPct } = getCurrentMonthQtStats();
    if (overviewQtValue) overviewQtValue.textContent = `${completedCount}일`;
    if (overviewQtBar) overviewQtBar.style.width = `${Math.min(100, monthPct)}%`;

    const krv = getActiveKrvProgress();
    if (overviewKrvValue) overviewKrvValue.textContent = formatShortPct(krv.done, krv.total);
    if (overviewKrvBar) overviewKrvBar.style.width = `${krv.pct}%`;

    const todayIso = getTodayLocalIso();
    const progressMap = state.weryeProgress || {};
    const joinedEntries = Object.values(progressMap).filter((item) => item && item.joined);
    const joinedCount = joinedEntries.length;
    const todayDoneCount = joinedEntries.filter(
      (item) => Array.isArray(item.checkedDates) && item.checkedDates.includes(todayIso)
    ).length;

    if (overviewWeryeValue) {
      overviewWeryeValue.textContent = `${joinedCount}개 참여`;
    }
    if (overviewWeryeSub) {
      if (joinedCount === 0) {
        overviewWeryeSub.textContent = "둘러보기";
      } else if (todayDoneCount >= joinedCount) {
        overviewWeryeSub.textContent = `오늘 ${todayDoneCount}/${joinedCount} ✓`;
      } else {
        overviewWeryeSub.textContent = `오늘 ${todayDoneCount}/${joinedCount}`;
      }
    }
  }

  function applyNoteSectionVisibility() {
    overviewTabs.forEach((tab) => {
      const isSelected = tab.dataset.noteSection === activeNoteSection;
      tab.classList.toggle("is-active", isSelected);
      tab.setAttribute("aria-selected", String(isSelected));
    });

    if (myNoteQtView) myNoteQtView.hidden = activeNoteSection !== "qt";
    if (myNoteKrvView) myNoteKrvView.hidden = activeNoteSection !== "krv";
    if (myNoteWeryeView) myNoteWeryeView.hidden = activeNoteSection !== "werye";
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

  function renderNotesTab() {
    renderOverviewCards();
    applyNoteSectionVisibility();
    renderQtView();
    if (activeNoteSection === "krv") {
      renderKrvView();
    } else if (activeNoteSection === "werye") {
      renderWeryeView();
    }
  }

  overviewTabs.forEach((tab) => {
    tab.addEventListener("click", () => {
      const next = tab.dataset.noteSection;
      if (next !== "qt" && next !== "krv" && next !== "werye") return;
      activeNoteSection = next;
      applyNoteSectionVisibility();
      if (activeNoteSection === "qt") {
        renderQtView();
      } else if (activeNoteSection === "krv") {
        renderKrvView();
      } else if (activeNoteSection === "werye") {
        renderWeryeView();
      }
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

  return { renderNotesTab };
}
