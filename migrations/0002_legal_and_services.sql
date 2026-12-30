-- VJ Emma True Light Production – Non-destructive D1 Migration 0002
-- Adds editable Legal & Policy pages and Studio/Business Services tables

CREATE TABLE IF NOT EXISTS legal_policies (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  category TEXT NOT NULL CHECK (category IN ('privacy', 'commercial', 'content', 'support')),
  summary TEXT NOT NULL,
  content TEXT NOT NULL,
  effective_date TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  is_published INTEGER NOT NULL DEFAULT 1,
  sort_order INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL,
  updated_by TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS business_services (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  tagline TEXT NOT NULL,
  description TEXT NOT NULL,
  highlights_json TEXT NOT NULL,
  pricing_note TEXT NOT NULL,
  turnaround TEXT NOT NULL,
  contact_cta TEXT NOT NULL,
  is_enabled INTEGER NOT NULL DEFAULT 1,
  sort_order INTEGER NOT NULL DEFAULT 0
);
