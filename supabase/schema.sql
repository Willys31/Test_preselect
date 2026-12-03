-- Schéma de la base PostgreSQL (Supabase) du test de présélection.
-- L'application le crée automatiquement au premier démarrage ; ce fichier sert
-- à le créer à la main depuis l'éditeur SQL de Supabase si besoin.

CREATE TABLE IF NOT EXISTS candidates (
  id           TEXT PRIMARY KEY,
  token        TEXT NOT NULL UNIQUE,
  email        TEXT,
  batch        TEXT,
  name         TEXT,
  phone        TEXT UNIQUE,
  device_id    TEXT,
  created_at   TIMESTAMPTZ NOT NULL,
  started_at   TIMESTAMPTZ,
  submitted_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS submissions (
  id             TEXT PRIMARY KEY,
  candidate_id   TEXT NOT NULL UNIQUE REFERENCES candidates(id) ON DELETE CASCADE,
  answers        JSONB NOT NULL,
  mcq_score      REAL NOT NULL,
  alerts         JSONB NOT NULL,
  ai_status      TEXT NOT NULL DEFAULT 'pending',
  ai_error       TEXT,
  ai_grades      JSONB,
  manual_grades  JSONB,
  tab_switches   INTEGER NOT NULL DEFAULT 0,
  duration_sec   INTEGER NOT NULL,
  auto_submitted BOOLEAN NOT NULL DEFAULT FALSE,
  late           BOOLEAN NOT NULL DEFAULT FALSE,
  created_at     TIMESTAMPTZ NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_candidates_created ON candidates(created_at);
CREATE INDEX IF NOT EXISTS idx_candidates_email ON candidates(email);
