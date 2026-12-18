-- WE례교회 성경읽기 참여 및 일일 체크 현황 테이블
CREATE TABLE IF NOT EXISTS public.werye_program_progress (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  program_id TEXT NOT NULL,
  is_joined BOOLEAN NOT NULL DEFAULT FALSE,
  checked_dates JSONB NOT NULL DEFAULT '[]'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT werye_program_progress_user_prog_unique UNIQUE (user_id, program_id)
);

CREATE INDEX IF NOT EXISTS idx_werye_program_progress_user_id
  ON public.werye_program_progress (user_id);

ALTER TABLE public.werye_program_progress ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "werye_progress_select_own" ON public.werye_program_progress;
CREATE POLICY "werye_progress_select_own"
  ON public.werye_program_progress
  FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "werye_progress_insert_own" ON public.werye_program_progress;
CREATE POLICY "werye_progress_insert_own"
  ON public.werye_program_progress
  FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "werye_progress_update_own" ON public.werye_program_progress;
CREATE POLICY "werye_progress_update_own"
  ON public.werye_program_progress
  FOR UPDATE
  TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "werye_progress_delete_own" ON public.werye_program_progress;
CREATE POLICY "werye_progress_delete_own"
  ON public.werye_program_progress
  FOR DELETE
  TO authenticated
  USING (auth.uid() = user_id);

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.werye_program_progress TO authenticated;
