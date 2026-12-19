import { escapeHtml, showToast } from "./utils.js?v=32";
import { STORAGE_KEYS, writeStorage, saveBibleDoneSet, saveCustomPlans } from "./storage.js?v=32";
import {
  syncBibleDayInDb,
  resetBiblePlanInDb,
  upsertCustomPlanInDb,
  deleteCustomPlanInDb
} from "./supabaseSync.js?v=32";

const SCOPE_LABELS = {
  all: "성경 전체",
  ot: "구약 전체",
  nt: "신약 전체",
  gospels: "복음서",
  psalms_proverbs: "시편·잠언"
};

function safeExternalUrl(url) {
  const s = String(url || "").trim();
  return /^https?:\/\//i.test(s) ? s : "";
}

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
  const biblePlanSelectRow = document.getElementById("biblePlanSelectRow");
  const biblePlanSelect = document.getElementById("biblePlanSelect");
  const deleteCustomPlanBtn = document.getElementById("deleteCustomPlanBtn");
  const openNewPlanBtn = document.getElementById("openNewPlanBtn");
  const newPlanModal = document.getElementById("newPlanModal");
  const newPlanScopeSelect = document.getElementById("newPlanScopeSelect");
  const newPlanDaysInput = document.getElementById("newPlanDaysInput");
  const newPlanPreviewBox = document.getElementById("newPlanPreviewBox");
  const newPlanTitleInput = document.getElementById("newPlanTitleInput");
  const cancelNewPlanBtn = document.getElementById("cancelNewPlanBtn");
  const createNewPlanBtn = document.getElementById("createNewPlanBtn");
  const planDayPresetBtns = document.querySelectorAll(".plan-day-preset-btn");
  const biblePlanControls = document.getElementById("biblePlanControls");
  const bibleBrowseControls = document.getElementById("bibleBrowseControls");
  const prevBibleDayBtn = document.getElementById("prevBibleDayBtn");
  const nextBibleDayBtn = document.getElementById("nextBibleDayBtn");
  const bibleDaySelect = document.getElementById("bibleDaySelect");
  const bibleBookSelect = document.getElementById("bibleBookSelect");
  const bibleChapSelect = document.getElementById("bibleChapSelect");
  const bibleContentArea = document.getElementById("bibleContentArea");
  const bibleMenuSection = document.getElementById("bibleMenuSection");
  const heroBibleKrvBtn = document.getElementById("heroBibleKrvBtn");
  const heroBibleWeryeBtn = document.getElementById("heroBibleWeryeBtn");
  const heroPrayerWeryeBtn = document.getElementById("heroPrayerWeryeBtn");
  const heroKrvMeta = document.getElementById("heroKrvMeta");
  const heroWeryeMeta = document.getElementById("heroWeryeMeta");
  const bibleKrvSection = document.getElementById("bibleKrvSection");
  const bibleWeryeSection = document.getElementById("bibleWeryeSection");
  const biblePrayerSection = document.getElementById("biblePrayerSection");
  const bibleBackBtns = document.querySelectorAll("[data-bible-back]");
  const weryeProgramsRoot = document.getElementById("weryeProgramsRoot");
  const weryePrayerRoot = document.getElementById("weryePrayerRoot");

  const bookCache = new Map();
  const customPlanDaysCache = new Map();
  let metaLoaded = false;
  let metaPromise = null;
  let renderSeq = 0;
  let userEditedPlanTitle = false;
  let bibleSubView = "menu";
  let weryeProgramsData = null;
  let weryeProgramsPromise = null;
  let weryePrayerData = null;
  let weryePrayerPromise = null;

  function getScopeChapters(scope) {
    if (!state.bibleMeta.length) return [];
    let selectedBooks = state.bibleMeta;
    if (scope === "ot") {
      selectedBooks = state.bibleMeta.filter((b) => b.index >= 0 && b.index <= 38);
    } else if (scope === "nt") {
      selectedBooks = state.bibleMeta.filter((b) => b.index >= 39 && b.index <= 65);
    } else if (scope === "gospels") {
      selectedBooks = state.bibleMeta.filter((b) => b.index >= 39 && b.index <= 42);
    } else if (scope === "psalms_proverbs") {
      selectedBooks = state.bibleMeta.filter((b) => b.index === 18 || b.index === 19);
    }

    const chapters = [];
    selectedBooks.forEach((b) => {
      for (let c = 1; c <= b.chapterCount; c += 1) {
        chapters.push({
          bookIdx: b.index,
          bookName: b.name,
          bookCode: b.code,
          chapter: c
        });
      }
    });
    return chapters;
  }

  function formatDayLabel(refs) {
    const groups = [];
    refs.forEach((r) => {
      const last = groups[groups.length - 1];
      if (last && last.bookIdx === r.bookIdx) {
        last.end = r.chapter;
      } else {
        groups.push({
          bookIdx: r.bookIdx,
          bookName: r.bookName,
          start: r.chapter,
          end: r.chapter
        });
      }
    });
    return groups
      .map((g) => (g.start === g.end ? `${g.bookName} ${g.start}장` : `${g.bookName} ${g.start}-${g.end}장`))
      .join(" · ");
  }

  function buildCustomPlanDays(plan) {
    const cacheKey = `${plan.id}:${plan.scope}:${plan.totalDays}`;
    if (customPlanDaysCache.has(cacheKey)) {
      return customPlanDaysCache.get(cacheKey);
    }
    const allChapters = getScopeChapters(plan.scope);
    const totalChapters = allChapters.length;
    const effectiveDays = Math.max(1, Math.min(Number(plan.totalDays) || 1, totalChapters || 1));
    const days = [];
    let prevEnd = 0;

    for (let day = 1; day <= effectiveDays; day += 1) {
      const end = Math.round((day / effectiveDays) * totalChapters);
      const chunk = allChapters.slice(prevEnd, end);
      prevEnd = end;
      if (chunk.length) {
        days.push({
          day,
          label: formatDayLabel(chunk),
          refs: chunk
        });
      }
    }
    customPlanDaysCache.set(cacheKey, days);
    return days;
  }

  function getActivePlanInfo() {
    const custom = state.customPlans.find((p) => p.id === state.activePlanId);
    if (custom) {
      const days = buildCustomPlanDays(custom);
      const doneSet = new Set(Array.isArray(custom.doneDays) ? custom.doneDays.map(Number) : []);
      return {
        id: custom.id,
        title: custom.title,
        days,
        doneSet,
        isCustom: true,
        customObj: custom
      };
    }
    state.activePlanId = "default-365";
    return {
      id: "default-365",
      title: "기본 · 성경 전체 365일 통독",
      days: state.readingPlanDays,
      doneSet: state.bibleDoneSet,
      isCustom: false,
      customObj: null
    };
  }

  function saveActivePlanDone(planInfo) {
    if (planInfo.isCustom && planInfo.customObj) {
      planInfo.customObj.doneDays = [...planInfo.doneSet].sort((a, b) => a - b);
      saveCustomPlans(state.customPlans);
    } else {
      saveBibleDoneSet(state.bibleDoneSet);
    }
  }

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
    const planInfo = getActivePlanInfo();
    const total = planInfo.days.length || 1;
    const done = planInfo.doneSet.size;
    const pct = ((done / total) * 100).toFixed(1);
    const summaryText = `${done} / ${total}일 완료`;
    if (bibleProgressCount) bibleProgressCount.textContent = summaryText;
    if (heroKrvMeta) heroKrvMeta.textContent = `진행 중 · ${done} / ${total}일`;
    if (bibleProgressPct) bibleProgressPct.textContent = `${pct}%`;
    bibleProgressFill.style.width = `${Math.min(100, (done / total) * 100)}%`;
    if (bibleResetBtn) {
      bibleResetBtn.disabled = done === 0;
    }
    if (deleteCustomPlanBtn) {
      deleteCustomPlanBtn.hidden = !planInfo.isCustom;
    }
  }

  function updateDayOptionText(dayNum) {
    if (!bibleDaySelect) return;
    const planInfo = getActivePlanInfo();
    const opt = bibleDaySelect.options[dayNum - 1];
    const plan = planInfo.days[dayNum - 1];
    if (opt && plan) {
      const mark = planInfo.doneSet.has(dayNum) ? " ✓" : "";
      opt.textContent = `${plan.day}일차 · ${plan.label}${mark}`;
    }
  }

  function populateBibleSelectors() {
    const planInfo = getActivePlanInfo();

    if (biblePlanSelect) {
      const optionsHtml = [
        `<option value="default-365">기본 · 성경 전체 365일 통독</option>`,
        ...state.customPlans.map(
          (p) => `<option value="${escapeHtml(p.id)}">${escapeHtml(p.title)} (${p.totalDays}일)</option>`
        )
      ].join("");
      biblePlanSelect.innerHTML = optionsHtml;
      biblePlanSelect.value = planInfo.id;
    }

    if (bibleDaySelect && planInfo.days.length) {
      bibleDaySelect.innerHTML = planInfo.days
        .map((d) => {
          const mark = planInfo.doneSet.has(d.day) ? " ✓" : "";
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

  async function renderBibleTab() {
    if (!bibleContentArea || !metaLoaded) return;
    const mySeq = ++renderSeq;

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
    if (biblePlanSelectRow) biblePlanSelectRow.hidden = !isPlan;
    if (bibleBrowseControls) bibleBrowseControls.hidden = isPlan;

    try {
      if (isPlan) {
        const planInfo = getActivePlanInfo();
        if (state.currentPlanDay > planInfo.days.length) {
          state.currentPlanDay = 1;
        }
        const planItem = planInfo.days[state.currentPlanDay - 1];
        if (!planItem) return;

        if (bibleDaySelect) bibleDaySelect.value = String(state.currentPlanDay);
        if (prevBibleDayBtn) prevBibleDayBtn.disabled = state.currentPlanDay <= 1;
        if (nextBibleDayBtn) nextBibleDayBtn.disabled = state.currentPlanDay >= planInfo.days.length;

        const uniqueCodes = [...new Set(planItem.refs.map((r) => r.bookCode))];
        if (uniqueCodes.some((c) => !bookCache.has(c))) {
          bibleContentArea.innerHTML = `<div class="paper-card"><p class="card-body">오늘의 성경 본문을 불러오고 있습니다...</p></div>`;
        }
        await Promise.all(uniqueCodes.map((c) => fetchBook(c)));
        if (mySeq !== renderSeq) return;

        const isDone = planInfo.doneSet.has(state.currentPlanDay);
        const hasNextDay = state.currentPlanDay < planInfo.days.length;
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
            let nextCompleted = false;
            if (planInfo.doneSet.has(state.currentPlanDay)) {
              planInfo.doneSet.delete(state.currentPlanDay);
              nextCompleted = false;
            } else {
              planInfo.doneSet.add(state.currentPlanDay);
              nextCompleted = true;
            }
            saveActivePlanDone(planInfo);
            if (state.currentUser) {
              const firstRef = planItem.refs && planItem.refs[0];
              syncBibleDayInDb(state.currentUser.id, planInfo.id, state.currentPlanDay, firstRef, nextCompleted);
            }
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
      } else {
        const meta = state.bibleMeta[state.browseBookIdx];
        if (!meta) return;

        if (!bookCache.has(meta.code)) {
          bibleContentArea.innerHTML = `<div class="paper-card"><p class="card-body">${escapeHtml(meta.name)} 본문을 불러오고 있습니다...</p></div>`;
        }
        const book = await fetchBook(meta.code);
        if (mySeq !== renderSeq) return;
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

  function renderWeryePrograms(data) {
    if (!weryeProgramsRoot) return;
    const programs = Array.isArray(data && data.programs) ? data.programs : [];
    const openCount = programs.filter((p) => Boolean(p && p.is_open)).length;
    if (heroWeryeMeta) {
      heroWeryeMeta.textContent = openCount > 0 ? `● ${openCount}개 과정 신청 중` : "신청 기간 안내";
      heroWeryeMeta.classList.toggle("is-open", openCount > 0);
      heroWeryeMeta.classList.toggle("is-closed", openCount === 0);
    }

    const officialUrl = safeExternalUrl(data && data.official_url) || "https://weryechurch.org/55";
    const verseText = (data && data.verse && data.verse.text) || "주의 말씀은 내 발에 등이요 내 길에 빛이니이다";
    const verseRef = (data && data.verse && data.verse.reference) || "시편 119:105";

    const cardsHtml = programs
      .map((p) => {
        const isOpen = Boolean(p.is_open);
        const statusClass = isOpen ? "is-status-open" : "is-status-closed";
        const applyUrl = safeExternalUrl(p.apply_url);
        const infoUrl = safeExternalUrl(p.info_url);
        const closedMsg = p.closed_message || "다음 개설 시 안내됩니다.";
        const currentBook = String(p.current_book || "").trim();

        const isRtb = p.id === "rtb-ot" || p.id === "rtb-nt";
        const displayTitle = isRtb && p.subtitle ? `${p.title} · ${p.subtitle}` : (p.title || "");
        let displaySubline = "";
        if (isOpen) {
          if (isRtb && currentBook) {
            displaySubline = `진행 본문: ${currentBook}`;
          } else if (p.id === "everyday" && p.subtitle) {
            displaySubline = p.subtitle;
          } else if (currentBook) {
            displaySubline = currentBook;
          } else if (p.subtitle) {
            displaySubline = p.subtitle;
          }
        }

        const actionHtml = isOpen && applyUrl
          ? `
            <div class="werye-card-actions">
              <a href="${escapeHtml(applyUrl)}" target="_blank" rel="noopener noreferrer" class="werye-apply-btn">
                <span>참여 신청하기 (구글 폼)</span>
                <span class="werye-btn-arrow" aria-hidden="true">↗</span>
              </a>
              ${infoUrl ? `
                <div class="werye-info-link-row">
                  <a href="${escapeHtml(infoUrl)}" target="_blank" rel="noopener noreferrer" class="werye-info-link">안내 보기 ↗</a>
                </div>
              ` : ""}
            </div>
          `
          : `
            <div class="werye-card-actions">
              <div class="werye-closed-box" role="status">
                <strong class="werye-closed-title">현재 신청 중이 아닙니다</strong>
                <p class="werye-closed-msg">${escapeHtml(closedMsg)}</p>
              </div>
              ${infoUrl ? `
                <div class="werye-info-link-row">
                  <a href="${escapeHtml(infoUrl)}" target="_blank" rel="noopener noreferrer" class="werye-info-link">안내 보기 ↗</a>
                </div>
              ` : ""}
            </div>
          `;

        return `
          <article class="paper-card werye-program-card ${statusClass}">
            <div class="werye-card-meta-row">
              <span class="werye-status-badge ${isOpen ? "is-open" : "is-closed"}">
                ${isOpen ? '<span class="werye-status-dot" aria-hidden="true"></span><span>신청 중</span>' : "<span>신청 기간 아님</span>"}
              </span>
              ${p.channel ? `<span class="werye-channel-text">${escapeHtml(p.channel)}</span>` : ""}
            </div>

            <div class="werye-card-body">
              <h3 class="werye-program-title">${escapeHtml(displayTitle)}</h3>
              ${displaySubline ? `<p class="werye-program-subline">${escapeHtml(displaySubline)}</p>` : ""}
              <p class="werye-program-desc">${escapeHtml(p.description || "")}</p>
            </div>

            ${actionHtml}
          </article>
        `;
      })
      .join("");

    weryeProgramsRoot.innerHTML = `
      <article class="paper-card werye-verse-banner">
        <div class="werye-banner-top">
          <span class="werye-banner-eyebrow">WE례교회 성경읽기</span>
          <a href="${escapeHtml(officialUrl)}" target="_blank" rel="noopener noreferrer" class="werye-official-link">위례교회 공식 안내 ↗</a>
        </div>
        <blockquote class="werye-banner-quote">“${escapeHtml(verseText)}”</blockquote>
        <p class="werye-banner-ref">${escapeHtml(verseRef)}</p>
      </article>
      ${cardsHtml}
    `;
  }

  async function ensureWeryeProgramsLoaded() {
    if (weryeProgramsData) {
      renderWeryePrograms(weryeProgramsData);
      return weryeProgramsData;
    }
    if (weryeProgramsPromise) {
      await weryeProgramsPromise;
      return weryeProgramsData;
    }

    weryeProgramsPromise = (async () => {
      try {
        const res = await fetch("data/werye_bible_programs.json?v=31");
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const json = await res.json();
        weryeProgramsData = json;
        renderWeryePrograms(weryeProgramsData);
      } catch {
        if (weryeProgramsRoot) {
          weryeProgramsRoot.innerHTML = `
            <div class="paper-card">
              <p class="card-eyebrow">안내</p>
              <p class="card-body">위례교회 성경읽기 프로그램 정보를 불러오지 못했습니다. 네트워크 연결을 확인한 뒤 다시 시도해 주세요.</p>
            </div>
          `;
        }
      } finally {
        weryeProgramsPromise = null;
      }
    })();

    await weryeProgramsPromise;
    return weryeProgramsData;
  }

  function getWeryePrograms() {
    return Array.isArray(weryeProgramsData && weryeProgramsData.programs)
      ? weryeProgramsData.programs
      : [];
  }

  function formatPrayerStepHtml(stepText, index) {
    const numSymbols = ["①", "②", "③", "④", "⑤"];
    const badge = numSymbols[index] || String(index + 1);
    const raw = String(stepText || "").trim();
    const colonIdx = raw.indexOf(":");
    if (colonIdx > 0 && colonIdx < raw.length - 1) {
      const label = raw.slice(0, colonIdx).trim();
      const body = raw.slice(colonIdx + 1).trim();
      return `
        <li class="prayer-step-item">
          <span class="prayer-step-badge" aria-hidden="true">${badge}</span>
          <span class="prayer-step-text"><strong class="prayer-step-label">${escapeHtml(label)}</strong> · ${escapeHtml(body)}</span>
        </li>
      `;
    }
    return `
      <li class="prayer-step-item">
        <span class="prayer-step-badge" aria-hidden="true">${badge}</span>
        <span class="prayer-step-text">${escapeHtml(raw)}</span>
      </li>
    `;
  }

  function renderWeryePrayerPrograms(data) {
    if (!weryePrayerRoot) return;
    const programs = Array.isArray(data && data.programs) ? data.programs : [];
    const verseText =
      (data && data.verse) ||
      "한 사람이면 패하겠거니와 두 사람이면 맞설 수 있나니 세 겹 줄은 쉽게 끊어지지 아니하느니라";
    const verseRef = (data && data.verse_ref) || "전도서 4:12";

    const cardsHtml = programs
      .map((p) => {
        const isOpen = Boolean(p.is_open);
        const statusClass = isOpen ? "is-status-open" : "is-status-closed";
        const statusLabel = isOpen ? (p.status_label || "신청 중") : "신청 기간 아님";
        const applyUrl = safeExternalUrl(p.apply_url);
        const closedMsg = p.closed_message || "현재 신청 기간이 아닙니다. 다음 개설 시 안내됩니다.";
        const displayTitle = p.subtitle ? `${p.title} · ${p.subtitle}` : (p.title || "");
        const steps = Array.isArray(p.steps) ? p.steps : [];

        const stepsHtml = steps.length
          ? `
            <ol class="prayer-steps-list" aria-label="진행 방식">
              ${steps.map((step, idx) => formatPrayerStepHtml(step, idx)).join("")}
            </ol>
          `
          : "";

        const noteHtml = p.note
          ? `<p class="prayer-note-text">${escapeHtml(p.note)}</p>`
          : "";

        const actionHtml = isOpen && applyUrl
          ? `
            <div class="werye-card-actions">
              <a href="${escapeHtml(applyUrl)}" target="_blank" rel="noopener noreferrer" class="werye-apply-btn">
                <span>참여 신청하기 (구글 폼)</span>
                <span class="werye-btn-arrow" aria-hidden="true">↗</span>
              </a>
            </div>
          `
          : `
            <div class="werye-card-actions">
              <div class="werye-closed-box" role="status">
                <strong class="werye-closed-title">현재 신청 중이 아닙니다</strong>
                <p class="werye-closed-msg">${escapeHtml(closedMsg)}</p>
              </div>
            </div>
          `;

        return `
          <article class="paper-card werye-program-card ${statusClass}">
            <div class="werye-card-meta-row">
              <span class="werye-status-badge ${isOpen ? "is-open" : "is-closed"}">
                ${isOpen ? `<span class="werye-status-dot" aria-hidden="true"></span><span>${escapeHtml(statusLabel)}</span>` : `<span>${escapeHtml(statusLabel)}</span>`}
              </span>
              ${p.location ? `<span class="werye-channel-text">${escapeHtml(p.location)}</span>` : ""}
            </div>

            <div class="werye-card-body">
              <h3 class="werye-program-title">${escapeHtml(displayTitle)}</h3>
              ${p.schedule ? `<p class="werye-program-subline">${escapeHtml(p.schedule)}</p>` : ""}
              ${p.description ? `<p class="werye-program-desc">${escapeHtml(p.description)}</p>` : ""}
              ${stepsHtml}
              ${noteHtml}
            </div>

            ${actionHtml}
          </article>
        `;
      })
      .join("");

    weryePrayerRoot.innerHTML = `
      <article class="paper-card werye-verse-banner is-prayer">
        <div class="werye-banner-top">
          <span class="werye-banner-eyebrow">WE례교회 기도</span>
        </div>
        <blockquote class="werye-banner-quote">“${escapeHtml(verseText)}”</blockquote>
        <p class="werye-banner-ref">${escapeHtml(verseRef)}</p>
      </article>
      ${cardsHtml}
    `;
  }

  async function ensureWeryePrayerLoaded() {
    if (weryePrayerData) {
      renderWeryePrayerPrograms(weryePrayerData);
      return weryePrayerData;
    }
    if (weryePrayerPromise) {
      await weryePrayerPromise;
      return weryePrayerData;
    }

    weryePrayerPromise = (async () => {
      try {
        const res = await fetch("data/werye_prayer_programs.json?v=37");
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const json = await res.json();
        weryePrayerData = json;
        renderWeryePrayerPrograms(weryePrayerData);
      } catch {
        if (weryePrayerRoot) {
          weryePrayerRoot.innerHTML = `
            <div class="paper-card">
              <p class="card-eyebrow">안내</p>
              <p class="card-body">위례교회 기도 프로그램 정보를 불러오지 못했습니다. 네트워크 연결을 확인한 뒤 다시 시도해 주세요.</p>
            </div>
          `;
        }
      } finally {
        weryePrayerPromise = null;
      }
    })();

    await weryePrayerPromise;
    return weryePrayerData;
  }

  function setBibleSubView(nextView, { scrollTop = true } = {}) {
    const safeView =
      nextView === "krv" || nextView === "werye" || nextView === "prayer" ? nextView : "menu";
    bibleSubView = safeView;

    if (bibleMenuSection) bibleMenuSection.hidden = safeView !== "menu";
    if (bibleKrvSection) bibleKrvSection.hidden = safeView !== "krv";
    if (bibleWeryeSection) bibleWeryeSection.hidden = safeView !== "werye";
    if (biblePrayerSection) biblePrayerSection.hidden = safeView !== "prayer";

    if (safeView === "werye") {
      ensureWeryeProgramsLoaded();
    } else if (safeView === "prayer") {
      ensureWeryePrayerLoaded();
    } else if (safeView === "krv") {
      ensureBibleLoaded();
    }

    if (scrollTop) {
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  }

  function showBibleMenu() {
    setBibleSubView("menu", { scrollTop: true });
  }

  if (heroBibleKrvBtn) {
    heroBibleKrvBtn.addEventListener("click", () => {
      setBibleSubView("krv");
    });
  }

  if (heroBibleWeryeBtn) {
    heroBibleWeryeBtn.addEventListener("click", () => {
      setBibleSubView("werye");
    });
  }

  if (heroPrayerWeryeBtn) {
    heroPrayerWeryeBtn.addEventListener("click", () => {
      setBibleSubView("prayer");
    });
  }

  bibleBackBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      setBibleSubView("menu");
    });
  });

  async function ensureBibleLoaded() {
    ensureWeryeProgramsLoaded();
    if (metaLoaded) {
      renderBibleTab();
      return;
    }
    if (metaPromise) {
      await metaPromise;
      return;
    }

    metaPromise = (async () => {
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

        const planInfo = getActivePlanInfo();
        const firstUnread = planInfo.days.find((d) => !planInfo.doneSet.has(d.day));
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
        metaPromise = null;
      }
    })();

    await metaPromise;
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
      const planInfo = getActivePlanInfo();
      if (state.currentPlanDay < planInfo.days.length) {
        state.currentPlanDay += 1;
        renderBibleTab();
        window.scrollTo({ top: 0, behavior: "smooth" });
      }
    });
  }

  if (biblePlanSelect) {
    biblePlanSelect.addEventListener("change", () => {
      state.activePlanId = biblePlanSelect.value || "default-365";
      writeStorage(STORAGE_KEYS.activePlanId, state.activePlanId);
      const planInfo = getActivePlanInfo();
      const firstUnread = planInfo.days.find((d) => !planInfo.doneSet.has(d.day));
      state.currentPlanDay = firstUnread ? firstUnread.day : 1;
      populateBibleSelectors();
      renderBibleTab();
      window.scrollTo({ top: 0, behavior: "smooth" });
    });
  }

  if (deleteCustomPlanBtn) {
    deleteCustomPlanBtn.addEventListener("click", () => {
      const planInfo = getActivePlanInfo();
      if (!planInfo.isCustom) return;
      state.customPlans = state.customPlans.filter((p) => p.id !== planInfo.id);
      saveCustomPlans(state.customPlans);
      if (state.currentUser) {
        deleteCustomPlanInDb(state.currentUser.id, planInfo.id);
      }
      state.activePlanId = "default-365";
      writeStorage(STORAGE_KEYS.activePlanId, state.activePlanId);
      const defaultInfo = getActivePlanInfo();
      const firstUnread = defaultInfo.days.find((d) => !defaultInfo.doneSet.has(d.day));
      state.currentPlanDay = firstUnread ? firstUnread.day : 1;
      populateBibleSelectors();
      renderBibleTab();
      showToast("선택한 통독표를 삭제했습니다.");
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
      const planInfo = getActivePlanInfo();
      if (planInfo.doneSet.size === 0 || !confirmResetModal) return;
      if (resetModalDesc) {
        resetModalDesc.textContent = `지금까지 체크한 '${planInfo.title}' ${planInfo.doneSet.size}일치 통독 기록을 모두 초기화할까요? 작성하신 묵상노트와 필사 기록은 지워지지 않고 그대로 유지됩니다.`;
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
    if (e.key === "Escape" && newPlanModal && !newPlanModal.hidden) {
      closeNewPlanModal();
    }
  });

  if (confirmResetBtn) {
    confirmResetBtn.addEventListener("click", () => {
      const planInfo = getActivePlanInfo();
      planInfo.doneSet.clear();
      saveActivePlanDone(planInfo);
      if (state.currentUser) {
        resetBiblePlanInDb(state.currentUser.id, planInfo.id);
      }
      state.currentPlanDay = 1;
      populateBibleSelectors();
      renderBibleTab();
      closeResetModal();
    });
  }

  // 새 성경읽기 만들기 모달
  function updateNewPlanPreview() {
    if (!newPlanScopeSelect || !newPlanDaysInput || !newPlanPreviewBox) return;
    const scope = newPlanScopeSelect.value || "all";
    const totalChapters = getScopeChapters(scope).length || 1189;
    let reqDays = Math.max(1, Math.min(365, Number(newPlanDaysInput.value) || 90));
    const effectiveDays = Math.min(reqDays, totalChapters);
    const avgPerDay = (totalChapters / effectiveDays).toFixed(1);

    planDayPresetBtns.forEach((btn) => {
      btn.classList.toggle("is-active", Number(btn.dataset.days) === reqDays);
    });

    const clampMsg = reqDays > totalChapters ? ` (최대 ${totalChapters}일)` : "";
    newPlanPreviewBox.textContent = `총 ${totalChapters.toLocaleString()}장 · 하루 약 ${avgPerDay}장씩 (${effectiveDays}일${clampMsg})`;

    if (!userEditedPlanTitle && newPlanTitleInput) {
      newPlanTitleInput.value = `${SCOPE_LABELS[scope] || "성경"} ${effectiveDays}일 통독`;
    }
  }

  function closeNewPlanModal() {
    if (newPlanModal) newPlanModal.hidden = true;
  }

  if (openNewPlanBtn) {
    openNewPlanBtn.addEventListener("click", async () => {
      await ensureBibleLoaded();
      userEditedPlanTitle = false;
      updateNewPlanPreview();
      if (newPlanModal) newPlanModal.hidden = false;
    });
  }

  if (cancelNewPlanBtn) {
    cancelNewPlanBtn.addEventListener("click", closeNewPlanModal);
  }

  if (newPlanModal) {
    newPlanModal.addEventListener("click", (e) => {
      if (e.target === newPlanModal) closeNewPlanModal();
    });
  }

  if (newPlanScopeSelect) {
    newPlanScopeSelect.addEventListener("change", updateNewPlanPreview);
  }

  if (newPlanDaysInput) {
    newPlanDaysInput.addEventListener("input", updateNewPlanPreview);
  }

  if (newPlanTitleInput) {
    newPlanTitleInput.addEventListener("input", () => {
      userEditedPlanTitle = newPlanTitleInput.value.trim().length > 0;
    });
  }

  planDayPresetBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      if (newPlanDaysInput) {
        newPlanDaysInput.value = btn.dataset.days || "90";
      }
      updateNewPlanPreview();
    });
  });

  if (createNewPlanBtn) {
    createNewPlanBtn.addEventListener("click", () => {
      const scope = (newPlanScopeSelect && newPlanScopeSelect.value) || "all";
      const totalChapters = getScopeChapters(scope).length || 1;
      const rawDays = Math.max(1, Math.min(365, Number(newPlanDaysInput && newPlanDaysInput.value) || 90));
      const effectiveDays = Math.min(rawDays, totalChapters);
      const rawTitle = (newPlanTitleInput && newPlanTitleInput.value.trim()) || "";
      const title = rawTitle || `${SCOPE_LABELS[scope] || "성경"} ${effectiveDays}일 통독`;

      const newPlan = {
        id: `plan-${Date.now()}`,
        title,
        scope,
        totalDays: effectiveDays,
        createdAt: new Date().toISOString(),
        doneDays: []
      };

      state.customPlans.push(newPlan);
      saveCustomPlans(state.customPlans);
      if (state.currentUser) {
        upsertCustomPlanInDb(state.currentUser.id, newPlan);
      }
      state.activePlanId = newPlan.id;
      writeStorage(STORAGE_KEYS.activePlanId, state.activePlanId);
      state.bibleMode = "plan";
      state.currentPlanDay = 1;

      populateBibleSelectors();
      renderBibleTab();
      closeNewPlanModal();
      showToast(`'${title}' 통독을 시작했습니다!`);
    });
  }

  async function openPassageRef(passageRef) {
    const match = String(passageRef || "").trim().match(/^([가-힣0-9]+)\s+(\d+)/);
    if (!match) return;
    const bookName = match[1];
    const chapNum = Number(match[2]) || 1;

    setBibleSubView("krv", { scrollTop: false });
    await ensureBibleLoaded();
    const meta = state.bibleMeta.find((b) => b.name === bookName);
    if (!meta) return;

    state.bibleMode = "browse";
    state.browseBookIdx = meta.index;
    state.browseChapter = Math.min(Math.max(1, chapNum), meta.chapterCount);

    if (bibleBookSelect) bibleBookSelect.value = String(state.browseBookIdx);
    updateBrowseChapterOptions();
    await renderBibleTab();
  }

  async function openKrvPlan(planId) {
    state.activePlanId = planId || "default-365";
    writeStorage(STORAGE_KEYS.activePlanId, state.activePlanId);
    state.bibleMode = "plan";
    setBibleSubView("krv", { scrollTop: false });
    await ensureBibleLoaded();

    const planInfo = getActivePlanInfo();
    const firstUnread = planInfo.days.find((d) => !planInfo.doneSet.has(d.day));
    state.currentPlanDay = firstUnread ? firstUnread.day : 1;

    populateBibleSelectors();
    await renderBibleTab();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function openWeryeView() {
    setBibleSubView("werye", { scrollTop: true });
  }

  function openPrayerView() {
    setBibleSubView("prayer", { scrollTop: true });
  }

  return {
    ensureBibleLoaded,
    renderBibleTab,
    populateBibleSelectors,
    openPassageRef,
    openKrvPlan,
    openWeryeView,
    openPrayerView,
    getWeryePrograms,
    ensureWeryeProgramsLoaded,
    ensureWeryePrayerLoaded,
    showBibleMenu
  };
}
