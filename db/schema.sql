CREATE TABLE IF NOT EXISTS video_jobs (
  id TEXT PRIMARY KEY,
  status TEXT NOT NULL DEFAULT 'queued',
  stage TEXT NOT NULL DEFAULT 'queued',
  progress JSONB NOT NULL DEFAULT '{}'::jsonb,
  video_title TEXT,
  script TEXT NOT NULL,
  settings JSONB NOT NULL,
  scenes JSONB NOT NULL,
  result JSONB,
  error TEXT,
  trigger_run_id TEXT,
  modal_call_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS video_jobs_created_at_idx ON video_jobs(created_at DESC);
ALTER TABLE video_jobs ADD COLUMN IF NOT EXISTS modal_call_id TEXT;
CREATE TABLE IF NOT EXISTS scene_generation_jobs (
  id TEXT PRIMARY KEY,
  status TEXT NOT NULL DEFAULT 'queued',
  stage TEXT NOT NULL DEFAULT 'queued',
  result JSONB,
  error TEXT,
  trigger_run_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS scene_generation_jobs_created_at_idx ON scene_generation_jobs(created_at DESC);

CREATE TABLE IF NOT EXISTS video_job_assets (
  id BIGSERIAL PRIMARY KEY,
  job_id TEXT NOT NULL REFERENCES video_jobs(id) ON DELETE CASCADE,
  scene_id TEXT,
  asset_type TEXT NOT NULL,
  url TEXT,
  storage_key TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS video_job_assets_job_idx ON video_job_assets(job_id);
