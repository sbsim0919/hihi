import { escapeHtml, showToast } from "./utils.js";
import { saveBibleDoneSet } from "./storage.js";

export function createBibleModule(state) {
  const bibleProgressCount = document.getElementById("bibleProgressCount");
  const bibleProgressPct = document.getElementById("bibleProgressPct");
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

  const bookCache = new Map();
  let metaLoaded = false;
  let metaLoading = false;

  function getBskoreaUrl(bookCode, chapter) {
    return `https://www.bskorea.or.kr/bible/korbibReadpage.php?version=GAE&book=${encodeURIComponent(bookCode)}&chap=${encodeURIComponent(chapter)}`;
  }

  async function fetchBook(bookCode) {
    if (bookCache.has(bookCode)) {
      return bookCache.get(bookCode);
    }
    const res = await fetch(`data/bible/${encodeURIComponent(bookCode)}.json`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    bookCache.set(bookCode, data);
    return data;
  }

  function updateBibleProgressBar() {
    if (!bibleProgressFill) return;
    const total = state.readingPlanDays.length || 365;
    const done = state.bibleDoneSet.size;
    const pct = ((done / total) * 100).toFixed(1);
    if (bibleProgressCount) bibleProgressCount.textContent = `${done} / ${total}일 완료`;
    if (bibleProgressPct) bibleProgressPct.textContent = `${pct}%`;
    bibleProgressFill.style.width = `${Math.min(100, (done / total) * 100)}%`;
    if (bibleResetBtn) {
      bibleResetBtn.disabled = done === 0;
    }
  }

  function updateDayOptionText(dayNum) {
    if (!bibleDaySelect) return;
    const opt = bibleDaySelect.options[dayNum - 1];
    const plan = state.readingPlanDays[dayNum - 1];
    if (opt && plan) {
      const mark = state.bibleDoneSet.has(dayNum) ? " ✓" : "";
      opt.textContent = `${plan.day}일차 · ${plan.label}${mark}`;
    }
  }

  function populateBibleSelectors() {
    if (bibleDaySelect && state.readingPlanDays.length) {
      bibleDaySelect.innerHTML = state.readingPlanDays
        .map((d) => {
          const mark = state.bibleDoneSet.has(d.day) ? " ✓" : "";
          return `<option value="${d.day}">${d.day}일차 · ${escapeHtml(d.label)}${mark}</option>`;
        })
        .join("");
      bibleDaySelect.value = String(state.currentPlanDay);
    }

    if (bibleBookSelect && state.bibleMeta.length) {
      bibleBookSelect.innerHTML = state.bibleMeta
        .map((b) => `<option value="${b.index}">${escapeHtml(b.name)}</option>`)
        .join("");
      bibleBookSelect.value = String(state.browseBookIdx);
      updateBrowseChapterOptions();
    }
  }

  function updateBrowseChapterOptions() {
    if (!bibleChapSelect || !state.bibleMeta.length) return;
    const meta = state.bibleMeta[state.browseBookIdx];
    const totalChaps = meta ? meta.chapterCount : 1;
    if (state.browseChapter > totalChaps) state.browseChapter = 1;
    let html = "";
    for (let c = 1; c <= totalChaps; c += 1) {
      html += `<option value="${c}">${c}장</option>`;
    }
    bibleChapSelect.innerHTML = html;
    bibleChapSelect.value = String(state.browseChapter);
  }

  function renderChapterCardHtml(book, chapterNum) {
    const verses = book.chapters[chapterNum - 1] || [];
    const gaeUrl = getBskoreaUrl(book.code, chapterNum);

    return `
      <article class="paper-card">
        <div class="bible-chapter-header">
          <h3 class="bible-chapter-title">${escapeHtml(book.name)} ${chapterNum}장</h3>
          <div class="bible-header-actions">
            <button type="button" class="copy-verse-btn bible-copy-chap-btn" data-book-code="${escapeHtml(book.code)}" data-chap="${chapterNum}">장 복사</button>
            <a href="${gaeUrl}" target="_blank" rel="noopener noreferrer" class="bskorea-link-btn" aria-label="${escapeHtml(book.name)} ${chapterNum}장 대한성서공회 개역개정 새 창에서 보기">
              <span>개역개정 ↗</span>
            </a>
          </div>
        </div>
        <div class="bible-verses-list">
          ${verses.map((v, idx) => `<p class="bible-verse-row"><span class="bible-verse-num">${idx + 1}</span>${escapeHtml(v)}</p>`).join("")}
        </div>
      </article>
    `;
  }

  function bindChapterCopyButtons() {
    if (!bibleContentArea) return;
    bibleContentArea.querySelectorAll(".bible-copy-chap-btn").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const code = btn.dataset.bookCode;
        const chap = Number(btn.dataset.chap);
        const book = bookCache.get(code);
        if (!book) return;
        const verses = book.chapters[chap - 1] || [];
        const text = `[${book.name} ${chap}장 (개역한글)]\n` + verses.map((v, i) => `${i + 1} ${v}`).join("\n");
        try {
          await navigator.clipboard.writeText(text);
          showToast(`${book.name} ${chap}장을 복사했습니다.`);
        } catch {
          showToast("복사 기능을 사용할 수 없는 환경입니다.");
        }
      });
    });
  }

  async function renderBibleTab() {
    if (!bibleContentArea || !metaLoaded) return;

    updateBibleProgressBar();

    const isPlan = state.bibleMode === "plan";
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

    try {
      if (isPlan) {
        const planItem = state.readingPlanDays[state.currentPlanDay - 1];
        if (!planItem) return;

        if (bibleDaySelect) bibleDaySelect.value = String(state.currentPlanDay);
        if (prevBibleDayBtn) prevBibleDayBtn.disabled = state.currentPlanDay <= 1;
        if (nextBibleDayBtn) nextBibleDayBtn.disabled = state.currentPlanDay >= state.readingPlanDays.length;

        const uniqueCodes = [...new Set(planItem.refs.map((r) => r.bookCode))];
        if (uniqueCodes.some((c) => !bookCache.has(c))) {
          bibleContentArea.innerHTML = `<div class="paper-card"><p class="card-body">오늘의 성경 본문을 불러오고 있습니다...</p></div>`;
        }
        await Promise.all(uniqueCodes.map((c) => fetchBook(c)));

        const isDone = state.bibleDoneSet.has(state.currentPlanDay);
        const hasNextDay = state.currentPlanDay < state.readingPlanDays.length;
        const chaptersHtml = planItem.refs
          .map((ref) => {
            const book = bookCache.get(ref.bookCode);
            return book ? renderChapterCardHtml(book, ref.chapter) : "";
          })
          .join("");

        bibleContentArea.innerHTML = `
          ${chaptersHtml}
          <div class="qt-complete-wrap">
            <button type="button" id="bibleDayCompleteBtn" class="qt-complete-btn${isDone ? " is-completed" : ""}" aria-pressed="${isDone}">
              <span>${isDone ? `${state.currentPlanDay}일차 읽음 완료됨 ✓` : `${state.currentPlanDay}일차 읽음 완료하기`}</span>
            </button>
            ${isDone && hasNextDay ? `
              <button type="button" id="bibleNextDayAfterDoneBtn" class="bible-next-day-btn">
                ${state.currentPlanDay + 1}일차 바로 읽기 →
              </button>
            ` : ""}
          </div>
        `;

        const completeBtn = document.getElementById("bibleDayCompleteBtn");
        if (completeBtn) {
          completeBtn.addEventListener("click", () => {
            if (state.bibleDoneSet.has(state.currentPlanDay)) {
              state.bibleDoneSet.delete(state.currentPlanDay);
            } else {
              state.bibleDoneSet.add(state.currentPlanDay);
            }
            saveBibleDoneSet(state.bibleDoneSet);
            updateDayOptionText(state.currentPlanDay);
            renderBibleTab();
          });
        }

        const nextAfterDoneBtn = document.getElementById("bibleNextDayAfterDoneBtn");
        if (nextAfterDoneBtn) {
          nextAfterDoneBtn.addEventListener("click", () => {
            state.currentPlanDay += 1;
            renderBibleTab();
            window.scrollTo({ top: 0, behavior: "smooth" });
          });
        }
        bindChapterCopyButtons();
      } else {
        const meta = state.bibleMeta[state.browseBookIdx];
        if (!meta) return;

        if (!bookCache.has(meta.code)) {
          bibleContentArea.innerHTML = `<div class="paper-card"><p class="card-body">${escapeHtml(meta.name)} 본문을 불러오고 있습니다...</p></div>`;
        }
        const book = await fetchBook(meta.code);
        const isFirstChapter = state.browseBookIdx === 0 && state.browseChapter === 1;
        const isLastChapter =
          state.browseBookIdx === state.bibleMeta.length - 1 &&
          state.browseChapter === meta.chapterCount;

        bibleContentArea.innerHTML = `
          ${renderChapterCardHtml(book, state.browseChapter)}
          <div class="bible-browse-nav">
            <button type="button" id="prevBrowseChapBtn" class="bible-browse-nav-btn" ${isFirstChapter ? "disabled" : ""}>← 이전 장</button>
            <button type="button" id="nextBrowseChapBtn" class="bible-browse-nav-btn" ${isLastChapter ? "disabled" : ""}>다음 장 →</button>
          </div>
        `;

        const prevBtn = document.getElementById("prevBrowseChapBtn");
        const nextBtn = document.getElementById("nextBrowseChapBtn");
        bindChapterCopyButtons();

        if (prevBtn) {
          prevBtn.addEventListener("click", () => {
            if (state.browseChapter > 1) {
              state.browseChapter -= 1;
            } else if (state.browseBookIdx > 0) {
              state.browseBookIdx -= 1;
              state.browseChapter = state.bibleMeta[state.browseBookIdx].chapterCount;
            }
            if (bibleBookSelect) bibleBookSelect.value = String(state.browseBookIdx);
            updateBrowseChapterOptions();
            renderBibleTab();
            window.scrollTo({ top: 0, behavior: "smooth" });
          });
        }

        if (nextBtn) {
          nextBtn.addEventListener("click", () => {
            if (state.browseChapter < meta.chapterCount) {
              state.browseChapter += 1;
            } else if (state.browseBookIdx < state.bibleMeta.length - 1) {
              state.browseBookIdx += 1;
              state.browseChapter = 1;
            }
            if (bibleBookSelect) bibleBookSelect.value = String(state.browseBookIdx);
            updateBrowseChapterOptions();
            renderBibleTab();
            window.scrollTo({ top: 0, behavior: "smooth" });
          });
        }
      }
    } catch {
      bibleContentArea.innerHTML = `
        <div class="paper-card">
          <p class="card-eyebrow">안내</p>
          <p class="card-body">성경 본문을 불러오지 못했습니다. 네트워크 연결을 확인한 뒤 다시 시도해 주세요.</p>
        </div>
      `;
    }
  }

  async function ensureBibleLoaded() {
    if (metaLoaded) {
      renderBibleTab();
      return;
    }
    if (metaLoading) return;
    metaLoading = true;

    try {
      const [metaRes, planRes] = await Promise.all([
        fetch("data/bible/books_meta.json"),
        fetch("data/reading_plan_365.json")
      ]);
      if (!metaRes.ok || !planRes.ok) throw new Error("Failed to load Bible metadata");
      const metaJson = await metaRes.json();
      const planJson = await planRes.json();

      state.bibleMeta = Array.isArray(metaJson.books) ? metaJson.books : [];
      state.readingPlanDays = Array.isArray(planJson.days) ? planJson.days : [];
      metaLoaded = true;

      const firstUnread = state.readingPlanDays.find((d) => !state.bibleDoneSet.has(d.day));
      state.currentPlanDay = firstUnread ? firstUnread.day : 1;

      populateBibleSelectors();
      renderBibleTab();
    } catch {
      if (bibleContentArea) {
        bibleContentArea.innerHTML = `
          <div class="paper-card">
            <p class="card-eyebrow">안내</p>
            <p class="card-body">성경 통독표를 불러오지 못했습니다. 로컬 미리보기 서버 또는 인터넷 연결을 확인해 주세요.</p>
          </div>
        `;
      }
    } finally {
      metaLoading = false;
    }
  }

  if (bibleModePlanBtn) {
    bibleModePlanBtn.addEventListener("click", () => {
      state.bibleMode = "plan";
      renderBibleTab();
    });
  }

  if (bibleModeBrowseBtn) {
    bibleModeBrowseBtn.addEventListener("click", () => {
      state.bibleMode = "browse";
      renderBibleTab();
    });
  }

  if (prevBibleDayBtn) {
    prevBibleDayBtn.addEventListener("click", () => {
      if (state.currentPlanDay > 1) {
        state.currentPlanDay -= 1;
        renderBibleTab();
        window.scrollTo({ top: 0, behavior: "smooth" });
      }
    });
  }

  if (nextBibleDayBtn) {
    nextBibleDayBtn.addEventListener("click", () => {
      if (state.currentPlanDay < state.readingPlanDays.length) {
        state.currentPlanDay += 1;
        renderBibleTab();
        window.scrollTo({ top: 0, behavior: "smooth" });
      }
    });
  }

  if (bibleDaySelect) {
    bibleDaySelect.addEventListener("change", () => {
      state.currentPlanDay = Number(bibleDaySelect.value) || 1;
      renderBibleTab();
      window.scrollTo({ top: 0, behavior: "smooth" });
    });
  }

  if (bibleBookSelect) {
    bibleBookSelect.addEventListener("change", () => {
      state.browseBookIdx = Number(bibleBookSelect.value) || 0;
      state.browseChapter = 1;
      updateBrowseChapterOptions();
      renderBibleTab();
      window.scrollTo({ top: 0, behavior: "smooth" });
    });
  }

  if (bibleChapSelect) {
    bibleChapSelect.addEventListener("change", () => {
      state.browseChapter = Number(bibleChapSelect.value) || 1;
      renderBibleTab();
      window.scrollTo({ top: 0, behavior: "smooth" });
    });
  }

  function closeResetModal() {
    if (confirmResetModal) confirmResetModal.hidden = true;
  }

  if (bibleResetBtn) {
    bibleResetBtn.addEventListener("click", () => {
      if (state.bibleDoneSet.size === 0 || !confirmResetModal) return;
      if (resetModalDesc) {
        resetModalDesc.textContent = `지금까지 체크한 ${state.bibleDoneSet.size}일치 성경통독 기록을 모두 초기화할까요? 작성하신 묵상노트와 필사 기록은 지워지지 않고 그대로 유지됩니다.`;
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
      state.bibleDoneSet.clear();
      saveBibleDoneSet(state.bibleDoneSet);
      state.currentPlanDay = 1;
      populateBibleSelectors();
      renderBibleTab();
      closeResetModal();
    });
  }

  return {
    ensureBibleLoaded,
    renderBibleTab,
    populateBibleSelectors
  };
}
