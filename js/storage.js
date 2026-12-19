import { showToast } from "./utils.js?v=32";

export const STORAGE_KEYS = {
  theme: "qt_app_theme",
  fontSize: "qt_app_font_size",
  activeTab: "qt_app_active_tab",
  records: "qt_app_records_v1",
  bibleDone: "qt_app_bible_done_v1",
  customPlans: "qt_app_custom_plans_v1",
  activePlanId: "qt_app_active_plan_id",
  hideInstallBanner: "qt_app_hide_install_banner",
  guestMode: "qt_app_guest_mode",
  weryeProgress: "qt_app_werye_progress_v1",
  qtReminder: "qt_app_qt_reminder_v1"
};

let warnedStorageError = false;

export function readStorage(key, fallback) {
  try {
    const value = localStorage.getItem(key);
    return value !== null ? value : fallback;
  } catch {
    return fallback;
  }
}

export function writeStorage(key, value) {
  try {
    localStorage.setItem(key, value);
    return true;
  } catch {
    if (!warnedStorageError) {
      warnedStorageError = true;
      showToast("브라우저 저장 공간이 부족하거나 제한되어 기록이 저장되지 않을 수 있습니다.");
    }
    return false;
  }
}

export function loadAllRecords() {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.records);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

export function persistRecords(records) {
  return writeStorage(STORAGE_KEYS.records, JSON.stringify(records));
}

export function getRecord(records, dateStr) {
  const base = records[dateStr] || {};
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

export function updateRecord(records, dateStr, patch) {
  const next = {
    ...getRecord(records, dateStr),
    ...patch,
    updatedAt: new Date().toISOString()
  };
  records[dateStr] = next;
  persistRecords(records);
  return next;
}

export function loadBibleDoneSet() {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.bibleDone);
    if (!raw) return new Set();
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? new Set(arr.map(Number)) : new Set();
  } catch {
    return new Set();
  }
}

export function saveBibleDoneSet(bibleDoneSet) {
  return writeStorage(
    STORAGE_KEYS.bibleDone,
    JSON.stringify([...bibleDoneSet].sort((a, b) => a - b))
  );
}

export function loadCustomPlans() {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.customPlans);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveCustomPlans(plans) {
  return writeStorage(STORAGE_KEYS.customPlans, JSON.stringify(plans));
}

export function loadWeryeProgress() {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.weryeProgress);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const clean = {};
    Object.keys(parsed).forEach((pid) => {
      const item = parsed[pid];
      if (!item || typeof item !== "object") return;
      clean[pid] = {
        joined: Boolean(item.joined),
        checkedDates: Array.isArray(item.checkedDates)
          ? [...new Set(item.checkedDates.map(String).filter(Boolean))].sort()
          : []
      };
    });
    return clean;
  } catch {
    return {};
  }
}

export function saveWeryeProgress(progressMap) {
  return writeStorage(STORAGE_KEYS.weryeProgress, JSON.stringify(progressMap || {}));
}

export function loadQtReminder() {
  const fallback = { enabled: false, time: "06:00" };
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.qtReminder);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return fallback;
    const timeStr = typeof parsed.time === "string" && /^\d{2}:\d{2}$/.test(parsed.time)
      ? parsed.time
      : "06:00";
    return {
      enabled: Boolean(parsed.enabled),
      time: timeStr
    };
  } catch {
    return fallback;
  }
}

export function saveQtReminder({ enabled, time }) {
  const safeTime = typeof time === "string" && /^\d{2}:\d{2}$/.test(time) ? time : "06:00";
  return writeStorage(
    STORAGE_KEYS.qtReminder,
    JSON.stringify({
      enabled: Boolean(enabled),
      time: safeTime
    })
  );
}

export function hasAnyRecordActivity(rec) {
  if (!rec) return false;
  const hasBlanks =
    Array.isArray(rec.blanks) &&
    rec.blanks.some((b) => String(b || "").trim().length > 0);
  return Boolean(
    rec.completed ||
      rec.copyDone ||
      (rec.copyText && rec.copyText.trim()) ||
      (rec.noteText && rec.noteText.trim()) ||
      (rec.sermonNoteText && rec.sermonNoteText.trim()) ||
      hasBlanks
  );
}
