CREATE TABLE IF NOT EXISTS video_jobs (
  id TEXT PRIMARY KEY,
  status TEXT NOT NULL DEFAULT 'queued',
  stage TEXT NOT NULL DEFAULT 'queued',
  progress JSONB NOT NULL DEFAULT '{}'::jsonb,
  pipeline JSONB NOT NULL DEFAULT '{}'::jsonb,
  video_title TEXT,
  script TEXT NOT NULL,
  settings JSONB NOT NULL,
  scenes JSONB NOT NULL,
  result JSONB,
  error TEXT,
  workflow_id TEXT,
  modal_call_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE video_jobs ADD COLUMN IF NOT EXISTS pipeline JSONB NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE video_jobs ADD COLUMN IF NOT EXISTS workflow_id TEXT;
ALTER TABLE video_jobs ADD COLUMN IF NOT EXISTS modal_call_id TEXT;
CREATE INDEX IF NOT EXISTS video_jobs_created_at_idx ON video_jobs(created_at DESC);

CREATE TABLE IF NOT EXISTS scene_generation_jobs (
  id TEXT PRIMARY KEY,
  status TEXT NOT NULL DEFAULT 'queued',
  stage TEXT NOT NULL DEFAULT 'queued',
  result JSONB,
  script TEXT,
  pipeline JSONB NOT NULL DEFAULT '{}'::jsonb,
  pipeline_data JSONB NOT NULL DEFAULT '{}'::jsonb,
  error TEXT,
  workflow_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE scene_generation_jobs ADD COLUMN IF NOT EXISTS script TEXT;
ALTER TABLE scene_generation_jobs ADD COLUMN IF NOT EXISTS pipeline JSONB NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE scene_generation_jobs ADD COLUMN IF NOT EXISTS pipeline_data JSONB NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE scene_generation_jobs ADD COLUMN IF NOT EXISTS workflow_id TEXT;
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

CREATE TABLE IF NOT EXISTS app_settings (
  id SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  groq_api_key TEXT NOT NULL DEFAULT '',
  groq_model TEXT NOT NULL DEFAULT 'llama-3.3-70b-versatile',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
