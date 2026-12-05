(() => {
  const STORAGE_KEYS = {
    theme: "qt_app_theme",
    fontSize: "qt_app_font_size",
    activeTab: "qt_app_active_tab",
    records: "qt_app_records_v1",
    bibleDone: "qt_app_bible_done_v1"
  };

  const VALID_THEMES = ["light", "dark"];
  const VALID_FONT_SIZES = ["sm", "md", "lg", "xl"];
  const VALID_TABS = ["qt", "bible", "notes"];

  const htmlEl = document.documentElement;
  const themeColorMeta = document.querySelector('meta[name="theme-color"]');
  const brandHomeBtn = document.getElementById("brandHomeBtn");
  const fontButtons = document.querySelectorAll(".font-btn");
  const themeToggleBtn = document.getElementById("themeToggleBtn");
  const navTabs = document.querySelectorAll(".nav-tab");
  const tabPanels = document.querySelectorAll(".tab-panel");

  // 오늘의 큐티 요소
  const prevDateBtn = document.getElementById("prevDateBtn");
  const nextDateBtn = document.getElementById("nextDateBtn");
  const todayDateBtn = document.getElementById("todayDateBtn");
  const qtDateInput = document.getElementById("qtDateInput");
  const qtDateDisplay = document.getElementById("qtDateDisplay");
  const qtNoticeBanner = document.getElementById("qtNoticeBanner");
  const qtContentArea = document.getElementById("qtContentArea");

  // 내 묵상노트(캘린더) 요소
  const notesSummaryGrid = document.getElementById("notesSummaryGrid");
  const prevMonthBtn = document.getElementById("prevMonthBtn");
  const nextMonthBtn = document.getElementById("nextMonthBtn");
  const calendarMonthTitle = document.getElementById("calendarMonthTitle");
  const calendarGrid = document.getElementById("calendarGrid");
  const notesDetailCard = document.getElementById("notesDetailCard");

  const AVAILABLE_MONTHS = ["2026-11", "2026-12"];

  // 365 성경통독 요소
  const bibleProgressText = document.getElementById("bibleProgressText");
  const bibleProgressFill = document.getElementById("bibleProgressFill");
  const bibleResetBtn = document.getElementById("bibleResetBtn");
  const confirmResetModal = document.getElementById("confirmResetModal");
  const resetModalDesc = document.getElementById("resetModalDesc");
  const cancelResetBtn = document.getElementById("cancelResetBtn");
  const confirmResetBtn = document.getElementById("confirmResetBtn");
  const bibleModePlanBtn = document.getElementById("bibleModePlanBtn");
  const bibleModeBrowseBtn = document.getElementById("bibleModeBrowseBtn");
  const biblePlanControls = document.getElementById("biblePlanControls");
  const bibleBrowseControls = document.getElementById("bibleBrowseControls");
  const prevBibleDayBtn = document.getElementById("prevBibleDayBtn");
  const nextBibleDayBtn = document.getElementById("nextBibleDayBtn");
  const bibleDaySelect = document.getElementById("bibleDaySelect");
  const bibleBookSelect = document.getElementById("bibleBookSelect");
  const bibleChapSelect = document.getElementById("bibleChapSelect");
  const bibleContentArea = document.getElementById("bibleContentArea");

  let qtEntries = [];
  let currentDateIndex = 0;
  let qtRecords = loadAllRecords();
  let saveStatusTimers = {};
  let calendarMonthIndex = 1; // 기본 2026-12
  let selectedCalendarDate = getTodayLocalIso();

  let bibleBooks = [];
  let readingPlanDays = [];
  let bibleDataLoaded = false;
  let bibleDataLoading = false;
  let bibleDoneSet = loadBibleDoneSet();
  let bibleMode = "plan"; // "plan" | "browse"
  let currentPlanDay = 1;
  let browseBookIdx = 0;
  let browseChapter = 1;

  function readStorage(key, fallback) {
    try {
      const value = localStorage.getItem(key);
      return value !== null ? value : fallback;
    } catch {
      return fallback;
    }
  }

  function writeStorage(key, value) {
    try {
      localStorage.setItem(key, value);
    } catch {
      // 브라우저 저장소 접근이 제한된 환경에서도 화면 동작은 유지
    }
  }

  function loadAllRecords() {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.records);
      if (!raw) return {};
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === "object" ? parsed : {};
    } catch {
      return {};
    }
  }

  function persistRecords() {
    writeStorage(STORAGE_KEYS.records, JSON.stringify(qtRecords));
  }

  function loadBibleDoneSet() {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.bibleDone);
      if (!raw) return new Set();
      const arr = JSON.parse(raw);
      return Array.isArray(arr) ? new Set(arr.map(Number)) : new Set();
    } catch {
      return new Set();
    }
  }

  function saveBibleDoneSet() {
    writeStorage(STORAGE_KEYS.bibleDone, JSON.stringify([...bibleDoneSet].sort((a, b) => a - b)));
  }

  function getRecord(dateStr) {
    const base = qtRecords[dateStr] || {};
    return {
      copyText: typeof base.copyText === "string" ? base.copyText : "",
      copyDone: Boolean(base.copyDone),
      blanks: Array.isArray(base.blanks) ? base.blanks : [],
      noteText: typeof base.noteText === "string" ? base.noteText : "",
      sermonNoteText: typeof base.sermonNoteText === "string" ? base.sermonNoteText : "",
      completed: Boolean(base.completed),
      updatedAt: base.updatedAt || null
    };
  }

  function updateRecord(dateStr, patch, statusKey) {
    const next = {
      ...getRecord(dateStr),
      ...patch,
      updatedAt: new Date().toISOString()
    };
    qtRecords[dateStr] = next;
    persistRecords();
    if (statusKey) {
      flashSaveStatus(statusKey);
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

  function applyTheme(theme) {
    const safeTheme = VALID_THEMES.includes(theme) ? theme : "light";
    htmlEl.setAttribute("data-theme", safeTheme);

    const isDark = safeTheme === "dark";
    themeToggleBtn.setAttribute("aria-pressed", String(isDark));
    themeToggleBtn.setAttribute(
      "aria-label",
      isDark ? "라이트 모드로 전환" : "다크 모드로 전환"
    );

    if (themeColorMeta) {
      themeColorMeta.setAttribute("content", isDark ? "#191714" : "#FAF7F0");
    }

    writeStorage(STORAGE_KEYS.theme, safeTheme);
  }

  function applyFontSize(size) {
    const safeSize = VALID_FONT_SIZES.includes(size) ? size : "md";
    htmlEl.setAttribute("data-font-size", safeSize);

    fontButtons.forEach((btn) => {
      const isSelected = btn.dataset.size === safeSize;
      btn.classList.toggle("is-active", isSelected);
      btn.setAttribute("aria-pressed", String(isSelected));
    });

    writeStorage(STORAGE_KEYS.fontSize, safeSize);
  }

  function applyTab(tabName) {
    const safeTab = VALID_TABS.includes(tabName) ? tabName : "qt";

    navTabs.forEach((tab) => {
      const isSelected = tab.dataset.tab === safeTab;
      tab.classList.toggle("is-active", isSelected);
      tab.setAttribute("aria-selected", String(isSelected));
    });

    tabPanels.forEach((panel) => {
      const isSelected = panel.id === `panel-${safeTab}`;
      panel.classList.toggle("is-active", isSelected);
      panel.hidden = !isSelected;
    });

    writeStorage(STORAGE_KEYS.activeTab, safeTab);

    if (safeTab === "notes") {
      renderNotesTab();
    } else if (safeTab === "bible") {
      ensureBibleLoaded();
    }
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function getTodayLocalIso() {
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, "0");
    const d = String(now.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }

  function formatKoreanDate(entry) {
    const parts = entry.date.split("-");
    const month = parseInt(parts[1], 10);
    const day = parseInt(parts[2], 10);
    return `${month}월 ${day}일 (${entry.day_of_week})`;
  }

  function findInitialDateIndex() {
    const todayIso = getTodayLocalIso();
    const exactIdx = qtEntries.findIndex((e) => e.date === todayIso);
    if (exactIdx !== -1) {
      return { index: exactIdx, isExactToday: true, todayIso };
    }
    if (todayIso < qtEntries[0].date) {
      return { index: 0, isExactToday: false, todayIso };
    }
    return { index: qtEntries.length - 1, isExactToday: false, todayIso };
  }

  function renderBlankInteractiveHtml(maskedText, savedBlanks) {
    const tokenRegex = /\(([＿_]+)\)/g;
    let lastIndex = 0;
    let blankIdx = 0;
    let html = "";
    let match;

    while ((match = tokenRegex.exec(maskedText)) !== null) {
      html += escapeHtml(maskedText.slice(lastIndex, match.index));
      const underscoreLen = match[1].length;
      const widthPx = Math.min(150, Math.max(58, underscoreLen * 14 + 24));
      const val = typeof savedBlanks[blankIdx] === "string" ? savedBlanks[blankIdx] : "";
      html += `<input type="text" class="blank-inline-input" data-blank-index="${blankIdx}" value="${escapeHtml(val)}" placeholder="빈칸 ${blankIdx + 1}" aria-label="빈칸 ${blankIdx + 1}" style="width: ${widthPx}px;" />`;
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

  function renderFamilyWorshipCards(entry, record) {
    const fw = entry.family_worship || {};
    const questions = Array.isArray(fw.sharing_questions) ? fw.sharing_questions : [];
    const prayers = Array.isArray(fw.blessing_prayers) ? fw.blessing_prayers : [];

    return `
      <article class="paper-card">
        <div class="qt-hero-top">
          <span class="qt-day-badge is-sunday">주일 가정예배</span>
          <span class="qt-ref-pill">${escapeHtml(entry.passage_ref || "")}</span>
        </div>
        <h2 class="card-title">${escapeHtml(entry.title || "주일 가정예배")}</h2>
        <p class="card-body" style="margin-bottom: 0;">${escapeHtml(fw.creed || "사도신경으로 신앙을 고백해요.")}</p>
      </article>

      <article class="paper-card">
        <p class="card-eyebrow">성경을 읽어요</p>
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
          ${prayers.map((p) => `<li class="qt-list-item">${escapeHtml(p)}</li>`).join("")}
        </ul>
      </article>` : ""}

      <article class="paper-card">
        <div class="card-header-row">
          <p class="card-eyebrow">가정예배 나눔 메모</p>
          <span class="save-status" data-save-status="note"></span>
        </div>
        <textarea id="qtNoteInput" class="qt-textarea" placeholder="가족과 나눈 은혜나 기도제목을 자유롭게 적어보세요.">${escapeHtml(record.noteText)}</textarea>
      </article>

      ${renderCompleteButtonHtml(record, "오늘의 가정예배")}
    `;
  }

  function renderSundaySermonNoteCards(entry, record) {
    return `
      <article class="paper-card">
        <div class="qt-hero-top">
          <span class="qt-day-badge is-sunday">주일 말씀 묵상</span>
          <span class="qt-ref-pill">오늘의 본문 · ${escapeHtml(entry.passage_ref || "")}</span>
        </div>
        <h2 class="card-title">${escapeHtml(entry.title || "")}</h2>
        ${entry.passage_summary ? `<p class="qt-card-body-pre">${escapeHtml(entry.passage_summary)}</p>` : ""}
      </article>

      <article class="paper-card">
        <p class="card-eyebrow">오늘의 한 구절</p>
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
      </article>

      ${renderCompleteButtonHtml(record, "오늘의 묵상")}
    `;
  }

  function renderWeekdayCards(entry, record) {
    const blankText = entry.fill_in_blank && entry.fill_in_blank.masked_text ? entry.fill_in_blank.masked_text : "";
    const churchTag = entry.church_prayer_tag ? `<span class="qt-prayer-tag">${escapeHtml(entry.church_prayer_tag)}</span>` : "";

    return `
      <article class="paper-card">
        <div class="qt-hero-top">
          <span class="qt-day-badge">${escapeHtml(formatKoreanDate(entry))}</span>
          <span class="qt-ref-pill">오늘의 본문 · ${escapeHtml(entry.passage_ref || "")}</span>
        </div>
        <h2 class="card-title">${escapeHtml(entry.title || "")}</h2>
        ${entry.passage_summary ? `<p class="qt-card-body-pre">${escapeHtml(entry.passage_summary)}</p>` : ""}
      </article>

      <article class="paper-card">
        <p class="card-eyebrow">오늘의 한 구절</p>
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
        <div class="copy-footer-row">
          <span id="qtCopyCount" class="char-count">${record.copyText.length}자 입력됨</span>
          <button type="button" id="qtCopyDoneBtn" class="pill-toggle-btn${record.copyDone ? " is-done" : ""}" aria-pressed="${record.copyDone}">
            ${record.copyDone ? "필사 완료 ✓" : "필사 완료 표시"}
          </button>
        </div>
      </article>

      ${blankText ? `
      <article class="paper-card">
        <div class="card-header-row">
          <p class="card-eyebrow">빈칸 채우기</p>
          <span class="save-status" data-save-status="blank"></span>
        </div>
        <div class="qt-blank-box">${renderBlankInteractiveHtml(blankText, record.blanks)}</div>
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

  function bindInteractiveHandlers(entry) {
    const dateStr = entry.date;

    // 1. 한 구절 필사
    const copyInput = document.getElementById("qtCopyInput");
    const copyCount = document.getElementById("qtCopyCount");
    const copyDoneBtn = document.getElementById("qtCopyDoneBtn");

    if (copyInput) {
      copyInput.addEventListener("input", () => {
        const val = copyInput.value;
        if (copyCount) copyCount.textContent = `${val.length}자 입력됨`;
        updateRecord(dateStr, { copyText: val }, "copy");
      });
    }

    if (copyDoneBtn) {
      copyDoneBtn.addEventListener("click", () => {
        const current = getRecord(dateStr);
        const nextDone = !current.copyDone;
        updateRecord(dateStr, { copyDone: nextDone }, "copy");
        copyDoneBtn.classList.toggle("is-done", nextDone);
        copyDoneBtn.setAttribute("aria-pressed", String(nextDone));
        copyDoneBtn.textContent = nextDone ? "필사 완료 ✓" : "필사 완료 표시";
      });
    }

    // 2. 빈칸 채우기
    const blankInputs = qtContentArea.querySelectorAll(".blank-inline-input");
    blankInputs.forEach((input) => {
      input.addEventListener("input", () => {
        const idx = Number(input.dataset.blankIndex);
        const currentBlanks = [...getRecord(dateStr).blanks];
        currentBlanks[idx] = input.value;
        updateRecord(dateStr, { blanks: currentBlanks }, "blank");
      });
    });

    // 3. 묵상노트
    const noteInput = document.getElementById("qtNoteInput");
    if (noteInput) {
      noteInput.addEventListener("input", () => {
        updateRecord(dateStr, { noteText: noteInput.value }, "note");
      });
    }

    // 4. 주일 말씀 노트
    const sermonNoteInput = document.getElementById("qtSermonNoteInput");
    if (sermonNoteInput) {
      sermonNoteInput.addEventListener("input", () => {
        updateRecord(dateStr, { sermonNoteText: sermonNoteInput.value }, "sermon");
      });
    }

    // 5. 오늘의 묵상/예배 완료 버튼
    const completeBtn = document.getElementById("qtCompleteBtn");
    if (completeBtn) {
      const labelText = entry.sunday_type === "family_worship" ? "오늘의 가정예배" : "오늘의 묵상";
      completeBtn.addEventListener("click", () => {
        const current = getRecord(dateStr);
        const nextCompleted = !current.completed;
        updateRecord(dateStr, { completed: nextCompleted });
        completeBtn.classList.toggle("is-completed", nextCompleted);
        completeBtn.setAttribute("aria-pressed", String(nextCompleted));
        completeBtn.innerHTML = `<span>${nextCompleted ? `${labelText} 완료됨 ✓` : `${labelText} 완료하기`}</span>`;
      });
    }
  }

  function renderCurrentQt() {
    if (!qtEntries.length) return;
    const entry = qtEntries[currentDateIndex];
    const record = getRecord(entry.date);
    const todayIso = getTodayLocalIso();

    qtDateDisplay.textContent = formatKoreanDate(entry);
    qtDateInput.value = entry.date;
    prevDateBtn.disabled = currentDateIndex <= 0;
    nextDateBtn.disabled = currentDateIndex >= qtEntries.length - 1;
    todayDateBtn.disabled = entry.date === todayIso;

    if (entry.sunday_type === "family_worship") {
      qtContentArea.innerHTML = renderFamilyWorshipCards(entry, record);
    } else if (entry.is_sunday) {
      qtContentArea.innerHTML = renderSundaySermonNoteCards(entry, record);
    } else {
      qtContentArea.innerHTML = renderWeekdayCards(entry, record);
    }

    bindInteractiveHandlers(entry);
  }

  async function loadQtData() {
    try {
      const res = await fetch("data/qt_data.json");
      if (!res.ok) throw new Error("HTTP " + res.status);
      const data = await res.json();
      qtEntries = Array.isArray(data.entries) ? data.entries : [];

      if (!qtEntries.length) {
        qtContentArea.innerHTML = `<div class="paper-card"><p class="card-body">표시할 묵상 데이터가 없습니다.</p></div>`;
        return;
      }

      qtDateInput.min = qtEntries[0].date;
      qtDateInput.max = qtEntries[qtEntries.length - 1].date;

      const init = findInitialDateIndex();
      currentDateIndex = init.index;

      if (!init.isExactToday) {
        qtNoticeBanner.hidden = false;
        qtNoticeBanner.textContent = `현재 수록된 묵상 기간(11~12월) 밖의 날짜(${init.todayIso})여서 가장 가까운 날짜를 먼저 보여드립니다.`;
      } else {
        qtNoticeBanner.hidden = true;
      }

      renderCurrentQt();
      renderNotesTab();
    } catch {
      qtDateDisplay.textContent = "불러오기 실패";
      qtContentArea.innerHTML = `
        <div class="paper-card">
          <p class="card-eyebrow">안내</p>
          <p class="card-body">묵상 원고 데이터를 불러오지 못했습니다. 로컬 미리보기 서버(http://localhost:8123)로 열려 있는지 확인해 주세요.</p>
        </div>
      `;
    }
  }

  function hasAnyRecordActivity(rec) {
    if (!rec) return false;
    const hasBlanks = Array.isArray(rec.blanks) && rec.blanks.some((b) => String(b || "").trim().length > 0);
    return Boolean(
      rec.completed ||
      rec.copyDone ||
      (rec.copyText && rec.copyText.trim()) ||
      (rec.noteText && rec.noteText.trim()) ||
      (rec.sermonNoteText && rec.sermonNoteText.trim()) ||
      hasBlanks
    );
  }

  function renderNotesTab() {
    if (!notesSummaryGrid || !calendarGrid || !notesDetailCard) return;

    const ym = AVAILABLE_MONTHS[calendarMonthIndex] || "2026-12";
    const [yearStr, monthStr] = ym.split("-");
    const year = Number(yearStr);
    const month = Number(monthStr);

    if (calendarMonthTitle) {
      calendarMonthTitle.textContent = `${year}년 ${month}월`;
    }
    if (prevMonthBtn) prevMonthBtn.disabled = calendarMonthIndex <= 0;
    if (nextMonthBtn) nextMonthBtn.disabled = calendarMonthIndex >= AVAILABLE_MONTHS.length - 1;

    // 선택된 날짜가 현재 보고 있는 달과 다르면 해당 달의 첫날(또는 오늘)로 보정
    if (!selectedCalendarDate.startsWith(ym)) {
      const todayIso = getTodayLocalIso();
      selectedCalendarDate = todayIso.startsWith(ym) ? todayIso : `${ym}-01`;
    }

    // 월간 요약 통계 계산
    const monthEntries = qtEntries.filter((e) => e.date.startsWith(ym));
    let completedCount = 0;
    let copyDoneCount = 0;
    let noteCount = 0;

    monthEntries.forEach((e) => {
      const rec = qtRecords[e.date];
      if (!rec) return;
      if (rec.completed) completedCount += 1;
      if (rec.copyDone) copyDoneCount += 1;
      if ((rec.noteText && rec.noteText.trim()) || (rec.sermonNoteText && rec.sermonNoteText.trim())) {
        noteCount += 1;
      }
    });

    notesSummaryGrid.innerHTML = `
      <div class="summary-stat-box">
        <span class="summary-stat-num">${completedCount}일</span>
        <span class="summary-stat-label">${month}월 묵상 완료</span>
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

    // 월간 달력 그리드 생성
    const firstWeekday = new Date(year, month - 1, 1).getDay();
    const daysInMonth = new Date(year, month, 0).getDate();
    const todayIso = getTodayLocalIso();
    const entryMap = new Map(qtEntries.map((e) => [e.date, e]));

    let gridHtml = "";
    for (let i = 0; i < firstWeekday; i += 1) {
      gridHtml += `<div class="calendar-cell-empty" aria-hidden="true"></div>`;
    }

    for (let day = 1; day <= daysInMonth; day += 1) {
      const dayStr = String(day).padStart(2, "0");
      const dateStr = `${ym}-${dayStr}`;
      const hasEntry = entryMap.has(dateStr);
      const rec = qtRecords[dateStr];
      const isCompleted = Boolean(rec && rec.completed);
      const hasActivity = hasAnyRecordActivity(rec);
      const isSelected = dateStr === selectedCalendarDate;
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
        selectedCalendarDate = btn.dataset.calDate;
        renderNotesTab();
      });
    });

    // 선택된 날짜 상세 미리보기
    const entry = entryMap.get(selectedCalendarDate);
    if (!entry) {
      notesDetailCard.innerHTML = `<p class="card-body">선택한 날짜의 큐티 데이터를 찾을 수 없습니다.</p>`;
      return;
    }

    const rec = getRecord(entry.date);
    const hasBlanks = rec.blanks.some((b) => String(b || "").trim().length > 0);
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

      ${!hasNotes ? `<p class="card-note">아직 이 날 작성한 필사나 묵상노트가 없습니다. 아래 버튼을 눌러 오늘의 말씀을 묵상해 보세요.</p>` : ""}

      <button type="button" id="openQtDateBtn" class="open-qt-btn">이 날 큐티 열기</button>
    `;

    const openQtDateBtn = document.getElementById("openQtDateBtn");
    if (openQtDateBtn) {
      openQtDateBtn.addEventListener("click", () => {
        const idx = qtEntries.findIndex((e) => e.date === entry.date);
        if (idx !== -1) {
          currentDateIndex = idx;
          qtNoticeBanner.hidden = true;
          renderCurrentQt();
          applyTab("qt");
          window.scrollTo({ top: 0, behavior: "smooth" });
        }
      });
    }
  }

  // ==========================================================================
  // 365 성경통독 (개역한글판 1961 + 대한성서공회 개역개정 바로가기)
  // ==========================================================================
  function getBskoreaUrl(bookCode, chapter) {
    return `https://www.bskorea.or.kr/bible/korbibReadpage.php?version=GAE&book=${encodeURIComponent(bookCode)}&chap=${encodeURIComponent(chapter)}`;
  }

  function updateBibleProgressBar() {
    if (!bibleProgressText || !bibleProgressFill) return;
    const total = readingPlanDays.length || 365;
    const done = bibleDoneSet.size;
    const pct = ((done / total) * 100).toFixed(1);
    bibleProgressText.textContent = `${done} / ${total}일 (${pct}%)`;
    bibleProgressFill.style.width = `${Math.min(100, (done / total) * 100)}%`;
    if (bibleResetBtn) {
      bibleResetBtn.disabled = done === 0;
    }
  }

  function renderChapterCardHtml(book, chapterNum) {
    const verses = book.chapters[chapterNum - 1] || [];
    const gaeUrl = getBskoreaUrl(book.code, chapterNum);

    return `
      <article class="paper-card">
        <div class="bible-chapter-header">
          <h3 class="bible-chapter-title">${escapeHtml(book.name)} ${chapterNum}장</h3>
          <a href="${gaeUrl}" target="_blank" rel="noopener noreferrer" class="bskorea-link-btn" aria-label="${escapeHtml(book.name)} ${chapterNum}장 대한성서공회 개역개정 새 창에서 보기">
            <span>개역개정 ↗</span>
          </a>
        </div>
        <div class="bible-verses-list">
          ${verses.map((v, idx) => `<p class="bible-verse-row"><span class="bible-verse-num">${idx + 1}</span>${escapeHtml(v)}</p>`).join("")}
        </div>
      </article>
    `;
  }

  function populateBibleSelectors() {
    if (bibleDaySelect && readingPlanDays.length) {
      bibleDaySelect.innerHTML = readingPlanDays.map((d) => {
        const mark = bibleDoneSet.has(d.day) ? " ✓" : "";
        return `<option value="${d.day}">${d.day}일차 · ${escapeHtml(d.label)}${mark}</option>`;
      }).join("");
      bibleDaySelect.value = String(currentPlanDay);
    }

    if (bibleBookSelect && bibleBooks.length) {
      bibleBookSelect.innerHTML = bibleBooks.map((b) => `<option value="${b.index}">${escapeHtml(b.name)}</option>`).join("");
      bibleBookSelect.value = String(browseBookIdx);
      updateBrowseChapterOptions();
    }
  }

  function updateBrowseChapterOptions() {
    if (!bibleChapSelect || !bibleBooks.length) return;
    const book = bibleBooks[browseBookIdx];
    const totalChaps = book ? book.chapters.length : 1;
    if (browseChapter > totalChaps) browseChapter = 1;
    let html = "";
    for (let c = 1; c <= totalChaps; c += 1) {
      html += `<option value="${c}">${c}장</option>`;
    }
    bibleChapSelect.innerHTML = html;
    bibleChapSelect.value = String(browseChapter);
  }

  function renderBibleTab() {
    if (!bibleContentArea || !bibleDataLoaded) return;

    updateBibleProgressBar();

    const isPlan = bibleMode === "plan";
    if (bibleModePlanBtn) {
      bibleModePlanBtn.classList.toggle("is-active", isPlan);
      bibleModePlanBtn.setAttribute("aria-pressed", String(isPlan));
    }
    if (bibleModeBrowseBtn) {
      bibleModeBrowseBtn.classList.toggle("is-active", !isPlan);
      bibleModeBrowseBtn.setAttribute("aria-pressed", String(!isPlan));
    }
    if (biblePlanControls) biblePlanControls.hidden = !isPlan;
    if (bibleBrowseControls) bibleBrowseControls.hidden = isPlan;

    if (isPlan) {
      const planItem = readingPlanDays[currentPlanDay - 1];
      if (!planItem) return;

      if (bibleDaySelect) bibleDaySelect.value = String(currentPlanDay);
      if (prevBibleDayBtn) prevBibleDayBtn.disabled = currentPlanDay <= 1;
      if (nextBibleDayBtn) nextBibleDayBtn.disabled = currentPlanDay >= readingPlanDays.length;

      const isDone = bibleDoneSet.has(currentPlanDay);
      const chaptersHtml = planItem.refs.map((ref) => {
        const book = bibleBooks[ref.bookIdx];
        return book ? renderChapterCardHtml(book, ref.chapter) : "";
      }).join("");

      bibleContentArea.innerHTML = `
        ${chaptersHtml}
        <div class="qt-complete-wrap">
          <button type="button" id="bibleDayCompleteBtn" class="qt-complete-btn${isDone ? " is-completed" : ""}" aria-pressed="${isDone}">
            <span>${isDone ? `${currentPlanDay}일차 읽음 완료됨 ✓` : `${currentPlanDay}일차 읽음 완료하기`}</span>
          </button>
        </div>
      `;

      const completeBtn = document.getElementById("bibleDayCompleteBtn");
      if (completeBtn) {
        completeBtn.addEventListener("click", () => {
          if (bibleDoneSet.has(currentPlanDay)) {
            bibleDoneSet.delete(currentPlanDay);
          } else {
            bibleDoneSet.add(currentPlanDay);
          }
          saveBibleDoneSet();
          populateBibleSelectors();
          renderBibleTab();
        });
      }
    } else {
      const book = bibleBooks[browseBookIdx];
      if (!book) return;
      const isFirstChapter = browseBookIdx === 0 && browseChapter === 1;
      const isLastChapter = browseBookIdx === bibleBooks.length - 1 && browseChapter === book.chapters.length;

      bibleContentArea.innerHTML = `
        ${renderChapterCardHtml(book, browseChapter)}
        <div class="bible-browse-nav">
          <button type="button" id="prevBrowseChapBtn" class="bible-browse-nav-btn" ${isFirstChapter ? "disabled" : ""}>← 이전 장</button>
          <button type="button" id="nextBrowseChapBtn" class="bible-browse-nav-btn" ${isLastChapter ? "disabled" : ""}>다음 장 →</button>
        </div>
      `;

      const prevBtn = document.getElementById("prevBrowseChapBtn");
      const nextBtn = document.getElementById("nextBrowseChapBtn");

      if (prevBtn) {
        prevBtn.addEventListener("click", () => {
          if (browseChapter > 1) {
            browseChapter -= 1;
          } else if (browseBookIdx > 0) {
            browseBookIdx -= 1;
            browseChapter = bibleBooks[browseBookIdx].chapters.length;
          }
          if (bibleBookSelect) bibleBookSelect.value = String(browseBookIdx);
          updateBrowseChapterOptions();
          renderBibleTab();
          window.scrollTo({ top: 0, behavior: "smooth" });
        });
      }

      if (nextBtn) {
        nextBtn.addEventListener("click", () => {
          if (browseChapter < book.chapters.length) {
            browseChapter += 1;
          } else if (browseBookIdx < bibleBooks.length - 1) {
            browseBookIdx += 1;
            browseChapter = 1;
          }
          if (bibleBookSelect) bibleBookSelect.value = String(browseBookIdx);
          updateBrowseChapterOptions();
          renderBibleTab();
          window.scrollTo({ top: 0, behavior: "smooth" });
        });
      }
    }
  }

  async function ensureBibleLoaded() {
    if (bibleDataLoaded) {
      renderBibleTab();
      return;
    }
    if (bibleDataLoading) return;
    bibleDataLoading = true;

    try {
      const [bibleRes, planRes] = await Promise.all([
        fetch("data/bible_krv.json"),
        fetch("data/reading_plan_365.json")
      ]);
      if (!bibleRes.ok || !planRes.ok) throw new Error("Failed to load Bible data");
      const bibleJson = await bibleRes.json();
      const planJson = await planRes.json();

      bibleBooks = Array.isArray(bibleJson.books) ? bibleJson.books : [];
      readingPlanDays = Array.isArray(planJson.days) ? planJson.days : [];
      bibleDataLoaded = true;

      // 아직 읽지 않은 가장 앞선 일차를 기본으로 열기
      const firstUnread = readingPlanDays.find((d) => !bibleDoneSet.has(d.day));
      currentPlanDay = firstUnread ? firstUnread.day : 1;

      populateBibleSelectors();
      renderBibleTab();
    } catch {
      if (bibleContentArea) {
        bibleContentArea.innerHTML = `
          <div class="paper-card">
            <p class="card-eyebrow">안내</p>
            <p class="card-body">성경 본문 데이터를 불러오지 못했습니다. 로컬 미리보기 서버(http://localhost:8123)로 열려 있는지 확인해 주세요.</p>
          </div>
        `;
      }
    } finally {
      bibleDataLoading = false;
    }
  }

  // 이벤트 연결
  if (brandHomeBtn) {
    brandHomeBtn.addEventListener("click", () => {
      applyTab("qt");
    });
  }

  fontButtons.forEach((btn) => {
    btn.addEventListener("click", () => {
      applyFontSize(btn.dataset.size);
    });
  });

  themeToggleBtn.addEventListener("click", () => {
    const currentTheme = htmlEl.getAttribute("data-theme");
    applyTheme(currentTheme === "dark" ? "light" : "dark");
  });

  navTabs.forEach((tab) => {
    tab.addEventListener("click", () => {
      applyTab(tab.dataset.tab);
    });
  });

  prevDateBtn.addEventListener("click", () => {
    if (currentDateIndex > 0) {
      currentDateIndex -= 1;
      qtNoticeBanner.hidden = true;
      renderCurrentQt();
    }
  });

  nextDateBtn.addEventListener("click", () => {
    if (currentDateIndex < qtEntries.length - 1) {
      currentDateIndex += 1;
      qtNoticeBanner.hidden = true;
      renderCurrentQt();
    }
  });

  todayDateBtn.addEventListener("click", () => {
    if (!qtEntries.length) return;
    const init = findInitialDateIndex();
    currentDateIndex = init.index;
    qtNoticeBanner.hidden = init.isExactToday;
    if (!init.isExactToday) {
      qtNoticeBanner.textContent = `오늘 날짜(${init.todayIso})가 수록 기간(11~12월) 밖이어서 가장 가까운 날짜로 이동했습니다.`;
    }
    renderCurrentQt();
  });

  qtDateInput.addEventListener("change", () => {
    const picked = qtDateInput.value;
    const idx = qtEntries.findIndex((e) => e.date === picked);
    if (idx !== -1) {
      currentDateIndex = idx;
      qtNoticeBanner.hidden = true;
      renderCurrentQt();
    }
  });

  if (prevMonthBtn) {
    prevMonthBtn.addEventListener("click", () => {
      if (calendarMonthIndex > 0) {
        calendarMonthIndex -= 1;
        renderNotesTab();
      }
    });
  }

  if (nextMonthBtn) {
    nextMonthBtn.addEventListener("click", () => {
      if (calendarMonthIndex < AVAILABLE_MONTHS.length - 1) {
        calendarMonthIndex += 1;
        renderNotesTab();
      }
    });
  }

  // 365 성경통독 이벤트
  if (bibleModePlanBtn) {
    bibleModePlanBtn.addEventListener("click", () => {
      bibleMode = "plan";
      renderBibleTab();
    });
  }

  if (bibleModeBrowseBtn) {
    bibleModeBrowseBtn.addEventListener("click", () => {
      bibleMode = "browse";
      renderBibleTab();
    });
  }

  if (prevBibleDayBtn) {
    prevBibleDayBtn.addEventListener("click", () => {
      if (currentPlanDay > 1) {
        currentPlanDay -= 1;
        renderBibleTab();
        window.scrollTo({ top: 0, behavior: "smooth" });
      }
    });
  }

  if (nextBibleDayBtn) {
    nextBibleDayBtn.addEventListener("click", () => {
      if (currentPlanDay < readingPlanDays.length) {
        currentPlanDay += 1;
        renderBibleTab();
        window.scrollTo({ top: 0, behavior: "smooth" });
      }
    });
  }

  if (bibleDaySelect) {
    bibleDaySelect.addEventListener("change", () => {
      currentPlanDay = Number(bibleDaySelect.value) || 1;
      renderBibleTab();
      window.scrollTo({ top: 0, behavior: "smooth" });
    });
  }

  if (bibleBookSelect) {
    bibleBookSelect.addEventListener("change", () => {
      browseBookIdx = Number(bibleBookSelect.value) || 0;
      browseChapter = 1;
      updateBrowseChapterOptions();
      renderBibleTab();
      window.scrollTo({ top: 0, behavior: "smooth" });
    });
  }

  if (bibleChapSelect) {
    bibleChapSelect.addEventListener("change", () => {
      browseChapter = Number(bibleChapSelect.value) || 1;
      renderBibleTab();
      window.scrollTo({ top: 0, behavior: "smooth" });
    });
  }

  // 통독 초기화 확인 모달 이벤트
  function closeResetModal() {
    if (confirmResetModal) confirmResetModal.hidden = true;
  }

  if (bibleResetBtn) {
    bibleResetBtn.addEventListener("click", () => {
      if (bibleDoneSet.size === 0 || !confirmResetModal) return;
      if (resetModalDesc) {
        resetModalDesc.textContent = `지금까지 체크한 ${bibleDoneSet.size}일치 성경통독 기록을 모두 초기화할까요? 작성하신 묵상노트와 필사 기록은 지워지지 않고 그대로 유지됩니다.`;
      }
      confirmResetModal.hidden = false;
    });
  }

  if (cancelResetBtn) {
    cancelResetBtn.addEventListener("click", closeResetModal);
  }

  if (confirmResetModal) {
    confirmResetModal.addEventListener("click", (e) => {
      if (e.target === confirmResetModal) closeResetModal();
    });
  }

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && confirmResetModal && !confirmResetModal.hidden) {
      closeResetModal();
    }
  });

  if (confirmResetBtn) {
    confirmResetBtn.addEventListener("click", () => {
      bibleDoneSet.clear();
      saveBibleDoneSet();
      currentPlanDay = 1;
      populateBibleSelectors();
      renderBibleTab();
      closeResetModal();
    });
  }

  // 저장된 설정 복원 및 큐티 데이터 로드
  applyTheme(readStorage(STORAGE_KEYS.theme, "light"));
  applyFontSize(readStorage(STORAGE_KEYS.fontSize, "md"));
  applyTab(readStorage(STORAGE_KEYS.activeTab, "qt"));
  loadQtData();
})();
