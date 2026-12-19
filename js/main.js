import { getTodayLocalIso } from "./utils.js?v=32";
import {
  STORAGE_KEYS,
  readStorage,
  writeStorage,
  loadAllRecords,
  loadBibleDoneSet,
  loadCustomPlans,
  loadWeryeProgress,
  loadQtReminder,
  saveQtReminder
} from "./storage.js?v=32";
import { createQtModule } from "./qt.js?v=32";
import { createNotesModule } from "./notes.js?v=36";
import { createBibleModule } from "./bible.js?v=32";
import { createAuthModule } from "./auth.js?v=32";
import { createDarakbangModule } from "./darakbang.js?v=32";
import { fetchUserAllData, fetchUserReminderSetting } from "./supabaseSync.js?v=32";

const VALID_THEMES = ["light", "dark"];
const VALID_FONT_SIZES = ["sm", "md", "ml", "lg", "xl"];
const FONT_SIZE_LABELS = {
  sm: "작게",
  md: "보통",
  ml: "약간크게",
  lg: "크게",
  xl: "아주크게"
};
const VALID_TABS = ["qt", "bible", "notes", "darakbang"];

const htmlEl = document.documentElement;
const themeColorMeta = document.querySelector('meta[name="theme-color"]');
const brandHomeBtn = document.getElementById("brandHomeBtn");
const fontDecBtn = document.getElementById("fontDecBtn");
const fontIncBtn = document.getElementById("fontIncBtn");
const fontSizeLabel = document.getElementById("fontSizeLabel");
const themeToggleBtn = document.getElementById("themeToggleBtn");
const navTabs = document.querySelectorAll(".nav-tab");
const tabPanels = document.querySelectorAll(".tab-panel");

const state = {
  currentUser: null,
  darakbang: null,
  sharedQtDates: new Set(),
  qtEntries: [],
  currentDateIndex: 0,
  qtRecords: loadAllRecords(),
  calendarMonthIndex: 1,
  selectedCalendarDate: getTodayLocalIso(),
  bibleMeta: [],
  readingPlanDays: [],
  bibleDoneSet: loadBibleDoneSet(),
  customPlans: loadCustomPlans(),
  weryeProgress: loadWeryeProgress(),
  qtReminder: loadQtReminder(),
  activePlanId: readStorage(STORAGE_KEYS.activePlanId, "default-365"),
  bibleMode: "plan",
  currentPlanDay: 1,
  browseBookIdx: 0,
  browseChapter: 1
};

const bibleModule = createBibleModule(state);
const qtModule = createQtModule(state, (passageRef) => {
  applyTab("bible");
  bibleModule.openPassageRef(passageRef);
  window.scrollTo({ top: 0, behavior: "smooth" });
});
const notesModule = createNotesModule(
  state,
  (dateStr) => {
    qtModule.openDate(dateStr);
    applyTab("qt");
  },
  () => {
    qtModule.renderCurrentQt();
    bibleModule.populateBibleSelectors();
    bibleModule.renderBibleTab();
  },
  {
    onOpenKrvPlan(planId) {
      applyTab("bible");
      bibleModule.openKrvPlan(planId);
    },
    onOpenWeryePrograms() {
      applyTab("bible");
      bibleModule.openWeryeView();
    },
    getWeryePrograms: () => bibleModule.getWeryePrograms(),
    ensureWeryeProgramsLoaded: () => bibleModule.ensureWeryeProgramsLoaded(),
    onOpenAuth(mode = "login") {
      authModule.openAuthOverlay(mode);
    },
    onSignOut() {
      authModule.signOut();
    },
    onOpenDarakbang() {
      applyTab("darakbang");
      window.scrollTo({ top: 0, behavior: "smooth" });
    },
    onOpenInstallGuide() {
      openInstallGuideModal();
    }
  }
);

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
  const idx = VALID_FONT_SIZES.indexOf(safeSize);
  htmlEl.setAttribute("data-font-size", safeSize);

  if (fontSizeLabel) {
    fontSizeLabel.textContent = FONT_SIZE_LABELS[safeSize] || "보통";
  }
  if (fontDecBtn) fontDecBtn.disabled = idx <= 0;
  if (fontIncBtn) fontIncBtn.disabled = idx >= VALID_FONT_SIZES.length - 1;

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
    notesModule.renderNotesTab();
  } else if (safeTab === "bible") {
    bibleModule.ensureBibleLoaded();
  } else if (safeTab === "darakbang") {
    if (state.currentUser && state.darakbang && state.darakbang.room) {
      darakbangModule.refreshFeed();
    } else {
      darakbangModule.render();
    }
  }
}

