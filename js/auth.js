import {
  getSupabase,
  getUserDisplayName,
  signInWithEmail,
  signUpWithEmail,
  signOutUser,
  translateAuthError
} from "./supabaseSync.js";
import { STORAGE_KEYS, readStorage, writeStorage } from "./storage.js";
import { showToast } from "./utils.js";

export function createAuthModule(state, callbacks) {
  const authOverlay = document.getElementById("authScreenOverlay");
  const authTabLoginBtn = document.getElementById("authTabLoginBtn");
  const authTabSignupBtn = document.getElementById("authTabSignupBtn");
  const authForm = document.getElementById("authForm");
  const authNameField = document.getElementById("authNameField");
  const authNameInput = document.getElementById("authNameInput");
  const authEmailInput = document.getElementById("authEmailInput");
  const authPasswordInput = document.getElementById("authPasswordInput");
  const authErrorBox = document.getElementById("authErrorBox");
  const authSubmitBtn = document.getElementById("authSubmitBtn");
  const guestContinueBtn = document.getElementById("guestContinueBtn");

  const accountBarText = document.getElementById("accountBarText");
  const accountActionBtn = document.getElementById("accountActionBtn");

  let authMode = "login"; // "login" | "signup"

  function setAuthError(msg, isInfo = false) {
    if (!authErrorBox) return;
    if (msg) {
      authErrorBox.textContent = msg;
      authErrorBox.classList.toggle("is-info", Boolean(isInfo));
      authErrorBox.hidden = false;
    } else {
      authErrorBox.textContent = "";
      authErrorBox.classList.remove("is-info");
      authErrorBox.hidden = true;
    }
  }

  function setAuthMode(mode) {
    authMode = mode === "signup" ? "signup" : "login";
    const isSignup = authMode === "signup";
    if (authTabLoginBtn) {
      authTabLoginBtn.classList.toggle("is-active", !isSignup);
      authTabLoginBtn.setAttribute("aria-pressed", String(!isSignup));
    }
    if (authTabSignupBtn) {
      authTabSignupBtn.classList.toggle("is-active", isSignup);
      authTabSignupBtn.setAttribute("aria-pressed", String(isSignup));
    }
    if (authNameField) authNameField.hidden = !isSignup;
    if (authNameInput) authNameInput.required = isSignup;
    if (authSubmitBtn) {
      authSubmitBtn.textContent = isSignup ? "회원가입하기" : "로그인하기";
    }
    setAuthError("");
  }

  function openAuthOverlay(defaultMode = "login") {
    setAuthMode(defaultMode);
    if (authOverlay) authOverlay.hidden = false;
  }

  function closeAuthOverlay() {
    if (authOverlay) authOverlay.hidden = true;
  }

  function updateAccountBar() {
    if (!accountBarText || !accountActionBtn) return;
    if (state.currentUser) {
      const name = getUserDisplayName(state.currentUser);
      accountBarText.innerHTML = `<strong>${name}님</strong> · 개인 묵상 동기화 중`;
      accountActionBtn.textContent = "로그아웃";
      accountActionBtn.classList.remove("is-login");
    } else {
      accountBarText.innerHTML = `둘러보기 모드 · 로그인하면 기기 간 자동 저장`;
      accountActionBtn.textContent = "로그인";
      accountActionBtn.classList.add("is-login");
    }
  }

  if (authTabLoginBtn) {
    authTabLoginBtn.addEventListener("click", () => setAuthMode("login"));
  }
  if (authTabSignupBtn) {
    authTabSignupBtn.addEventListener("click", () => setAuthMode("signup"));
  }

  if (guestContinueBtn) {
    guestContinueBtn.addEventListener("click", () => {
      writeStorage(STORAGE_KEYS.guestMode, "1");
      closeAuthOverlay();
      updateAccountBar();
    });
  }

  if (accountActionBtn) {
    accountActionBtn.addEventListener("click", async () => {
      if (state.currentUser) {
        await signOutUser();
        state.currentUser = null;
        writeStorage(STORAGE_KEYS.guestMode, "0");
        updateAccountBar();
        if (callbacks.onSignedOut) callbacks.onSignedOut();
        showToast("로그아웃되었습니다.");
        openAuthOverlay("login");
      } else {
        openAuthOverlay("login");
      }
    });
  }

  if (authForm) {
    authForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      setAuthError("");

      const email = (authEmailInput && authEmailInput.value.trim()) || "";
      const password = (authPasswordInput && authPasswordInput.value) || "";
      const name = (authNameInput && authNameInput.value.trim()) || "";

      if (authMode === "signup" && !name) {
        setAuthError("이름을 입력해 주세요.");
        return;
      }
      if (!email || !password) {
        setAuthError("이메일과 비밀번호를 모두 입력해 주세요.");
        return;
      }
      if (password.length < 6) {
        setAuthError("비밀번호는 6자 이상 입력해 주세요.");
        return;
      }

      if (authSubmitBtn) authSubmitBtn.disabled = true;
      try {
        if (authMode === "signup") {
          const data = await signUpWithEmail({ name, email, password });
          if (data && data.session && data.user) {
            state.currentUser = data.user;
            writeStorage(STORAGE_KEYS.guestMode, "0");
            if (authPasswordInput) authPasswordInput.value = "";
            closeAuthOverlay();
            updateAccountBar();
            showToast(`${name}님, 환영합니다!`);
            if (callbacks.onSignedIn) await callbacks.onSignedIn(data.user);
          } else {
            setAuthMode("login");
            setAuthError("가입이 완료되었습니다! 이메일 인증 링크를 누른 뒤 로그인해 주세요.", true);
          }
        } else {
          const data = await signInWithEmail({ email, password });
          if (data && data.user) {
            state.currentUser = data.user;
            writeStorage(STORAGE_KEYS.guestMode, "0");
            if (authPasswordInput) authPasswordInput.value = "";
            closeAuthOverlay();
            updateAccountBar();
            showToast(`${getUserDisplayName(data.user)}님, 반갑습니다!`);
            if (callbacks.onSignedIn) await callbacks.onSignedIn(data.user);
          }
        }
      } catch (err) {
        setAuthError(translateAuthError(err));
      } finally {
        if (authSubmitBtn) authSubmitBtn.disabled = false;
      }
    });
  }

  async function initAuth() {
    updateAccountBar();
    const sb = await getSupabase();
    if (!sb) {
      // 오프라인 등 Supabase SDK 로드 실패 시 둘러보기 모드로 안전 진행
      return;
    }

    const { data } = await sb.auth.getSession();
    const user = data && data.session ? data.session.user : null;

    if (user) {
      state.currentUser = user;
      closeAuthOverlay();
      updateAccountBar();
      if (callbacks.onSignedIn) await callbacks.onSignedIn(user);
    } else {
      state.currentUser = null;
      updateAccountBar();
      const guestChosen = readStorage(STORAGE_KEYS.guestMode, "0") === "1";
      if (!guestChosen) {
        openAuthOverlay("login");
      }
    }

    sb.auth.onAuthStateChange(async (event, session) => {
      if (event === "SIGNED_OUT") {
        state.currentUser = null;
        updateAccountBar();
      } else if (event === "SIGNED_IN" && session && session.user) {
        if (!state.currentUser || state.currentUser.id !== session.user.id) {
          state.currentUser = session.user;
          closeAuthOverlay();
          updateAccountBar();
          if (callbacks.onSignedIn) await callbacks.onSignedIn(session.user);
        }
      }
    });
  }

  return {
    initAuth,
    openAuthOverlay,
    closeAuthOverlay,
    updateAccountBar
  };
}
