-- Run only on ALT_DATABASE_URL.
CREATE TABLE IF NOT EXISTS dashboard_ads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), title text NOT NULL, body text NOT NULL DEFAULT '',
  image_url text, active boolean NOT NULL DEFAULT false, starts_at timestamptz, ends_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS dashboard_announcements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), title text NOT NULL, body text NOT NULL,
  severity text NOT NULL DEFAULT 'info' CHECK (severity IN ('info','maintenance','warning','update')),
  active boolean NOT NULL DEFAULT false, starts_at timestamptz, ends_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS dashboard_display_preferences (
  user_id text PRIMARY KEY, hide_ads boolean NOT NULL DEFAULT false, updated_at timestamptz NOT NULL DEFAULT now()
);
