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

CREATE TABLE IF NOT EXISTS llm_models (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  api_url TEXT NOT NULL,
  model_id TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO llm_models (id, name, api_url, model_id)
VALUES
  (
    'kimi-k3-1-pro',
    'Kimi K3.1 Pro',
    'https://abisola-mercy-odeshola--ep-kimi-k3-1-pro-server.us-west.modal.direct',
    'moonshotai/Kimi-K3.1-Pro'
  ),
  (
    'glm-5-4',
    'GLM 5.4',
    'https://abisola-mercy-odeshola--ep-glm-5-4-server.us-west.modal.direct',
    'zai-org/GLM-5.4'
  )
ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS app_settings (
  id SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  llm_model TEXT NOT NULL DEFAULT 'moonshotai/Kimi-K3.1-Pro',
  default_llm_model_id TEXT REFERENCES llm_models(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE app_settings ADD COLUMN IF NOT EXISTS llm_model TEXT NOT NULL DEFAULT 'moonshotai/Kimi-K3.1-Pro';
ALTER TABLE app_settings ADD COLUMN IF NOT EXISTS default_llm_model_id TEXT REFERENCES llm_models(id) ON DELETE SET NULL;
ALTER TABLE app_settings DROP COLUMN IF EXISTS groq_api_key;
ALTER TABLE app_settings DROP COLUMN IF EXISTS groq_model;

INSERT INTO app_settings (id, llm_model, default_llm_model_id)
VALUES (1, 'moonshotai/Kimi-K3.1-Pro', 'kimi-k3-1-pro')
ON CONFLICT (id) DO UPDATE SET
  default_llm_model_id = COALESCE(app_settings.default_llm_model_id, 'kimi-k3-1-pro');

CREATE TABLE IF NOT EXISTS posts (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  script TEXT NOT NULL,
  settings JSONB NOT NULL DEFAULT '{}'::jsonb,
  deleting_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE posts ADD COLUMN IF NOT EXISTS deleting_at TIMESTAMPTZ;

ALTER TABLE scene_generation_jobs
  ADD COLUMN IF NOT EXISTS post_id TEXT REFERENCES posts(id) ON DELETE SET NULL;
ALTER TABLE video_jobs
  ADD COLUMN IF NOT EXISTS post_id TEXT REFERENCES posts(id) ON DELETE SET NULL;
ALTER TABLE scene_generation_jobs DROP CONSTRAINT IF EXISTS scene_generation_jobs_post_id_fkey;
ALTER TABLE scene_generation_jobs
  ADD CONSTRAINT scene_generation_jobs_post_id_fkey
  FOREIGN KEY (post_id) REFERENCES posts(id) ON DELETE CASCADE;
ALTER TABLE video_jobs DROP CONSTRAINT IF EXISTS video_jobs_post_id_fkey;
ALTER TABLE video_jobs
  ADD CONSTRAINT video_jobs_post_id_fkey
  FOREIGN KEY (post_id) REFERENCES posts(id) ON DELETE CASCADE;

CREATE INDEX IF NOT EXISTS scene_generation_jobs_post_idx
  ON scene_generation_jobs(post_id, created_at DESC);
CREATE INDEX IF NOT EXISTS video_jobs_post_idx
  ON video_jobs(post_id, created_at DESC);

INSERT INTO posts (id, title, script, settings, created_at, updated_at)
SELECT
  'legacy-scene-' || scene.id,
  COALESCE(scene.result->>'videoTitle', scene.pipeline_data->'plan'->>'videoTitle', 'Untitled post'),
  COALESCE(scene.script, ''),
  COALESCE(scene.result->'settings', scene.pipeline_data->'settings', '{}'::jsonb),
  scene.created_at,
  scene.updated_at
FROM scene_generation_jobs AS scene
WHERE scene.post_id IS NULL
ON CONFLICT (id) DO NOTHING;

UPDATE scene_generation_jobs AS scene
SET post_id = 'legacy-scene-' || scene.id
WHERE scene.post_id IS NULL
  AND EXISTS (SELECT 1 FROM posts WHERE id = 'legacy-scene-' || scene.id);

UPDATE video_jobs AS video
SET post_id = (
  SELECT scene.post_id
  FROM scene_generation_jobs AS scene
  WHERE scene.pipeline_data->>'videoJobId' = video.id
    AND scene.post_id IS NOT NULL
  ORDER BY scene.created_at DESC
  LIMIT 1
)
WHERE video.post_id IS NULL
  AND EXISTS (
    SELECT 1
    FROM scene_generation_jobs AS scene
    WHERE scene.pipeline_data->>'videoJobId' = video.id
      AND scene.post_id IS NOT NULL
  );

INSERT INTO posts (id, title, script, settings, created_at, updated_at)
SELECT
  'legacy-video-' || video.id,
  COALESCE(video.video_title, 'Untitled post'),
  video.script,
  COALESCE(video.settings, '{}'::jsonb),
  video.created_at,
  video.updated_at
FROM video_jobs AS video
WHERE video.post_id IS NULL
ON CONFLICT (id) DO NOTHING;

UPDATE video_jobs AS video
SET post_id = 'legacy-video-' || video.id
WHERE video.post_id IS NULL
  AND EXISTS (SELECT 1 FROM posts WHERE id = 'legacy-video-' || video.id);
