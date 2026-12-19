import { escapeHtml, showToast } from "./utils.js?v=32";
import {
  getUserDisplayName,
  fetchMyDarakbang,
  createDarakbangRoom,
  joinDarakbangByCode,
  updateDarakbangNotice,
  leaveDarakbang,
  fetchDarakbangFeed,
  fetchSharedQtDates,
  createDarakbangPrayerPost,
  deleteDarakbangPost,
  togglePostPrayReaction,
  addPostComment,
  deletePostComment
} from "./supabaseSync.js?v=32";

export function createDarakbangModule(state, callbacks = {}) {
  const rootEl = document.getElementById("darakbangRoot");

  // 모달 요소들
  const createModal = document.getElementById("darakbangCreateModal");
  const createNameInput = document.getElementById("darakbangNameInput");
  const createNoticeInput = document.getElementById("darakbangNoticeInput");
  const createErrorEl = document.getElementById("darakbangCreateError");
  const createCancelBtn = document.getElementById("darakbangCreateCancelBtn");
  const createSubmitBtn = document.getElementById("darakbangCreateSubmitBtn");

  const joinModal = document.getElementById("darakbangJoinModal");
  const joinCodeInput = document.getElementById("darakbangJoinCodeInput");
  const joinErrorEl = document.getElementById("darakbangJoinError");
  const joinCancelBtn = document.getElementById("darakbangJoinCancelBtn");
  const joinSubmitBtn = document.getElementById("darakbangJoinSubmitBtn");

  const prayerModal = document.getElementById("darakbangPrayerModal");
  const prayerContentInput = document.getElementById("darakbangPrayerInput");
  const prayerErrorEl = document.getElementById("darakbangPrayerError");
  const prayerCancelBtn = document.getElementById("darakbangPrayerCancelBtn");
  const prayerSubmitBtn = document.getElementById("darakbangPrayerSubmitBtn");

  let activeSubTab = "qt"; // "qt" | "prayer"
  let feedPosts = [];
  let isLoadingRoom = false;
  let isLoadingFeed = false;
  let isEditingNotice = false;
  const openCommentsPostIds = new Set();

  function formatPostDateTime(isoStr, qtDate) {
    if (qtDate) {
      const parts = String(qtDate).split("-").map(Number);
      if (parts.length === 3) {
        return `${parts[1]}월 ${parts[2]}일 묵상`;
      }
    }
    if (!isoStr) return "";
    const d = new Date(isoStr);
    if (Number.isNaN(d.getTime())) return "";
    const m = d.getMonth() + 1;
    const day = d.getDate();
    const hh = String(d.getHours()).padStart(2, "0");
    const mm = String(d.getMinutes()).padStart(2, "0");
    return `${m}월 ${day}일 ${hh}:${mm}`;
  }

  function setModalError(el, msg) {
    if (!el) return;
    el.textContent = msg || "";
    el.hidden = !msg;
  }

  function openCreateModal() {
    if (!createModal) return;
    if (createNameInput) createNameInput.value = "";
    if (createNoticeInput) createNoticeInput.value = "";
    setModalError(createErrorEl, "");
    createModal.hidden = false;
    if (createNameInput) createNameInput.focus();
  }

  function closeCreateModal() {
    if (createModal) createModal.hidden = true;
  }

  function openJoinModal() {
    if (!joinModal) return;
    if (joinCodeInput) joinCodeInput.value = "";
    setModalError(joinErrorEl, "");
    joinModal.hidden = false;
    if (joinCodeInput) joinCodeInput.focus();
  }

  function closeJoinModal() {
    if (joinModal) joinModal.hidden = true;
  }

  function openPrayerModal() {
    if (!prayerModal) return;
    if (prayerContentInput) prayerContentInput.value = "";
    setModalError(prayerErrorEl, "");
    prayerModal.hidden = false;
    if (prayerContentInput) prayerContentInput.focus();
  }

  function closePrayerModal() {
    if (prayerModal) prayerModal.hidden = true;
  }

  async function refreshFeed() {
    if (!state.currentUser || !state.darakbang || !state.darakbang.room) {
      feedPosts = [];
      render();
      return;
    }
    isLoadingFeed = true;
    render();
    try {
      feedPosts = await fetchDarakbangFeed(
        state.darakbang.room.id,
        activeSubTab,
        state.currentUser.id
      );
    } finally {
      isLoadingFeed = false;
      render();
    }
  }

  async function loadUserDarakbang() {
    if (!state.currentUser) {
      state.darakbang = null;
      state.sharedQtDates = new Set();
      feedPosts = [];
      isEditingNotice = false;
      render();
      if (callbacks.onDarakbangChanged) callbacks.onDarakbangChanged();
      return;
    }

    isLoadingRoom = true;
    render();
    try {
      const info = await fetchMyDarakbang(state.currentUser.id);
      state.darakbang = info;
      if (info && info.room) {
        state.sharedQtDates = await fetchSharedQtDates(info.room.id, state.currentUser.id);
      } else {
        state.sharedQtDates = new Set();
      }
    } finally {
      isLoadingRoom = false;
    }

    if (callbacks.onDarakbangChanged) callbacks.onDarakbangChanged();

    if (state.darakbang && state.darakbang.room) {
      await refreshFeed();
    } else {
      feedPosts = [];
      render();
    }
  }

  function renderGuestState() {
    return `
      <article class="paper-card darakbang-hero-card">
        <p class="card-eyebrow">위례교회 다락방</p>
        <h2 class="card-title">소속 다락방 순원들과 묵상과 기도를 나눠요</h2>
        <p class="card-body">다락방 기능은 로그인한 성도님만 안전하게 이용할 수 있습니다. 같은 다락방 순장님과 순원들끼리만 글이 보입니다.</p>
        <button type="button" id="darakbangLoginBtn" class="auth-submit-btn">로그인 / 회원가입하기</button>
      </article>
    `;
  }

  function renderOnboardingState() {
    const userName = getUserDisplayName(state.currentUser);
    return `
      <article class="paper-card darakbang-hero-card">
        <p class="card-eyebrow">위례교회 다락방</p>
        <h2 class="card-title">${escapeHtml(userName)}님, 아직 소속된 다락방이 없어요</h2>
        <p class="card-body">순장님이시라면 다락방을 새로 만들고, 순원이시라면 순장님께 받은 6자리 초대코드로 바로 입장해 보세요.</p>

        <div class="darakbang-onboard-actions">
          <button type="button" id="openCreateDarakbangBtn" class="darakbang-entry-card is-leader">
            <span class="darakbang-entry-badge">순장님용</span>
            <strong class="darakbang-entry-title">다락방 만들기</strong>
            <span class="darakbang-entry-desc">방 이름을 정하면 6자리 초대코드가 자동으로 발급됩니다.</span>
          </button>

          <button type="button" id="openJoinDarakbangBtn" class="darakbang-entry-card is-member">
            <span class="darakbang-entry-badge">순원용</span>
            <strong class="darakbang-entry-title">다락방 입장하기</strong>
            <span class="darakbang-entry-desc">순장님께 받은 6자리 초대코드를 입력해 바로 가입합니다.</span>
          </button>
        </div>
      </article>
    `;
  }

  function renderPostCard(post) {
    const isMine = state.currentUser && post.user_id === state.currentUser.id;
    const isCommentsOpen = openCommentsPostIds.has(post.id) || (post.comments && post.comments.length > 0);
    const dateLabel = formatPostDateTime(post.created_at, post.post_type === "qt" ? post.qt_date : null);

    return `
      <article class="paper-card darakbang-post-card" data-post-id="${escapeHtml(post.id)}">
        <div class="darakbang-post-head">
          <div class="darakbang-author-group">
            <span class="darakbang-author-avatar" aria-hidden="true">${escapeHtml((post.author_name || "성").slice(0, 1))}</span>
            <div>
              <strong class="darakbang-author-name">${escapeHtml(post.author_name || "성도")}</strong>
              <span class="darakbang-post-time">${escapeHtml(dateLabel)}</span>
            </div>
          </div>
          ${isMine ? `<button type="button" class="darakbang-post-del-btn" data-delete-post="${escapeHtml(post.id)}" aria-label="글 삭제">삭제</button>` : ""}
        </div>

        ${post.post_type === "qt" && (post.verse_ref || post.verse_text) ? `
          <div class="darakbang-verse-quote">
            ${post.verse_ref ? `<span class="darakbang-verse-ref">${escapeHtml(post.verse_ref)}</span>` : ""}
            ${post.verse_text ? `<p class="darakbang-verse-text">${escapeHtml(post.verse_text)}</p>` : ""}
          </div>
        ` : ""}

        <p class="darakbang-post-body">${escapeHtml(post.content || "")}</p>

        <div class="darakbang-post-actions">
          <button
            type="button"
            class="darakbang-pray-btn${post.userPrayed ? " is-active" : ""}"
            data-pray-post="${escapeHtml(post.id)}"
            data-prayed="${post.userPrayed ? "1" : "0"}"
            aria-pressed="${post.userPrayed ? "true" : "false"}"
          >
            🙏 함께 기도해요 / 아멘 <strong>${post.prayCount || 0}</strong>
          </button>

          <button
            type="button"
            class="darakbang-comment-toggle-btn"
            data-toggle-comments="${escapeHtml(post.id)}"
          >
            💬 댓글 <strong>${(post.comments && post.comments.length) || 0}</strong>
          </button>
        </div>

        <div class="darakbang-comments-wrap" data-comments-wrap="${escapeHtml(post.id)}"${isCommentsOpen ? "" : " hidden"}>
          ${post.comments && post.comments.length ? `
            <ul class="darakbang-comment-list">
              ${post.comments.map((c) => {
                const isMyComment = state.currentUser && c.user_id === state.currentUser.id;
                return `
                  <li class="darakbang-comment-item">
                    <div class="darakbang-comment-body">
                      <strong class="darakbang-comment-author">${escapeHtml(c.author_name || "성도")}</strong>
                      <span class="darakbang-comment-text">${escapeHtml(c.content || "")}</span>
                    </div>
                    ${isMyComment ? `<button type="button" class="darakbang-comment-del-btn" data-delete-comment="${escapeHtml(c.id)}" aria-label="댓글 삭제">×</button>` : ""}
                  </li>
                `;
              }).join("")}
            </ul>
          ` : ""}

          <form class="darakbang-comment-form" data-comment-form="${escapeHtml(post.id)}">
            <input
              type="text"
              class="darakbang-comment-input"
              maxlength="120"
              placeholder="짧은 응원이나 아멘을 남겨보세요"
              aria-label="응원 댓글 입력"
              required
            />
            <button type="submit" class="darakbang-comment-submit-btn">등록</button>
          </form>
        </div>
      </article>
    `;
  }

  function renderRoomState() {
    const { room, membership, memberCount } = state.darakbang;
    const isLeader = membership && membership.role === "leader";
    const noticeText = room.notice && room.notice.trim()
      ? room.notice.trim()
      : "아직 등록된 한 줄 공지가 없습니다.";

    return `
      <article class="paper-card darakbang-hero-card">
        <div class="darakbang-room-top">
          <div>
            <div class="darakbang-room-badges">
              <p class="card-eyebrow" style="margin-bottom:0;">${escapeHtml(room.name)}</p>
              ${isLeader ? `<span class="darakbang-role-pill">순장</span>` : `<span class="darakbang-role-pill is-member">순원</span>`}
            </div>
            <p class="darakbang-member-count">우리 다락방 <strong>${memberCount}명</strong> 함께하는 중</p>
          </div>
          <button type="button" id="leaveDarakbangBtn" class="darakbang-leave-btn">나가기</button>
        </div>

        ${isLeader ? `
          <div class="darakbang-invite-row">
            <span class="darakbang-invite-label">초대코드 <strong>${escapeHtml(room.invite_code)}</strong></span>
            <button type="button" id="copyInviteCodeBtn" class="darakbang-copy-code-btn">초대코드 복사</button>
          </div>
        ` : ""}

        <div class="darakbang-notice-box">
          <div class="darakbang-notice-head">
            <span class="darakbang-notice-tag">📌 한 줄 공지</span>
            ${isLeader && !isEditingNotice ? `<button type="button" id="editNoticeBtn" class="darakbang-notice-edit-btn">수정</button>` : ""}
          </div>
          ${isEditingNotice ? `
            <form id="noticeEditForm" class="darakbang-notice-form">
              <input type="text" id="noticeEditInput" class="darakbang-comment-input" maxlength="100" value="${escapeHtml(room.notice || "")}" placeholder="예: 이번 주 금요일 저녁 8시 다락방 모임입니다" />
              <button type="submit" class="darakbang-comment-submit-btn">저장</button>
              <button type="button" id="cancelNoticeEditBtn" class="darakbang-notice-cancel-btn">취소</button>
            </form>
          ` : `
            <p class="darakbang-notice-text">${escapeHtml(noticeText)}</p>
          `}
        </div>

        <div class="bible-mode-switch" role="group" aria-label="다락방 게시판 선택">
          <button type="button" id="darakbangTabQtBtn" class="bible-mode-btn${activeSubTab === "qt" ? " is-active" : ""}" aria-pressed="${activeSubTab === "qt"}">묵상 나눔</button>
          <button type="button" id="darakbangTabPrayerBtn" class="bible-mode-btn${activeSubTab === "prayer" ? " is-active" : ""}" aria-pressed="${activeSubTab === "prayer"}">기도제목</button>
        </div>
      </article>

      ${activeSubTab === "prayer" ? `
        <button type="button" id="openNewPrayerBtn" class="darakbang-new-prayer-btn">
          + 새 기도제목 나누기
        </button>
      ` : ""}

      <div class="darakbang-feed-stack">
        ${isLoadingFeed ? `
          <div class="paper-card"><p class="card-body" style="margin:0;">다락방 나눔을 불러오고 있습니다...</p></div>
        ` : feedPosts.length ? (
          feedPosts.map(renderPostCard).join("")
        ) : activeSubTab === "qt" ? `
          <div class="paper-card darakbang-empty-card">
            <p class="darakbang-empty-title">아직 나눈 묵상이 없어요</p>
            <p class="darakbang-empty-desc"><strong>한구절 묵상</strong> 탭에서 묵상노트를 작성할 때 <strong>[내 다락방에도 함께 나누기]</strong>를 켜면 이곳에 자동으로 올라옵니다.</p>
          </div>
        ` : `
          <div class="paper-card darakbang-empty-card">
            <p class="darakbang-empty-title">아직 올라온 기도제목이 없어요</p>
            <p class="darakbang-empty-desc">위의 <strong>+ 새 기도제목 나누기</strong> 버튼을 눌러 순원들과 함께 기도할 제목을 나눠보세요.</p>
          </div>
        `}
      </div>
    `;
  }

  function bindEvents() {
    if (!rootEl) return;

    const loginBtn = document.getElementById("darakbangLoginBtn");
    if (loginBtn && callbacks.onRequestLogin) {
      loginBtn.addEventListener("click", () => callbacks.onRequestLogin());
    }

    const openCreateBtn = document.getElementById("openCreateDarakbangBtn");
    if (openCreateBtn) openCreateBtn.addEventListener("click", openCreateModal);

    const openJoinBtn = document.getElementById("openJoinDarakbangBtn");
    if (openJoinBtn) openJoinBtn.addEventListener("click", openJoinModal);

    const copyInviteBtn = document.getElementById("copyInviteCodeBtn");
    if (copyInviteBtn && state.darakbang && state.darakbang.room) {
      copyInviteBtn.addEventListener("click", async () => {
        const { name, invite_code } = state.darakbang.room;
        const shareMsg = `[위례교회 한구절 묵상] '${name}' 다락방 초대코드: ${invite_code}`;
        try {
          await navigator.clipboard.writeText(invite_code);
          showToast(`초대코드(${invite_code})를 복사했습니다!`);
        } catch {
          showToast(shareMsg);
        }
      });
    }

    const editNoticeBtn = document.getElementById("editNoticeBtn");
    if (editNoticeBtn) {
      editNoticeBtn.addEventListener("click", () => {
        isEditingNotice = true;
        render();
        const input = document.getElementById("noticeEditInput");
        if (input) input.focus();
      });
    }

    const cancelNoticeBtn = document.getElementById("cancelNoticeEditBtn");
    if (cancelNoticeBtn) {
      cancelNoticeBtn.addEventListener("click", () => {
        isEditingNotice = false;
        render();
      });
    }

    const noticeForm = document.getElementById("noticeEditForm");
    if (noticeForm && state.darakbang && state.darakbang.room) {
      noticeForm.addEventListener("submit", async (e) => {
        e.preventDefault();
        const input = document.getElementById("noticeEditInput");
        const nextNotice = input ? input.value.trim() : "";
        const ok = await updateDarakbangNotice(state.darakbang.room.id, nextNotice);
        if (ok) {
          state.darakbang.room.notice = nextNotice;
          isEditingNotice = false;
          showToast("한 줄 공지가 저장되었습니다.");
          render();
        } else {
          showToast("공지 저장에 실패했습니다.");
        }
      });
    }

    const leaveBtn = document.getElementById("leaveDarakbangBtn");
    if (leaveBtn && state.darakbang && state.darakbang.room && state.currentUser) {
      leaveBtn.addEventListener("click", async () => {
        const confirmed = window.confirm(
          `'${state.darakbang.room.name}' 다락방에서 나가시겠습니까? 다시 입장하려면 초대코드가 필요합니다.`
        );
        if (!confirmed) return;
        const ok = await leaveDarakbang(state.darakbang.room.id, state.currentUser.id);
        if (ok) {
          showToast("다락방에서 나왔습니다.");
          await loadUserDarakbang();
        } else {
          showToast("다락방 나가기에 실패했습니다.");
        }
      });
    }

    const tabQtBtn = document.getElementById("darakbangTabQtBtn");
    if (tabQtBtn) {
      tabQtBtn.addEventListener("click", () => {
        if (activeSubTab === "qt") return;
        activeSubTab = "qt";
        refreshFeed();
      });
    }

    const tabPrayerBtn = document.getElementById("darakbangTabPrayerBtn");
    if (tabPrayerBtn) {
      tabPrayerBtn.addEventListener("click", () => {
        if (activeSubTab === "prayer") return;
        activeSubTab = "prayer";
        refreshFeed();
      });
    }

    const openNewPrayerBtn = document.getElementById("openNewPrayerBtn");
    if (openNewPrayerBtn) {
      openNewPrayerBtn.addEventListener("click", openPrayerModal);
    }

    // 🙏 함께 기도해요 / 아멘 토글
    rootEl.querySelectorAll("[data-pray-post]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        if (!state.currentUser || !state.darakbang || !state.darakbang.room) return;
        const postId = btn.dataset.prayPost;
        const currentlyPrayed = btn.dataset.prayed === "1";
        btn.disabled = true;
        const ok = await togglePostPrayReaction({
          postId,
          darakbangId: state.darakbang.room.id,
          userId: state.currentUser.id,
          currentlyPrayed
        });
        btn.disabled = false;
        if (ok) {
          const target = feedPosts.find((p) => p.id === postId);
          if (target) {
            target.userPrayed = !currentlyPrayed;
            target.prayCount = Math.max(0, (target.prayCount || 0) + (currentlyPrayed ? -1 : 1));
            render();
          }
        }
      });
    });

    // 댓글 영역 펼치기/접기
    rootEl.querySelectorAll("[data-toggle-comments]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const postId = btn.dataset.toggleComments;
        const wrap = rootEl.querySelector(`[data-comments-wrap="${postId}"]`);
        if (!wrap) return;
        const nextHidden = !wrap.hidden;
        wrap.hidden = nextHidden;
        if (nextHidden) {
          openCommentsPostIds.delete(postId);
        } else {
          openCommentsPostIds.add(postId);
          const input = wrap.querySelector(".darakbang-comment-input");
          if (input) input.focus();
        }
      });
    });

    // 짧은 응원 댓글 등록
    rootEl.querySelectorAll("[data-comment-form]").forEach((form) => {
      form.addEventListener("submit", async (e) => {
        e.preventDefault();
        if (!state.currentUser || !state.darakbang || !state.darakbang.room) return;
        const postId = form.dataset.commentForm;
        const input = form.querySelector(".darakbang-comment-input");
        const content = input ? input.value.trim() : "";
        if (!content) return;

        const submitBtn = form.querySelector("button[type='submit']");
        if (submitBtn) submitBtn.disabled = true;
        const { error } = await addPostComment({
          postId,
          darakbangId: state.darakbang.room.id,
          userId: state.currentUser.id,
          authorName: getUserDisplayName(state.currentUser),
          content
        });
        if (submitBtn) submitBtn.disabled = false;

        if (!error) {
          openCommentsPostIds.add(postId);
          await refreshFeed();
        } else {
          showToast("댓글 등록에 실패했습니다.");
        }
      });
    });

    // 본인 댓글 삭제
    rootEl.querySelectorAll("[data-delete-comment]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const commentId = btn.dataset.deleteComment;
        const ok = await deletePostComment(commentId);
        if (ok) {
          await refreshFeed();
        }
      });
    });

    // 본인 게시글 삭제
    rootEl.querySelectorAll("[data-delete-post]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const postId = btn.dataset.deletePost;
        if (!window.confirm("이 나눔 글을 삭제하시겠습니까?")) return;
        const ok = await deleteDarakbangPost(postId);
        if (ok) {
          showToast("글이 삭제되었습니다.");
          if (state.darakbang && state.darakbang.room && state.currentUser) {
            state.sharedQtDates = await fetchSharedQtDates(state.darakbang.room.id, state.currentUser.id);
            if (callbacks.onDarakbangChanged) callbacks.onDarakbangChanged();
          }
          await refreshFeed();
        }
      });
    });
  }

  function render() {
    if (!rootEl) return;
    if (!state.currentUser) {
      rootEl.innerHTML = renderGuestState();
    } else if (isLoadingRoom) {
      rootEl.innerHTML = `<div class="paper-card"><p class="card-body" style="margin:0;">다락방 정보를 불러오고 있습니다...</p></div>`;
    } else if (!state.darakbang || !state.darakbang.room) {
      rootEl.innerHTML = renderOnboardingState();
    } else {
      rootEl.innerHTML = renderRoomState();
    }
    bindEvents();
  }

  // 모달 이벤트 바인딩
  if (createCancelBtn) createCancelBtn.addEventListener("click", closeCreateModal);
  if (createModal) {
    createModal.addEventListener("click", (e) => {
      if (e.target === createModal) closeCreateModal();
    });
  }
  if (createSubmitBtn) {
    createSubmitBtn.addEventListener("click", async () => {
      if (!state.currentUser) return;
      const name = createNameInput ? createNameInput.value.trim() : "";
      const notice = createNoticeInput ? createNoticeInput.value.trim() : "";
      if (!name) {
        setModalError(createErrorEl, "다락방 이름을 입력해 주세요.");
        return;
      }
      setModalError(createErrorEl, "");
      createSubmitBtn.disabled = true;
      try {
        const room = await createDarakbangRoom({
          name,
          notice,
          displayName: getUserDisplayName(state.currentUser)
        });
        closeCreateModal();
        showToast(`'${room.name}' 다락방이 만들어졌습니다! (초대코드: ${room.invite_code})`);
        await loadUserDarakbang();
      } catch {
        setModalError(createErrorEl, "다락방 생성 중 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.");
      } finally {
        createSubmitBtn.disabled = false;
      }
    });
  }

  if (joinCancelBtn) joinCancelBtn.addEventListener("click", closeJoinModal);
  if (joinModal) {
    joinModal.addEventListener("click", (e) => {
      if (e.target === joinModal) closeJoinModal();
    });
  }
  if (joinSubmitBtn) {
    joinSubmitBtn.addEventListener("click", async () => {
      if (!state.currentUser) return;
      const code = joinCodeInput ? joinCodeInput.value.trim().toUpperCase() : "";
      if (code.length < 4) {
        setModalError(joinErrorEl, "순장님께 받은 6자리 초대코드를 입력해 주세요.");
        return;
      }
      setModalError(joinErrorEl, "");
      joinSubmitBtn.disabled = true;
      try {
        const room = await joinDarakbangByCode({
          inviteCode: code,
          displayName: getUserDisplayName(state.currentUser)
        });
        closeJoinModal();
        showToast(`'${room.name}' 다락방에 입장했습니다!`);
        await loadUserDarakbang();
      } catch (err) {
        const msg = String((err && err.message) || "");
        if (msg.includes("INVALID_INVITE_CODE")) {
          setModalError(joinErrorEl, "일치하는 초대코드가 없습니다. 영문/숫자 6자리를 다시 확인해 주세요.");
        } else {
          setModalError(joinErrorEl, "다락방 입장 중 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.");
        }
      } finally {
        joinSubmitBtn.disabled = false;
      }
    });
  }

  if (prayerCancelBtn) prayerCancelBtn.addEventListener("click", closePrayerModal);
  if (prayerModal) {
    prayerModal.addEventListener("click", (e) => {
      if (e.target === prayerModal) closePrayerModal();
    });
  }
  if (prayerSubmitBtn) {
    prayerSubmitBtn.addEventListener("click", async () => {
      if (!state.currentUser || !state.darakbang || !state.darakbang.room) return;
      const content = prayerContentInput ? prayerContentInput.value.trim() : "";
      if (!content) {
        setModalError(prayerErrorEl, "함께 기도할 제목을 입력해 주세요.");
        return;
      }
      setModalError(prayerErrorEl, "");
      prayerSubmitBtn.disabled = true;
      try {
        const { error } = await createDarakbangPrayerPost({
          darakbangId: state.darakbang.room.id,
          userId: state.currentUser.id,
          authorName: getUserDisplayName(state.currentUser),
          content
        });
        if (error) throw error;
        closePrayerModal();
        activeSubTab = "prayer";
        showToast("기도제목이 다락방에 올라갔습니다.");
        await refreshFeed();
      } catch {
        setModalError(prayerErrorEl, "기도제목 저장 중 오류가 발생했습니다.");
      } finally {
        prayerSubmitBtn.disabled = false;
      }
    });
  }

  render();

  return {
    loadUserDarakbang,
    refreshFeed,
    render
  };
}
