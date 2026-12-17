import { escapeHtml, formatKoreanDate, getTodayLocalIso, showToast, calcStreakDays } from "./utils.js";
import {
  STORAGE_KEYS,
  getRecord,
  hasAnyRecordActivity,
  persistRecords,
  saveBibleDoneSet,
  saveCustomPlans,
  writeStorage
} from "./storage.js";
import { deleteQtRecordFromDb } from "./supabaseSync.js";

const AVAILABLE_MONTHS = ["2026-11", "2026-12"];

export function createNotesModule(state, onOpenQtDate, onBackupRestored) {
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
  const exportBackupBtn = document.getElementById("exportBackupBtn");
  const importBackupInput = document.getElementById("importBackupInput");
  const importBackupLabel = document.getElementById("importBackupLabel");

  let notesViewMode = "calendar"; // "calendar" | "list"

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
    if (typeof onBackupRestored === "function") onBackupRestored();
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

  function renderNotesTab() {
    if (!notesSummaryGrid || !calendarGrid || !notesDetailCard) return;

    const ym = AVAILABLE_MONTHS[state.calendarMonthIndex] || "2026-12";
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

    const streakDays = calcStreakDays(state.qtRecords);
    const streakBadge = document.getElementById("notesStreakBadge");
    if (streakBadge) {
      streakBadge.textContent = streakDays > 0 ? `연속 묵상 🌱 ${streakDays}일째` : "오늘 묵상 시작 🌱";
    }

    const totalMonthDays = monthEntries.length || 1;
    const monthPct = Math.round((completedCount / totalMonthDays) * 100);
    if (notesMonthProgressLabel) {
      notesMonthProgressLabel.textContent = `${month}월 묵상 달성률 (${completedCount}/${totalMonthDays}일)`;
    }
    if (notesMonthProgressPct) {
      notesMonthProgressPct.textContent = `${monthPct}%`;
    }
    if (notesMonthProgressFill) {
      notesMonthProgressFill.style.width = `${Math.min(100, monthPct)}%`;
    }

    notesSummaryGrid.innerHTML = `
      <div class="summary-stat-box is-highlight">
        <span class="summary-stat-num">${completedCount}일</span>
        <span class="summary-stat-label">묵상 완료</span>
      </div>
      <div class="summary-stat-box">
        <span class="summary-stat-num">${copyDoneCount}회</span>
        <span class="summary-stat-label">한 구절 필사</span>
      </div>
      <div class="summary-stat-box">
        <span class="summary-stat-num">${noteCount}개</span>
        <span class="summary-stat-label">작성한 노트</span>
      </div>
    `;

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
        renderNotesTab();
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

  if (notesViewCalBtn) {
    notesViewCalBtn.addEventListener("click", () => {
      notesViewMode = "calendar";
      renderNotesTab();
    });
  }

  if (notesViewListBtn) {
    notesViewListBtn.addEventListener("click", () => {
      notesViewMode = "list";
      renderNotesTab();
    });
  }

  if (prevMonthBtn) {
    prevMonthBtn.addEventListener("click", () => {
      if (state.calendarMonthIndex > 0) {
        state.calendarMonthIndex -= 1;
        renderNotesTab();
      }
    });
  }

  if (nextMonthBtn) {
    nextMonthBtn.addEventListener("click", () => {
      if (state.calendarMonthIndex < AVAILABLE_MONTHS.length - 1) {
        state.calendarMonthIndex += 1;
        renderNotesTab();
      }
    });
  }

  if (exportBackupBtn) {
    exportBackupBtn.addEventListener("click", () => {
      const payload = {
        version: 2,
        exportedAt: new Date().toISOString(),
        qtRecords: state.qtRecords,
        bibleDoneDays: [...state.bibleDoneSet].sort((a, b) => a - b),
        customPlans: state.customPlans,
        activePlanId: state.activePlanId
      };
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `werye-qt-backup-${getTodayLocalIso()}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      showToast("묵상·통독 기록 백업 파일을 저장했습니다.");
    });
  }

  if (importBackupLabel && importBackupInput) {
    importBackupLabel.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        importBackupInput.click();
      }
    });
  }

  if (importBackupInput) {
    importBackupInput.addEventListener("change", () => {
      const file = importBackupInput.files && importBackupInput.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const parsed = JSON.parse(String(reader.result || "{}"));
          if (!parsed || typeof parsed !== "object") throw new Error("Invalid backup");
          if (parsed.qtRecords && typeof parsed.qtRecords === "object") {
            state.qtRecords = { ...state.qtRecords, ...parsed.qtRecords };
            persistRecords(state.qtRecords);
          }
          if (Array.isArray(parsed.bibleDoneDays)) {
            parsed.bibleDoneDays.forEach((d) => {
              const num = Number(d);
              if (num >= 1 && num <= 365) state.bibleDoneSet.add(num);
            });
            saveBibleDoneSet(state.bibleDoneSet);
          }
          if (Array.isArray(parsed.customPlans)) {
            const existingMap = new Map(state.customPlans.map((p) => [p.id, p]));
            parsed.customPlans.forEach((p) => {
              if (p && p.id && p.title && p.scope && p.totalDays) {
                existingMap.set(p.id, p);
              }
            });
            state.customPlans = [...existingMap.values()];
            saveCustomPlans(state.customPlans);
          }
          if (typeof parsed.activePlanId === "string" && parsed.activePlanId) {
            state.activePlanId = parsed.activePlanId;
            writeStorage(STORAGE_KEYS.activePlanId, state.activePlanId);
          }
          renderNotesTab();
          if (typeof onBackupRestored === "function") onBackupRestored();
          showToast("묵상·통독 기록을 안전하게 불러왔습니다.");
        } catch {
          showToast("올바른 백업 파일(.json)이 아닙니다.");
        } finally {
          importBackupInput.value = "";
        }
      };
      reader.readAsText(file, "utf-8");
    });
  }

  return { renderNotesTab };
}