if (brandHomeBtn) {
  brandHomeBtn.addEventListener("click", () => {
    applyTab("qt");
    window.scrollTo({ top: 0, behavior: "smooth" });
  });
}

if (fontDecBtn) {
  fontDecBtn.addEventListener("click", () => {
    const current = htmlEl.getAttribute("data-font-size") || "md";
    const idx = VALID_FONT_SIZES.indexOf(current);
    if (idx > 0) applyFontSize(VALID_FONT_SIZES[idx - 1]);
  });
}

if (fontIncBtn) {
  fontIncBtn.addEventListener("click", () => {
    const current = htmlEl.getAttribute("data-font-size") || "md";
    const idx = VALID_FONT_SIZES.indexOf(current);
    if (idx < VALID_FONT_SIZES.length - 1) applyFontSize(VALID_FONT_SIZES[idx + 1]);
  });
}

themeToggleBtn.addEventListener("click", () => {
  const currentTheme = htmlEl.getAttribute("data-theme");
  applyTheme(currentTheme === "dark" ? "light" : "dark");
});

navTabs.forEach((tab) => {
  tab.addEventListener("click", () => {
    const targetTab = tab.dataset.tab;
    applyTab(targetTab);
    if (targetTab === "bible") {
      bibleModule.showBibleMenu();
    } else if (targetTab === "notes") {
      notesModule.showNotesMenu();
    }
  });
});

// 자정 경과 시 오늘 날짜 자동 갱신
let lastKnownTodayIso = getTodayLocalIso();
function refreshIfDateChanged() {
  const nowIso = getTodayLocalIso();
  if (nowIso !== lastKnownTodayIso) {
    lastKnownTodayIso = nowIso;
    state.selectedCalendarDate = nowIso;
    qtModule.renderCurrentQt();
    notesModule.renderNotesTab();
  }
}

document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") {
    refreshIfDateChanged();
  }
});
window.addEventListener("focus", refreshIfDateChanged);

// 홈 화면 추가 안내 배너 & OS별 방법 안내 모달
const installGuideBanner = document.getElementById("installGuideBanner");
const installAppNowBtn = document.getElementById("installAppNowBtn");
const installGuideOpenBtn = document.getElementById("installGuideOpenBtn");
const installDismissOnceBtn = document.getElementById("installDismissOnceBtn");
const installDismissForeverBtn = document.getElementById("installDismissForeverBtn");
const installGuideModal = document.getElementById("installGuideModal");
const installOsAndroidBtn = document.getElementById("installOsAndroidBtn");
const installOsIosBtn = document.getElementById("installOsIosBtn");
const installOsAndroidPanel = document.getElementById("installOsAndroidPanel");
const installOsIosPanel = document.getElementById("installOsIosPanel");
const closeInstallGuideModalBtn = document.getElementById("closeInstallGuideModalBtn");
let deferredInstallPrompt = null;

function setInstallGuideOs(os) {
  const isIos = os === "ios";
  if (installOsAndroidBtn) {
    installOsAndroidBtn.classList.toggle("is-active", !isIos);
    installOsAndroidBtn.setAttribute("aria-selected", String(!isIos));
  }
  if (installOsIosBtn) {
    installOsIosBtn.classList.toggle("is-active", isIos);
    installOsIosBtn.setAttribute("aria-selected", String(isIos));
  }
  if (installOsAndroidPanel) installOsAndroidPanel.hidden = isIos;
  if (installOsIosPanel) installOsIosPanel.hidden = !isIos;
}

function openInstallGuideModal() {
  if (!installGuideModal) return;
  const ua = (typeof navigator !== "undefined" && navigator.userAgent) || "";
  const isIos =
    /iphone|ipad|ipod/i.test(ua) ||
    (typeof navigator !== "undefined" &&
      navigator.platform === "MacIntel" &&
      navigator.maxTouchPoints > 1);
  setInstallGuideOs(isIos ? "ios" : "android");
  installGuideModal.hidden = false;
}

function closeInstallGuideModal() {
  if (!installGuideModal) return;
  installGuideModal.hidden = true;
}

