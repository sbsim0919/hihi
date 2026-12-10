-- ============================================================================
-- 위례교회 한구절 묵상 & 365 성경통독 앱 - Supabase 테이블 및 개인별 보안(RLS) SQL
-- Supabase 대시보드 > SQL Editor에 전체 복사 후 [Run] 버튼을 눌러 실행해 주세요.
-- ============================================================================

-- 1. 묵상 기록 테이블 (qt_records)
CREATE TABLE IF NOT EXISTS public.qt_records (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  qt_date DATE NOT NULL,
  verse_text TEXT DEFAULT '',
  reflection_text TEXT DEFAULT '',
  prayer_text TEXT DEFAULT '',
  copy_done BOOLEAN NOT NULL DEFAULT FALSE,
  blanks_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  is_completed BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT qt_records_user_date_unique UNIQUE (user_id, qt_date)
);

CREATE INDEX IF NOT EXISTS idx_qt_records_user_date
  ON public.qt_records (user_id, qt_date DESC);

-- 2. 성경 읽기표 체크 테이블 (bible_reading_logs)
CREATE TABLE IF NOT EXISTS public.bible_reading_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  plan_id TEXT NOT NULL DEFAULT 'default-365',
  day_num INTEGER NOT NULL,
  book_name TEXT NOT NULL DEFAULT '',
  chapter INTEGER NOT NULL DEFAULT 1,
  is_completed BOOLEAN NOT NULL DEFAULT TRUE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT bible_reading_logs_user_plan_day_unique UNIQUE (user_id, plan_id, day_num)
);

CREATE INDEX IF NOT EXISTS idx_bible_reading_logs_user_plan
  ON public.bible_reading_logs (user_id, plan_id);

-- 3. 나만의 맞춤형 성경통독표 테이블 (custom_reading_plans)
CREATE TABLE IF NOT EXISTS public.custom_reading_plans (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  plan_id TEXT NOT NULL,
  title TEXT NOT NULL,
  scope TEXT NOT NULL DEFAULT 'all',
  total_days INTEGER NOT NULL DEFAULT 90,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT custom_reading_plans_user_plan_unique UNIQUE (user_id, plan_id)
);

-- 4. Row Level Security (RLS) 활성화: 로그인한 본인만 자신의 기록에 접근 가능
ALTER TABLE public.qt_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bible_reading_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.custom_reading_plans ENABLE ROW LEVEL SECURITY;

-- 기존 정책이 있을 경우 안전하게 재생성
DROP POLICY IF EXISTS "qt_records_select_own" ON public.qt_records;
DROP POLICY IF EXISTS "qt_records_insert_own" ON public.qt_records;
DROP POLICY IF EXISTS "qt_records_update_own" ON public.qt_records;
DROP POLICY IF EXISTS "qt_records_delete_own" ON public.qt_records;

CREATE POLICY "qt_records_select_own"
  ON public.qt_records FOR SELECT
  USING (auth.uid() = user_id);

CREATE POLICY "qt_records_insert_own"
  ON public.qt_records FOR INSERT
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "qt_records_update_own"
  ON public.qt_records FOR UPDATE
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "qt_records_delete_own"
  ON public.qt_records FOR DELETE
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "bible_reading_logs_select_own" ON public.bible_reading_logs;
DROP POLICY IF EXISTS "bible_reading_logs_insert_own" ON public.bible_reading_logs;
DROP POLICY IF EXISTS "bible_reading_logs_update_own" ON public.bible_reading_logs;
DROP POLICY IF EXISTS "bible_reading_logs_delete_own" ON public.bible_reading_logs;

CREATE POLICY "bible_reading_logs_select_own"
  ON public.bible_reading_logs FOR SELECT
  USING (auth.uid() = user_id);

CREATE POLICY "bible_reading_logs_insert_own"
  ON public.bible_reading_logs FOR INSERT
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "bible_reading_logs_update_own"
  ON public.bible_reading_logs FOR UPDATE
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "bible_reading_logs_delete_own"
  ON public.bible_reading_logs FOR DELETE
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "custom_reading_plans_select_own" ON public.custom_reading_plans;
DROP POLICY IF EXISTS "custom_reading_plans_insert_own" ON public.custom_reading_plans;
DROP POLICY IF EXISTS "custom_reading_plans_update_own" ON public.custom_reading_plans;
DROP POLICY IF EXISTS "custom_reading_plans_delete_own" ON public.custom_reading_plans;

CREATE POLICY "custom_reading_plans_select_own"
  ON public.custom_reading_plans FOR SELECT
  USING (auth.uid() = user_id);

CREATE POLICY "custom_reading_plans_insert_own"
  ON public.custom_reading_plans FOR INSERT
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "custom_reading_plans_update_own"
  ON public.custom_reading_plans FOR UPDATE
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "custom_reading_plans_delete_own"
  ON public.custom_reading_plans FOR DELETE
  USING (auth.uid() = user_id);
