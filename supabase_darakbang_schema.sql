-- ============================================================================
-- 위례교회 한구절 묵상 앱 - 다락방(소그룹 나눔) 테이블 & 철통 보안(RLS) SQL
-- ============================================================================

-- 1. 다락방 방 정보 테이블 (darakbangs)
CREATE TABLE IF NOT EXISTS public.darakbangs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  invite_code TEXT NOT NULL UNIQUE,
  notice TEXT NOT NULL DEFAULT '',
  leader_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. 다락방 소속 멤버 테이블 (darakbang_members)
CREATE TABLE IF NOT EXISTS public.darakbang_members (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  darakbang_id UUID NOT NULL REFERENCES public.darakbangs(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  display_name TEXT NOT NULL DEFAULT '성도',
  role TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('leader', 'member')),
  joined_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT darakbang_members_unique UNIQUE (darakbang_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_darakbang_members_user
  ON public.darakbang_members (user_id);

CREATE INDEX IF NOT EXISTS idx_darakbang_members_room
  ON public.darakbang_members (darakbang_id);

-- 3. 다락방 묵상 나눔 / 기도제목 게시글 테이블 (darakbang_posts)
CREATE TABLE IF NOT EXISTS public.darakbang_posts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  darakbang_id UUID NOT NULL REFERENCES public.darakbangs(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  author_name TEXT NOT NULL DEFAULT '성도',
  post_type TEXT NOT NULL CHECK (post_type IN ('qt', 'prayer')),
  qt_date DATE,
  verse_ref TEXT NOT NULL DEFAULT '',
  verse_text TEXT NOT NULL DEFAULT '',
  content TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_darakbang_posts_qt_unique
  ON public.darakbang_posts (darakbang_id, user_id, qt_date)
  WHERE post_type = 'qt' AND qt_date IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_darakbang_posts_feed
  ON public.darakbang_posts (darakbang_id, post_type, created_at DESC);

-- 4. 함께 기도해요 / 아멘 반응 테이블 (post_reactions)
CREATE TABLE IF NOT EXISTS public.post_reactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  post_id UUID NOT NULL REFERENCES public.darakbang_posts(id) ON DELETE CASCADE,
  darakbang_id UUID NOT NULL REFERENCES public.darakbangs(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  reaction_type TEXT NOT NULL DEFAULT 'pray',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT post_reactions_unique UNIQUE (post_id, user_id, reaction_type)
);

CREATE INDEX IF NOT EXISTS idx_post_reactions_post
  ON public.post_reactions (post_id);

CREATE INDEX IF NOT EXISTS idx_post_reactions_room
  ON public.post_reactions (darakbang_id);

-- 5. 짧은 응원 댓글 테이블 (post_comments)
CREATE TABLE IF NOT EXISTS public.post_comments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  post_id UUID NOT NULL REFERENCES public.darakbang_posts(id) ON DELETE CASCADE,
  darakbang_id UUID NOT NULL REFERENCES public.darakbangs(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  author_name TEXT NOT NULL DEFAULT '성도',
  content TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_post_comments_post
  ON public.post_comments (post_id, created_at ASC);

-- 6. RLS 무한 재귀 방지를 위한 소속 확인 보안 함수
CREATE OR REPLACE FUNCTION public.is_darakbang_member(target_darakbang_id UUID)
RETURNS BOOLEAN
LANGUAGE SQL
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.darakbang_members
    WHERE darakbang_id = target_darakbang_id
      AND user_id = auth.uid()
  );
$$;

REVOKE ALL ON FUNCTION public.is_darakbang_member(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_darakbang_member(UUID) TO authenticated;

-- 7. 순장용 다락방 생성 RPC (6자리 초대코드 자동 생성 + 순장 자동 등록)
CREATE OR REPLACE FUNCTION public.create_darakbang_room(
  p_name TEXT,
  p_notice TEXT DEFAULT '',
  p_display_name TEXT DEFAULT '순장'
)
RETURNS TABLE (
  id UUID,
  name TEXT,
  invite_code TEXT,
  notice TEXT,
  leader_id UUID
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_name TEXT := trim(COALESCE(p_name, ''));
  v_notice TEXT := trim(COALESCE(p_notice, ''));
  v_display TEXT := COALESCE(NULLIF(trim(p_display_name), ''), '순장');
  v_chars TEXT := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  v_code TEXT;
  v_room_id UUID;
  v_try INT := 0;
  v_i INT;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'AUTH_REQUIRED';
  END IF;
  IF char_length(v_name) < 1 THEN
    RAISE EXCEPTION 'INVALID_ROOM_NAME';
  END IF;

  LOOP
    v_try := v_try + 1;
    v_code := '';
    FOR v_i IN 1..6 LOOP
      v_code := v_code || substr(v_chars, 1 + floor(random() * length(v_chars))::int, 1);
    END LOOP;
    EXIT WHEN NOT EXISTS (SELECT 1 FROM public.darakbangs d WHERE d.invite_code = v_code);
    IF v_try > 20 THEN
      RAISE EXCEPTION 'CODE_GENERATION_FAILED';
    END IF;
  END LOOP;

  INSERT INTO public.darakbangs (name, invite_code, notice, leader_id)
  VALUES (v_name, v_code, v_notice, v_uid)
  RETURNING darakbangs.id INTO v_room_id;

  INSERT INTO public.darakbang_members (darakbang_id, user_id, display_name, role)
  VALUES (v_room_id, v_uid, v_display, 'leader')
  ON CONFLICT (darakbang_id, user_id) DO NOTHING;

  RETURN QUERY
  SELECT d.id, d.name, d.invite_code, d.notice, d.leader_id
  FROM public.darakbangs d
  WHERE d.id = v_room_id;
END;
$$;

REVOKE ALL ON FUNCTION public.create_darakbang_room(TEXT, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.create_darakbang_room(TEXT, TEXT, TEXT) TO authenticated;

-- 8. 순원용 6자리 초대코드 입장 RPC (비회원에게 방 목록을 노출하지 않고 안전하게 가입)
CREATE OR REPLACE FUNCTION public.join_darakbang_by_code(
  p_invite_code TEXT,
  p_display_name TEXT DEFAULT '성도'
)
RETURNS TABLE (
  id UUID,
  name TEXT,
  invite_code TEXT,
  notice TEXT,
  leader_id UUID
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_code TEXT := upper(trim(COALESCE(p_invite_code, '')));
  v_display TEXT := COALESCE(NULLIF(trim(p_display_name), ''), '성도');
  v_room_id UUID;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'AUTH_REQUIRED';
  END IF;
  IF char_length(v_code) < 4 THEN
    RAISE EXCEPTION 'INVALID_INVITE_CODE';
  END IF;

  SELECT d.id INTO v_room_id
  FROM public.darakbangs d
  WHERE d.invite_code = v_code
  LIMIT 1;

  IF v_room_id IS NULL THEN
    RAISE EXCEPTION 'INVALID_INVITE_CODE';
  END IF;

  INSERT INTO public.darakbang_members (darakbang_id, user_id, display_name, role)
  VALUES (v_room_id, v_uid, v_display, 'member')
  ON CONFLICT (darakbang_id, user_id) DO NOTHING;

  RETURN QUERY
  SELECT d.id, d.name, d.invite_code, d.notice, d.leader_id
  FROM public.darakbangs d
  WHERE d.id = v_room_id;
END;
$$;

REVOKE ALL ON FUNCTION public.join_darakbang_by_code(TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.join_darakbang_by_code(TEXT, TEXT) TO authenticated;

-- 9. Row Level Security (RLS) 활성화
ALTER TABLE public.darakbangs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.darakbang_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.darakbang_posts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.post_reactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.post_comments ENABLE ROW LEVEL SECURITY;

-- darakbangs 정책: 소속 멤버만 조회, 순장만 공지 수정/방 삭제
DROP POLICY IF EXISTS "darakbangs_select_member" ON public.darakbangs;
DROP POLICY IF EXISTS "darakbangs_update_leader" ON public.darakbangs;
DROP POLICY IF EXISTS "darakbangs_delete_leader" ON public.darakbangs;

CREATE POLICY "darakbangs_select_member"
  ON public.darakbangs FOR SELECT
  TO authenticated
  USING (public.is_darakbang_member(id));

CREATE POLICY "darakbangs_update_leader"
  ON public.darakbangs FOR UPDATE
  TO authenticated
  USING (auth.uid() = leader_id)
  WITH CHECK (auth.uid() = leader_id);

CREATE POLICY "darakbangs_delete_leader"
  ON public.darakbangs FOR DELETE
  TO authenticated
  USING (auth.uid() = leader_id);

-- darakbang_members 정책: 같은 다락방 멤버만 조회, 본인만 나가기
DROP POLICY IF EXISTS "darakbang_members_select_same_room" ON public.darakbang_members;
DROP POLICY IF EXISTS "darakbang_members_delete_self" ON public.darakbang_members;

CREATE POLICY "darakbang_members_select_same_room"
  ON public.darakbang_members FOR SELECT
  TO authenticated
  USING (public.is_darakbang_member(darakbang_id));

CREATE POLICY "darakbang_members_delete_self"
  ON public.darakbang_members FOR DELETE
  TO authenticated
  USING (auth.uid() = user_id);

-- darakbang_posts 정책: 해당 다락방 멤버만 조회·작성, 본인 글만 수정·삭제
DROP POLICY IF EXISTS "darakbang_posts_select_member" ON public.darakbang_posts;
DROP POLICY IF EXISTS "darakbang_posts_insert_member" ON public.darakbang_posts;
DROP POLICY IF EXISTS "darakbang_posts_update_own" ON public.darakbang_posts;
DROP POLICY IF EXISTS "darakbang_posts_delete_own" ON public.darakbang_posts;

CREATE POLICY "darakbang_posts_select_member"
  ON public.darakbang_posts FOR SELECT
  TO authenticated
  USING (public.is_darakbang_member(darakbang_id));

CREATE POLICY "darakbang_posts_insert_member"
  ON public.darakbang_posts FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() = user_id AND public.is_darakbang_member(darakbang_id));

CREATE POLICY "darakbang_posts_update_own"
  ON public.darakbang_posts FOR UPDATE
  TO authenticated
  USING (auth.uid() = user_id AND public.is_darakbang_member(darakbang_id))
  WITH CHECK (auth.uid() = user_id AND public.is_darakbang_member(darakbang_id));

CREATE POLICY "darakbang_posts_delete_own"
  ON public.darakbang_posts FOR DELETE
  TO authenticated
  USING (auth.uid() = user_id AND public.is_darakbang_member(darakbang_id));

-- post_reactions 정책: 해당 다락방 멤버만 조회·작성, 본인 반응만 취소
DROP POLICY IF EXISTS "post_reactions_select_member" ON public.post_reactions;
DROP POLICY IF EXISTS "post_reactions_insert_member" ON public.post_reactions;
DROP POLICY IF EXISTS "post_reactions_delete_own" ON public.post_reactions;

CREATE POLICY "post_reactions_select_member"
  ON public.post_reactions FOR SELECT
  TO authenticated
  USING (public.is_darakbang_member(darakbang_id));

CREATE POLICY "post_reactions_insert_member"
  ON public.post_reactions FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() = user_id AND public.is_darakbang_member(darakbang_id));

CREATE POLICY "post_reactions_delete_own"
  ON public.post_reactions FOR DELETE
  TO authenticated
  USING (auth.uid() = user_id AND public.is_darakbang_member(darakbang_id));

-- post_comments 정책: 해당 다락방 멤버만 조회·작성, 본인 댓글만 삭제
DROP POLICY IF EXISTS "post_comments_select_member" ON public.post_comments;
DROP POLICY IF EXISTS "post_comments_insert_member" ON public.post_comments;
DROP POLICY IF EXISTS "post_comments_delete_own" ON public.post_comments;

CREATE POLICY "post_comments_select_member"
  ON public.post_comments FOR SELECT
  TO authenticated
  USING (public.is_darakbang_member(darakbang_id));

CREATE POLICY "post_comments_insert_member"
  ON public.post_comments FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() = user_id AND public.is_darakbang_member(darakbang_id));

CREATE POLICY "post_comments_delete_own"
  ON public.post_comments FOR DELETE
  TO authenticated
  USING (auth.uid() = user_id AND public.is_darakbang_member(darakbang_id));

-- 10. authenticated 역할에 테이블 접근 권한 부여 (실제 행 접근은 위 RLS 정책으로 통제됨)
GRANT USAGE ON SCHEMA public TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
  public.qt_records,
  public.bible_reading_logs,
  public.custom_reading_plans,
  public.darakbangs,
  public.darakbang_members,
  public.darakbang_posts,
  public.post_reactions,
  public.post_comments
TO authenticated;