function initInstallGuideModal() {
  if (!installGuideModal) return;

  if (installGuideOpenBtn) {
    installGuideOpenBtn.addEventListener("click", () => {
      openInstallGuideModal();
    });
  }

  if (installOsAndroidBtn) {
    installOsAndroidBtn.addEventListener("click", () => {
      setInstallGuideOs("android");
    });
  }

  if (installOsIosBtn) {
    installOsIosBtn.addEventListener("click", () => {
      setInstallGuideOs("ios");
    });
  }

  if (closeInstallGuideModalBtn) {
    closeInstallGuideModalBtn.addEventListener("click", () => {
      closeInstallGuideModal();
    });
  }

  installGuideModal.addEventListener("click", (e) => {
    if (e.target === installGuideModal) {
      closeInstallGuideModal();
    }
  });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !installGuideModal.hidden) {
      closeInstallGuideModal();
    }
  });
}

function initInstallGuideBanner() {
  if (!installGuideBanner) return;
  const isStandalone =
    window.matchMedia("(display-mode: standalone)").matches ||
    window.navigator.standalone === true;
  const hideForever = readStorage(STORAGE_KEYS.hideInstallBanner, "0") === "1";

  if (!isStandalone && !hideForever) {
    installGuideBanner.hidden = false;
  }

  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    deferredInstallPrompt = e;
    if (installAppNowBtn && !hideForever) {
      installAppNowBtn.hidden = false;
    }
  });

  if (installAppNowBtn) {
    installAppNowBtn.addEventListener("click", async () => {
      if (!deferredInstallPrompt) return;
      deferredInstallPrompt.prompt();
      const choice = await deferredInstallPrompt.userChoice;
      deferredInstallPrompt = null;
      installAppNowBtn.hidden = true;
      if (choice && choice.outcome === "accepted") {
        installGuideBanner.hidden = true;
      }
    });
  }

  if (installDismissOnceBtn) {
    installDismissOnceBtn.addEventListener("click", () => {
      installGuideBanner.hidden = true;
    });
  }

  if (installDismissForeverBtn) {
    installDismissForeverBtn.addEventListener("click", () => {
      writeStorage(STORAGE_KEYS.hideInstallBanner, "1");
      installGuideBanner.hidden = true;
    });
  }
}

initInstallGuideModal();
initInstallGuideBanner();

// PWA 서비스 워커 등록
if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./sw.js").catch(() => {});
  });
}

const darakbangModule = createDarakbangModule(state, {
  onRequestLogin() {
    authModule.openAuthOverlay("login");
  },
  onDarakbangChanged() {
    qtModule.renderCurrentQt();
    notesModule.renderNotesTab();
  }
});

const authModule = createAuthModule(state, {
  onAuthStateChanged() {
    notesModule.renderNotesTab();
  },
  async onSignedIn(user) {
    const [cloudData, serverReminder] = await Promise.all([
      fetchUserAllData(user.id),
      fetchUserReminderSetting(user.id)
    ]);
    if (cloudData && !cloudData.error) {
      state.qtRecords = cloudData.qtRecords;
      state.bibleDoneSet = cloudData.defaultDoneSet;
      state.customPlans = cloudData.customPlans;
      state.weryeProgress = cloudData.weryeProgress || {};
      qtModule.renderCurrentQt();
      bibleModule.populateBibleSelectors();
      bibleModule.renderBibleTab();
    }
    if (serverReminder) {
      state.qtReminder = serverReminder;
      saveQtReminder(serverReminder);
    }
    notesModule.renderNotesTab();
    await darakbangModule.loadUserDarakbang();
    notesModule.renderNotesTab();
  },
  onSignedOut() {
    state.qtRecords = loadAllRecords();
    state.bibleDoneSet = loadBibleDoneSet();
    state.customPlans = loadCustomPlans();
    state.weryeProgress = loadWeryeProgress();
    state.qtReminder = loadQtReminder();
    state.darakbang = null;
    state.sharedQtDates = new Set();
    qtModule.renderCurrentQt();
    notesModule.renderNotesTab();
    bibleModule.populateBibleSelectors();
    bibleModule.renderBibleTab();
    darakbangModule.render();
  }
});

// 초기 설정 복원 및 데이터 로드
applyTheme(readStorage(STORAGE_KEYS.theme, "light"));
applyFontSize(readStorage(STORAGE_KEYS.fontSize, "md"));
applyTab(readStorage(STORAGE_KEYS.activeTab, "qt"));
qtModule.loadQtData(() => {
  notesModule.renderNotesTab();
});
authModule.initAuth();
