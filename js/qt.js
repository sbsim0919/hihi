import { escapeHtml, formatKoreanDate, getTodayLocalIso, showToast, calcStreakDays } from "./utils.js";
import { getRecord, updateRecord } from "./storage.js";
import {
  scheduleQtUpsert,
  getUserDisplayName,
  upsertDarakbangQtPost,
  deleteDarakbangQtPost
} from "./supabaseSync.js?v=22";

export function createQtModule(state, onOpenPassage) {
  const prevDateBtn = document.getElementById("prevDateBtn");
  const nextDateBtn = document.getElementById("nextDateBtn");
  const todayDateBtn = document.getElementById("todayDateBtn");
  const qtDateInput = document.getElementById("qtDateInput");
  const qtDateDisplay = document.getElementById("qtDateDisplay");
  const qtNoticeBanner = document.getElementById("qtNoticeBanner");
  const qtContentArea = document.getElementById("qtContentArea");
  const qtWeeklyDays = document.getElementById("qtWeeklyDays");
  const qtWeeklyStreakCount = document.getElementById("qtWeeklyStreakCount");

  const WEEK_LABELS = ["월", "화", "수", "목", "금", "토", "일"];
  const saveStatusTimers = {};
  let darakbangShareTimer = null;
  let showBlankHints = true;

  function renderDarakbangShareToggleHtml(dateStr) {
    if (!state.currentUser || !state.darakbang || !state.darakbang.room) return "";
    const roomName = state.darakbang.room.name || "내 다락방";
    const isShared = state.sharedQtDates instanceof Set && state.sharedQtDates.has(dateStr);
    return `
      <label class="qt-share-darakbang-row" for="qtShareDarakbangChk">
        <input type="checkbox" id="qtShareDarakbangChk" class="qt-share-checkbox"${isShared ? " checked" : ""} />
        <span class="qt-share-label"><strong>${escapeHtml(roomName)}</strong>에도 함께 나누기</span>
      </label>
    `;
  }

  function renderWeeklyStrip(currentEntry) {
    if (!qtWeeklyDays || !currentEntry) return;

    const parts = currentEntry.date.split("-").map(Number);
    const baseDate = new Date(parts[0], parts[1] - 1, parts[2]);
    // 월요일 = 0, ..., 일요일 = 6
    const offsetFromMonday = (baseDate.getDay() + 6) % 7;
    const monday = new Date(baseDate);
    monday.setDate(baseDate.getDate() - offsetFromMonday);

    const entryMap = new Map(state.qtEntries.map((e, i) => [e.date, i]));
    const toIso = (d) => {
      const y = d.getFullYear();
      const m = String(d.getMonth() + 1).padStart(2, "0");
      const day = String(d.getDate()).padStart(2, "0");
      return `${y}-${m}-${day}`;
    };

    let html = "";
    for (let i = 0; i < 7; i += 1) {
      const d = new Date(monday);
      d.setDate(monday.getDate() + i);
      const iso = toIso(d);
      const hasEntry = entryMap.has(iso);
      const rec = state.qtRecords[iso];
      const isDone = Boolean(rec && rec.completed);
      const isSelected = iso === currentEntry.date;

      const classes = [
        "week-day-circle",
        isDone ? "is-done" : "",
        isSelected ? "is-selected" : ""
      ].filter(Boolean).join(" ");

      html += `
        <button type="button" class="${classes}" data-week-date="${iso}" ${hasEntry ? "" : "disabled"} aria-label="${d.getMonth() + 1}월 ${d.getDate()}일 ${WEEK_LABELS[i]}요일${isDone ? " 묵상 완료" : ""}" aria-pressed="${isSelected}">
          ${WEEK_LABELS[i]}
        </button>
      `;
    }

    qtWeeklyDays.innerHTML = html;
    qtWeeklyDays.querySelectorAll(".week-day-circle[data-week-date]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const targetIdx = entryMap.get(btn.dataset.weekDate);
        if (typeof targetIdx === "number") {
          state.currentDateIndex = targetIdx;
          qtNoticeBanner.hidden = true;
          renderCurrentQt();
          window.scrollTo({ top: 0, behavior: "smooth" });
        }
      });
    });

    if (qtWeeklyStreakCount) {
      qtWeeklyStreakCount.textContent = String(calcStreakDays(state.qtRecords));
    }
  }

  function saveAndSyncQt(dateStr, patch, statusKey) {
    const next = updateRecord(state.qtRecords, dateStr, patch);
    if (statusKey) flashSaveStatus(statusKey);
    if (state.currentUser) {
      scheduleQtUpsert(state.currentUser.id, dateStr, next);
    }
    return next;
  }

  function flashSaveStatus(statusKey) {
    const el = qtContentArea.querySelector(`[data-save-status="${statusKey}"]`);
    if (!el) return;
    el.textContent = "자동 저장됨";
    el.classList.add("is-visible");
    if (saveStatusTimers[statusKey]) {
      clearTimeout(saveStatusTimers[statusKey]);
    }
    saveStatusTimers[statusKey] = setTimeout(() => {
      el.classList.remove("is-visible");
    }, 1800);
  }

  function findInitialDateIndex() {
    const todayIso = getTodayLocalIso();
    const exactIdx = state.qtEntries.findIndex((e) => e.date === todayIso);
    if (exactIdx !== -1) {
      return { index: exactIdx, isExactToday: true, todayIso };
    }
    if (todayIso < state.qtEntries[0].date) {
      return { index: 0, isExactToday: false, todayIso };
    }
    return { index: state.qtEntries.length - 1, isExactToday: false, todayIso };
  }

  function renderBlankInteractiveHtml(maskedText, savedBlanks, answers = []) {
    const tokenRegex = /\(([＿_\s]+)\)/g;
    let lastIndex = 0;
    let blankIdx = 0;
    let html = "";
    let match;

    while ((match = tokenRegex.exec(maskedText)) !== null) {
      html += escapeHtml(maskedText.slice(lastIndex, match.index));
      const compactLen = match[1].replace(/\s+/g, "").length;
      const answerHint = Array.isArray(answers) && answers[blankIdx] ? String(answers[blankIdx]).trim() : "";
      const basisLen = Math.max(compactLen, answerHint.length);
      const widthPx = Math.min(260, Math.max(68, basisLen * 15 + 26));
      const val = typeof savedBlanks[blankIdx] === "string" ? savedBlanks[blankIdx] : "";
      const dynamicWidth = Math.max(widthPx, Math.min(280, val.length * 15 + 28));
      const placeholderText = showBlankHints && answerHint ? answerHint : `빈칸 ${blankIdx + 1}`;
      html += `<input type="text" class="blank-inline-input" data-blank-index="${blankIdx}" data-base-width="${widthPx}" data-answer-hint="${escapeHtml(answerHint)}" value="${escapeHtml(val)}" placeholder="${escapeHtml(placeholderText)}" aria-label="빈칸 ${blankIdx + 1}" style="width: ${dynamicWidth}px;" />`;
      blankIdx += 1;
      lastIndex = tokenRegex.lastIndex;
    }
    html += escapeHtml(maskedText.slice(lastIndex));
    return html;
  }

  function renderCompleteButtonHtml(record, labelText) {
    const isDone = record.completed;
    return `
      <div class="qt-complete-wrap">
        <button type="button" id="qtCompleteBtn" class="qt-complete-btn${isDone ? " is-completed" : ""}" aria-pressed="${isDone}">
          <span>${isDone ? `${labelText} 완료됨 ✓` : `${labelText} 완료하기`}</span>
        </button>
      </div>
    `;
  }

  function calcCopyProgress(copyText, targetVerse) {
    const cleanTarget = String(targetVerse || "").replace(/\s+/g, "");
    const cleanCopy = String(copyText || "").replace(/\s+/g, "");
    if (!cleanTarget.length) return 0;
    return Math.min(100, Math.round((cleanCopy.length / cleanTarget.length) * 100));
  }

  async function copyVerseToClipboard(text) {
    try {
      await navigator.clipboard.writeText(text);
      showToast("말씀 구절을 복사했습니다.");
    } catch {
      showToast("복사 기능을 사용할 수 없는 환경입니다.");
    }
  }

  function renderFamilyWorshipCards(entry, record) {
    const fw = entry.family_worship || {};
    const questions = Array.isArray(fw.sharing_questions) ? fw.sharing_questions : [];
    const prayers = Array.isArray(fw.blessing_prayers) ? fw.blessing_prayers : [];

    return `
      <article class="paper-card">
        <div class="qt-hero-top">
          <div style="display:inline-flex;align-items:center;gap:6px;">
            <span class="qt-day-badge is-sunday">주일 가정예배</span>
            <span id="qtHeroDoneBadge" class="qt-done-pill"${record.completed ? "" : " hidden"}>완료 ✓</span>
          </div>
          <button type="button" id="qtReadPassageBtn" class="qt-read-passage-btn" title="365 성경통독에서 오늘의 본문 읽기">
            오늘의 본문 읽기 →
          </button>
        </div>
        <h2 class="card-title">${escapeHtml(entry.title || "주일 가정예배")}</h2>
        <p class="card-body" style="margin-bottom: 0;">${escapeHtml(fw.creed || "사도신경으로 신앙을 고백해요.")}</p>
      </article>

      <article class="paper-card">
        <div class="card-header-row">
          <p class="card-eyebrow">성경을 읽어요</p>
          <button type="button" id="copyKeyVerseBtn" class="copy-verse-btn">구절 복사</button>
        </div>
        <p class="qt-ref-pill">${escapeHtml(entry.key_verse_ref || entry.passage_ref || "")}</p>
        <blockquote class="qt-verse-box">${escapeHtml(entry.key_verse || "")}</blockquote>
      </article>

      <article class="paper-card">
        <p class="card-eyebrow">말씀을 나눠요</p>
        <p class="qt-card-body-pre">${escapeHtml(entry.meditation_guide || "")}</p>
      </article>

      ${questions.length ? `
      <article class="paper-card">
        <p class="card-eyebrow">마음을 나눠요</p>
        <ul class="qt-list">
          ${questions.map((q) => `<li class="qt-list-item">${escapeHtml(q)}</li>`).join("")}
        </ul>
      </article>` : ""}

      ${prayers.length ? `
      <article class="paper-card">
        <p class="card-eyebrow">기도로 축복해요</p>
        <ul class="qt-list">
          ${prayers.map((p) => {
            const text = String(p).trim();
            const m = text.match(/^((?:\d+\.\s*)?[^\n]+?기도문)\s*([\s\S]+)$/);
            if (m) {
              return `<li class="qt-list-item"><span class="qt-sub-heading">${escapeHtml(m[1])}</span>${escapeHtml(m[2])}</li>`;
            }
            const lines = text.split("\n");
            if (lines.length > 1) {
              return `<li class="qt-list-item"><span class="qt-sub-heading">${escapeHtml(lines[0])}</span>${escapeHtml(lines.slice(1).join("\n"))}</li>`;
            }
            return `<li class="qt-list-item">${escapeHtml(text)}</li>`;
          }).join("")}
        </ul>
      </article>` : ""}

      <article class="paper-card">
        <div class="card-header-row">
          <p class="card-eyebrow">가정예배 나눔 메모</p>
          <span class="save-status" data-save-status="note"></span>
        </div>
        <textarea id="qtNoteInput" class="qt-textarea" placeholder="가족과 나눈 은혜나 기도제목을 자유롭게 적어보세요.">${escapeHtml(record.noteText)}</textarea>
        ${renderDarakbangShareToggleHtml(entry.date)}
      </article>

      ${renderCompleteButtonHtml(record, "오늘의 가정예배")}
    `;
  }

  function renderSundaySermonNoteCards(entry, record) {
    return `
      <article class="paper-card">
        <div class="qt-hero-top">
          <div style="display:inline-flex;align-items:center;gap:6px;">
            <span class="qt-day-badge is-sunday">주일 말씀 묵상</span>
            <span id="qtHeroDoneBadge" class="qt-done-pill"${record.completed ? "" : " hidden"}>완료 ✓</span>
          </div>
          <button type="button" id="qtReadPassageBtn" class="qt-read-passage-btn" title="365 성경통독에서 오늘의 본문 읽기">
            오늘의 본문 읽기 →
          </button>
        </div>
        <h2 class="card-title">${escapeHtml(entry.title || "")}</h2>
        ${entry.passage_summary ? `<p class="qt-card-body-pre">${escapeHtml(entry.passage_summary)}</p>` : ""}
      </article>

      <article class="paper-card">
        <div class="card-header-row">
          <p class="card-eyebrow">오늘의 한 구절</p>
          <button type="button" id="copyKeyVerseBtn" class="copy-verse-btn">구절 복사</button>
        </div>
        <p class="qt-ref-pill">${escapeHtml(entry.key_verse_ref || "")}</p>
        <blockquote class="qt-verse-box">${escapeHtml(entry.key_verse || "")}</blockquote>
      </article>

      <article class="paper-card">
        <p class="card-eyebrow">한 구절 묵상</p>
        <p class="qt-card-body-pre">${escapeHtml(entry.meditation_guide || "")}</p>
      </article>

      <article class="paper-card">
        <div class="card-header-row">
          <p class="card-eyebrow">묵상노트</p>
          <span class="save-status" data-save-status="note"></span>
        </div>
        ${entry.meditation_note_prompt ? `<p class="qt-card-body-pre">${escapeHtml(entry.meditation_note_prompt)}</p>` : ""}
        <textarea id="qtNoteInput" class="qt-textarea" placeholder="오늘 말씀을 통해 받은 마음과 기도를 적어보세요.">${escapeHtml(record.noteText)}</textarea>
      </article>

      <article class="paper-card">
        <div class="card-header-row">
          <p class="card-eyebrow">주일 말씀 노트</p>
          <span class="save-status" data-save-status="sermon"></span>
        </div>
        <textarea id="qtSermonNoteInput" class="qt-textarea" placeholder="주일 예배 설교 말씀 중 기억에 남는 내용과 결단을 적어보세요.">${escapeHtml(record.sermonNoteText)}</textarea>
        ${renderDarakbangShareToggleHtml(entry.date)}
      </article>

      ${renderCompleteButtonHtml(record, "오늘의 묵상")}
    `;
  }

  function renderWeekdayCards(entry, record) {
    const blankText = entry.fill_in_blank && entry.fill_in_blank.masked_text ? entry.fill_in_blank.masked_text : "";
    const blankAnswers = entry.fill_in_blank && Array.isArray(entry.fill_in_blank.answers) ? entry.fill_in_blank.answers : [];
    const churchTag = entry.church_prayer_tag ? `<span class="qt-prayer-tag">${escapeHtml(entry.church_prayer_tag)}</span>` : "";
    const copyPct = calcCopyProgress(record.copyText, entry.key_verse);

    return `
      <article class="paper-card">
        <div class="qt-hero-top">
          <div style="display:inline-flex;align-items:center;gap:6px;">
            <span class="qt-day-badge">${escapeHtml(formatKoreanDate(entry))}</span>
            <span id="qtHeroDoneBadge" class="qt-done-pill"${record.completed ? "" : " hidden"}>완료 ✓</span>
          </div>
          <button type="button" id="qtReadPassageBtn" class="qt-read-passage-btn" title="365 성경통독에서 오늘의 본문 읽기">
            오늘의 본문 읽기 →
          </button>
        </div>
        <h2 class="card-title">${escapeHtml(entry.title || "")}</h2>
        ${entry.passage_summary ? `<p class="qt-card-body-pre">${escapeHtml(entry.passage_summary)}</p>` : ""}
      </article>

      <article class="paper-card">
        <div class="card-header-row">
          <p class="card-eyebrow">오늘의 한 구절</p>
          <button type="button" id="copyKeyVerseBtn" class="copy-verse-btn">구절 복사</button>
        </div>
        <p class="qt-ref-pill">${escapeHtml(entry.key_verse_ref || "")}</p>
        <blockquote class="qt-verse-box">${escapeHtml(entry.key_verse || "")}</blockquote>
      </article>

      <article class="paper-card">
        <div class="card-header-row">
          <p class="card-eyebrow">한 구절 필사</p>
          <span class="save-status" data-save-status="copy"></span>
        </div>
        <div class="copy-guide-verse">${escapeHtml(entry.key_verse || "")}</div>
        <textarea id="qtCopyInput" class="qt-textarea" placeholder="위의 오늘의 한 구절을 보며 천천히 따라 적어보세요.">${escapeHtml(record.copyText)}</textarea>
        <div class="copy-progress-track" aria-hidden="true">
          <div id="qtCopyProgressFill" class="copy-progress-fill" style="width: ${copyPct}%;"></div>
        </div>
        <div class="copy-footer-row">
          <span id="qtCopyCount" class="char-count">${record.copyText.length}자 입력 (${copyPct}%)</span>
          <button type="button" id="qtCopyDoneBtn" class="pill-toggle-btn${record.copyDone ? " is-done" : ""}" aria-pressed="${record.copyDone}">
            ${record.copyDone ? "필사 완료 ✓" : "필사 완료 표시"}
          </button>
        </div>
      </article>

      ${blankText ? `
      <article class="paper-card">
        <div class="card-header-row">
          <p class="card-eyebrow">빈칸 채우기</p>
          <div class="blank-header-actions">
            <span class="save-status" data-save-status="blank"></span>
            ${blankAnswers.length ? `
            <button type="button" id="toggleBlankHintBtn" class="blank-hint-toggle-btn${showBlankHints ? " is-on" : ""}" aria-pressed="${showBlankHints}">
              ${showBlankHints ? "힌트 숨기기" : "힌트 보기"}
            </button>` : ""}
          </div>
        </div>
        <div class="qt-blank-box">${renderBlankInteractiveHtml(blankText, record.blanks, blankAnswers)}</div>
      </article>` : ""}

      <article class="paper-card">
        <p class="card-eyebrow">한 구절 묵상</p>
        <p class="qt-card-body-pre">${escapeHtml(entry.meditation_guide || "")}</p>
      </article>

      <article class="paper-card">
        <div class="card-header-row">
          <p class="card-eyebrow">묵상노트</p>
          <span class="save-status" data-save-status="note"></span>
        </div>
        ${entry.meditation_note_prompt ? `<p class="qt-card-body-pre">${escapeHtml(entry.meditation_note_prompt)}</p>` : ""}
        <textarea id="qtNoteInput" class="qt-textarea" placeholder="오늘 나에게 주신 말씀과 기도제목을 자유롭게 적어보세요.">${escapeHtml(record.noteText)}</textarea>
        ${renderDarakbangShareToggleHtml(entry.date)}
      </article>

      ${entry.heart_prayer ? `
      <article class="paper-card">
        <p class="card-eyebrow">심정이 통하는 기도</p>
        <p class="qt-card-body-pre">${escapeHtml(entry.heart_prayer)}</p>
      </article>` : ""}

      ${entry.church_prayer ? `
      <article class="paper-card">
        <p class="card-eyebrow">교회를 위한 기도제목 ${churchTag}</p>
        <p class="qt-card-body-pre">${escapeHtml(entry.church_prayer)}</p>
      </article>` : ""}

      ${renderCompleteButtonHtml(record, "오늘의 묵상")}
    `;
  }

  function autoResizeTextarea(el) {
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.max(104, el.scrollHeight)}px`;
  }

  function bindInteractiveHandlers(entry) {
    const dateStr = entry.date;

    const readPassageBtn = document.getElementById("qtReadPassageBtn");
    if (readPassageBtn && typeof onOpenPassage === "function") {
      readPassageBtn.addEventListener("click", () => {
        onOpenPassage(entry.passage_ref || "");
      });
    }

    const copyKeyVerseBtn = document.getElementById("copyKeyVerseBtn");
    if (copyKeyVerseBtn) {
      copyKeyVerseBtn.addEventListener("click", () => {
        const ref = entry.key_verse_ref || entry.passage_ref || "";
        const text = `${entry.key_verse || ""}\n(${ref}) - 위례교회 한구절 묵상`;
        copyVerseToClipboard(text);
      });
    }

    const copyInput = document.getElementById("qtCopyInput");
    const copyCount = document.getElementById("qtCopyCount");
    const copyProgressFill = document.getElementById("qtCopyProgressFill");
    const copyDoneBtn = document.getElementById("qtCopyDoneBtn");

    if (copyInput) {
      autoResizeTextarea(copyInput);
      copyInput.addEventListener("input", () => {
        autoResizeTextarea(copyInput);
        const val = copyInput.value;
        const pct = calcCopyProgress(val, entry.key_verse);
        if (copyCount) copyCount.textContent = `${val.length}자 입력 (${pct}%)`;
        if (copyProgressFill) copyProgressFill.style.width = `${pct}%`;
        saveAndSyncQt(dateStr, { copyText: val }, "copy");
      });
    }

    if (copyDoneBtn) {
      copyDoneBtn.addEventListener("click", () => {
        const current = getRecord(state.qtRecords, dateStr);
        const nextDone = !current.copyDone;
        saveAndSyncQt(dateStr, { copyDone: nextDone }, "copy");
        copyDoneBtn.classList.toggle("is-done", nextDone);
        copyDoneBtn.setAttribute("aria-pressed", String(nextDone));
        copyDoneBtn.textContent = nextDone ? "필사 완료 ✓" : "필사 완료 표시";
      });
    }

    const blankInputs = qtContentArea.querySelectorAll(".blank-inline-input");
    blankInputs.forEach((input) => {
      input.addEventListener("input", () => {
        const idx = Number(input.dataset.blankIndex);
        const baseW = Number(input.dataset.baseWidth) || 68;
        const dynamicW = Math.max(baseW, Math.min(280, input.value.length * 15 + 28));
        input.style.width = `${dynamicW}px`;
        const currentBlanks = [...getRecord(state.qtRecords, dateStr).blanks];
        currentBlanks[idx] = input.value;
        saveAndSyncQt(dateStr, { blanks: currentBlanks }, "blank");
      });
    });

    const toggleBlankHintBtn = document.getElementById("toggleBlankHintBtn");
    if (toggleBlankHintBtn) {
      toggleBlankHintBtn.addEventListener("click", () => {
        showBlankHints = !showBlankHints;
        toggleBlankHintBtn.classList.toggle("is-on", showBlankHints);
        toggleBlankHintBtn.setAttribute("aria-pressed", String(showBlankHints));
        toggleBlankHintBtn.textContent = showBlankHints ? "힌트 숨기기" : "힌트 보기";
        blankInputs.forEach((input) => {
          const idx = Number(input.dataset.blankIndex);
          const hint = input.dataset.answerHint || "";
          input.placeholder = showBlankHints && hint ? hint : `빈칸 ${idx + 1}`;
        });
      });
    }

    function getShareableNoteText() {
      const rec = getRecord(state.qtRecords, dateStr);
      if (entry.is_sunday && entry.sunday_type === "sermon_note") {
        return (rec.sermonNoteText || "").trim();
      }
      return (rec.noteText || "").trim();
    }

    function scheduleDarakbangShareSync(immediate = false) {
      const shareChk = document.getElementById("qtShareDarakbangChk");
      if (!shareChk || !shareChk.checked) return;
      if (!state.currentUser || !state.darakbang || !state.darakbang.room) return;
      const content = getShareableNoteText();
      if (!content) return;

      const run = async () => {
        const ok = await upsertDarakbangQtPost({
          darakbangId: state.darakbang.room.id,
          userId: state.currentUser.id,
          authorName: getUserDisplayName(state.currentUser),
          qtDate: dateStr,
          verseRef: entry.key_verse_ref || entry.passage_ref || "",
          verseText: entry.key_verse || "",
          content
        });
        if (ok) {
          if (!(state.sharedQtDates instanceof Set)) state.sharedQtDates = new Set();
          state.sharedQtDates.add(dateStr);
        }
      };

      if (darakbangShareTimer) clearTimeout(darakbangShareTimer);
      if (immediate) {
        run();
      } else {
        darakbangShareTimer = setTimeout(run, 750);
      }
    }

    const noteInput = document.getElementById("qtNoteInput");
    if (noteInput) {
      autoResizeTextarea(noteInput);
      noteInput.addEventListener("input", () => {
        autoResizeTextarea(noteInput);
        saveAndSyncQt(dateStr, { noteText: noteInput.value }, "note");
        scheduleDarakbangShareSync(false);
      });
    }

    const sermonNoteInput = document.getElementById("qtSermonNoteInput");
    if (sermonNoteInput) {
      autoResizeTextarea(sermonNoteInput);
      sermonNoteInput.addEventListener("input", () => {
        autoResizeTextarea(sermonNoteInput);
        saveAndSyncQt(dateStr, { sermonNoteText: sermonNoteInput.value }, "sermon");
        scheduleDarakbangShareSync(false);
      });
    }

    const shareDarakbangChk = document.getElementById("qtShareDarakbangChk");
    if (shareDarakbangChk && state.currentUser && state.darakbang && state.darakbang.room) {
      shareDarakbangChk.addEventListener("change", async () => {
        if (shareDarakbangChk.checked) {
          const content = getShareableNoteText();
          if (!content) {
            showToast("묵상 내용을 적으시면 우리 다락방에 자동으로 함께 나눠집니다!");
            return;
          }
          const ok = await upsertDarakbangQtPost({
            darakbangId: state.darakbang.room.id,
            userId: state.currentUser.id,
            authorName: getUserDisplayName(state.currentUser),
            qtDate: dateStr,
            verseRef: entry.key_verse_ref || entry.passage_ref || "",
            verseText: entry.key_verse || "",
            content
          });
          if (ok) {
            if (!(state.sharedQtDates instanceof Set)) state.sharedQtDates = new Set();
            state.sharedQtDates.add(dateStr);
            showToast(`'${state.darakbang.room.name}' 다락방에 묵상이 공유되었습니다!`);
          } else {
            shareDarakbangChk.checked = false;
            showToast("다락방 공유 중 오류가 발생했습니다.");
          }
        } else {
          await deleteDarakbangQtPost({
            darakbangId: state.darakbang.room.id,
            userId: state.currentUser.id,
            qtDate: dateStr
          });
          if (state.sharedQtDates instanceof Set) state.sharedQtDates.delete(dateStr);
          showToast("다락방 공유를 해제했습니다.");
        }
      });
    }

    const completeBtn = document.getElementById("qtCompleteBtn");
    const heroDoneBadge = document.getElementById("qtHeroDoneBadge");
    if (completeBtn) {
      const labelText = entry.sunday_type === "family_worship" ? "오늘의 가정예배" : "오늘의 묵상";
      completeBtn.addEventListener("click", () => {
        const current = getRecord(state.qtRecords, dateStr);
        const nextCompleted = !current.completed;
        saveAndSyncQt(dateStr, { completed: nextCompleted });
        completeBtn.classList.toggle("is-completed", nextCompleted);
        completeBtn.setAttribute("aria-pressed", String(nextCompleted));
        completeBtn.innerHTML = `<span>${nextCompleted ? `${labelText} 완료됨 ✓` : `${labelText} 완료하기`}</span>`;
        if (heroDoneBadge) {
          heroDoneBadge.hidden = !nextCompleted;
        }
        renderWeeklyStrip(entry);
      });
    }
  }

  function renderCurrentQt() {
    if (!state.qtEntries.length) return;
    const entry = state.qtEntries[state.currentDateIndex];
    const record = getRecord(state.qtRecords, entry.date);
    const todayIso = getTodayLocalIso();

    qtDateDisplay.textContent = formatKoreanDate(entry);
    qtDateInput.value = entry.date;
    prevDateBtn.disabled = state.currentDateIndex <= 0;
    nextDateBtn.disabled = state.currentDateIndex >= state.qtEntries.length - 1;
    todayDateBtn.disabled = entry.date === todayIso;
    renderWeeklyStrip(entry);

    if (entry.sunday_type === "family_worship") {
      qtContentArea.innerHTML = renderFamilyWorshipCards(entry, record);
    } else if (entry.is_sunday) {
      qtContentArea.innerHTML = renderSundaySermonNoteCards(entry, record);
    } else {
      qtContentArea.innerHTML = renderWeekdayCards(entry, record);
    }

    bindInteractiveHandlers(entry);
  }

  async function loadQtData(onLoaded) {
    try {
      const res = await fetch("data/qt_data.json?v=23");
      if (!res.ok) throw new Error("HTTP " + res.status);
      const data = await res.json();
      state.qtEntries = Array.isArray(data.entries) ? data.entries : [];

      if (!state.qtEntries.length) {
        qtContentArea.innerHTML = `<div class="paper-card"><p class="card-body">표시할 묵상 데이터가 없습니다.</p></div>`;
        return;
      }

      qtDateInput.min = state.qtEntries[0].date;
      qtDateInput.max = state.qtEntries[state.qtEntries.length - 1].date;

      const init = findInitialDateIndex();
      state.currentDateIndex = init.index;

      if (!init.isExactToday) {
        qtNoticeBanner.hidden = false;
        qtNoticeBanner.textContent = `현재 수록된 묵상 기간(11~12월) 밖의 날짜(${init.todayIso})여서 가장 가까운 날짜를 먼저 보여드립니다.`;
      } else {
        qtNoticeBanner.hidden = true;
      }

      renderCurrentQt();
      if (typeof onLoaded === "function") onLoaded();
    } catch {
      qtDateDisplay.textContent = "불러오기 실패";
      qtContentArea.innerHTML = `
        <div class="paper-card">
          <p class="card-eyebrow">안내</p>
          <p class="card-body">묵상 원고 데이터를 불러오지 못했습니다. 로컬 미리보기 서버 또는 인터넷 연결을 확인해 주세요.</p>
        </div>
      `;
    }
  }

  prevDateBtn.addEventListener("click", () => {
    if (state.currentDateIndex > 0) {
      state.currentDateIndex -= 1;
      qtNoticeBanner.hidden = true;
      renderCurrentQt();
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  });

  nextDateBtn.addEventListener("click", () => {
    if (state.currentDateIndex < state.qtEntries.length - 1) {
      state.currentDateIndex += 1;
      qtNoticeBanner.hidden = true;
      renderCurrentQt();
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  });

  todayDateBtn.addEventListener("click", () => {
    if (!state.qtEntries.length) return;
    const init = findInitialDateIndex();
    state.currentDateIndex = init.index;
    qtNoticeBanner.hidden = init.isExactToday;
    if (!init.isExactToday) {
      qtNoticeBanner.textContent = `오늘 날짜(${init.todayIso})가 수록 기간(11~12월) 밖이어서 가장 가까운 날짜로 이동했습니다.`;
    }
    renderCurrentQt();
    window.scrollTo({ top: 0, behavior: "smooth" });
  });

  qtDateInput.addEventListener("change", () => {
    const picked = qtDateInput.value;
    const idx = state.qtEntries.findIndex((e) => e.date === picked);
    if (idx !== -1) {
      state.currentDateIndex = idx;
      qtNoticeBanner.hidden = true;
      renderCurrentQt();
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  });

  return {
    renderCurrentQt,
    loadQtData,
    openDate(dateStr) {
      const idx = state.qtEntries.findIndex((e) => e.date === dateStr);
      if (idx !== -1) {
        state.currentDateIndex = idx;
        qtNoticeBanner.hidden = true;
        renderCurrentQt();
        window.scrollTo({ top: 0, behavior: "smooth" });
      }
    }
  };
}
