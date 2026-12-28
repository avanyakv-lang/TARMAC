CREATE EXTENSION IF NOT EXISTS postgis;

CREATE TABLE IF NOT EXISTS users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  email text NOT NULL UNIQUE,
  role text NOT NULL CHECK (role IN ('citizen', 'govt', 'contractor')),
  ward_assigned text,
  kyc_tier smallint CHECK (kyc_tier BETWEEN 1 AND 3),
  completed_jobs_count integer NOT NULL DEFAULT 0 CHECK (completed_jobs_count >= 0),
  trust_score numeric(5,2) NOT NULL DEFAULT 70 CHECK (trust_score BETWEEN 0 AND 100),
  created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS phone text,
  ADD COLUMN IF NOT EXISTS address text,
  ADD COLUMN IF NOT EXISTS password_hash text;
CREATE UNIQUE INDEX IF NOT EXISTS users_role_normalized_name_idx ON users (role, lower(trim(name)));
CREATE INDEX IF NOT EXISTS users_normalized_name_idx ON users (lower(trim(name)));

CREATE TABLE IF NOT EXISTS clusters (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  center_lat double precision NOT NULL CHECK (center_lat BETWEEN -90 AND 90),
  center_lng double precision NOT NULL CHECK (center_lng BETWEEN -180 AND 180),
  geom geography(Point, 4326) GENERATED ALWAYS AS (
    ST_SetSRID(ST_MakePoint(center_lng, center_lat), 4326)::geography
  ) STORED,
  elevation_type text NOT NULL DEFAULT 'ground' CHECK (elevation_type IN ('ground', 'flyover', 'underpass')),
  road_name text,
  ward_name text,
  mla_name text,
  ward_engineer text,
  report_count integer NOT NULL DEFAULT 0 CHECK (report_count >= 0),
  upvote_count integer NOT NULL DEFAULT 0 CHECK (upvote_count >= 0),
  priority text NOT NULL DEFAULT 'low' CHECK (priority IN ('high', 'medium', 'low')),
  corridor_escalated boolean NOT NULL DEFAULT false,
  status text NOT NULL DEFAULT 'pending_review'
    CHECK (status IN ('pending_review', 'tender_open', 'in_progress', 'warranty_hold', 'closed')),
  sla_deadline timestamptz NOT NULL DEFAULT (CURRENT_TIMESTAMP + INTERVAL '48 hours'),
  sla_escalated boolean NOT NULL DEFAULT false,
  dig_once_conflict jsonb,
  ai_brief jsonb,
  created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id),
  lat double precision NOT NULL CHECK (lat BETWEEN -90 AND 90),
  lng double precision NOT NULL CHECK (lng BETWEEN -180 AND 180),
  geom geography(Point, 4326) GENERATED ALWAYS AS (
    ST_SetSRID(ST_MakePoint(lng, lat), 4326)::geography
  ) STORED,
  bearing double precision CHECK (bearing >= 0 AND bearing < 360),
  elevation_type text NOT NULL DEFAULT 'ground' CHECK (elevation_type IN ('ground', 'flyover', 'underpass')),
  image_data_url text,
  image_hash text,
  capture_source text,
  accuracy_m double precision,
  captured_at timestamptz,
  verification_json jsonb,
  defect_type text NOT NULL CHECK (defect_type IN ('pothole', 'alligator_cracking', 'edge_break', 'waterlogging')),
  severity text NOT NULL CHECK (severity IN ('high', 'medium', 'low')),
  estimated_area_m2 numeric(14,2) NOT NULL CHECK (estimated_area_m2 >= 0),
  ward_name text,
  mla_name text,
  ward_engineer text,
  cluster_id uuid REFERENCES clusters(id),
  created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS tenders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  cluster_id uuid NOT NULL REFERENCES clusters(id),
  title text NOT NULL,
  repair_type text NOT NULL,
  repair_scope text NOT NULL,
  estimated_area_m2 numeric(14,2) NOT NULL CHECK (estimated_area_m2 >= 0),
  budget_min numeric(14,2) NOT NULL CHECK (budget_min >= 0),
  budget_max numeric(14,2) NOT NULL CHECK (budget_max >= budget_min),
  rate_breakdown jsonb,
  base_timeline_days integer NOT NULL CHECK (base_timeline_days > 0),
  monsoon_delay_days integer NOT NULL DEFAULT 0 CHECK (monsoon_delay_days >= 0),
  is_starter_tier boolean GENERATED ALWAYS AS (budget_max <= 50000) STORED,
  status text NOT NULL DEFAULT 'open'
    CHECK (status IN ('open', 'awarded', 'proof_submitted', 'warranty_hold', 'completed')),
  winning_bid_id uuid,
  contractor_id uuid REFERENCES users(id),
  approval_reason text,
  approval_officer_id uuid REFERENCES users(id),
  award_reason text,
  award_officer_id uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS bids (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tender_id uuid NOT NULL REFERENCES tenders(id),
  contractor_id uuid NOT NULL REFERENCES users(id),
  contractor_name text NOT NULL,
  contractor_tier smallint NOT NULL CHECK (contractor_tier BETWEEN 1 AND 3),
  contractor_trust_score numeric(5,2) NOT NULL CHECK (contractor_trust_score BETWEEN 0 AND 100),
  price_inr numeric(14,2) NOT NULL CHECK (price_inr > 0),
  timeline_days integer NOT NULL CHECK (timeline_days > 0),
  price_score numeric(6,3) CHECK (price_score BETWEEN 0 AND 60),
  trust_component numeric(6,3) CHECK (trust_component BETWEEN 0 AND 25),
  time_score numeric(6,3) CHECK (time_score BETWEEN 0 AND 15),
  composite_score numeric(6,3) CHECK (composite_score BETWEEN 0 AND 100),
  ai_ranking_explanation text,
  created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (tender_id, id),
  UNIQUE (tender_id, contractor_id)
);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT FROM pg_constraint WHERE conrelid = 'tenders'::regclass AND conname = 'tenders_winning_bid_fk'
  ) THEN
    ALTER TABLE tenders ADD CONSTRAINT tenders_winning_bid_fk
      FOREIGN KEY (id, winning_bid_id) REFERENCES bids(tender_id, id);
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS milestones (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tender_id uuid NOT NULL REFERENCES tenders(id),
  stage text NOT NULL CHECK (stage IN ('mobilization_30', 'completion_50', 'warranty_20')),
  percentage smallint NOT NULL CHECK (
    (stage = 'mobilization_30' AND percentage = 30) OR
    (stage = 'completion_50' AND percentage = 50) OR
    (stage = 'warranty_20' AND percentage = 20)
  ),
  amount_inr numeric(14,2) NOT NULL CHECK (amount_inr >= 0),
  status text NOT NULL DEFAULT 'locked' CHECK (status IN ('locked', 'pending_approval', 'released', 'order_created')),
  razorpay_payout_id text,
  before_image_url text,
  after_image_url text,
  bg_match_confidence numeric(5,4) CHECK (bg_match_confidence BETWEEN 0 AND 1),
  defects_detected jsonb,
  proof_verification jsonb,
  day50_ready boolean NOT NULL DEFAULT false,
  day50_citizen_photo text,
  day50_verified boolean NOT NULL DEFAULT false,
  approval_reason text,
  approval_officer_id uuid REFERENCES users(id),
  released_at timestamptz,
  UNIQUE (tender_id, stage)
);

ALTER TABLE milestones ADD COLUMN IF NOT EXISTS proof_verification jsonb;

CREATE INDEX IF NOT EXISTS reports_geom_gist ON reports USING gist (geom);
CREATE INDEX IF NOT EXISTS clusters_geom_gist ON clusters USING gist (geom) WHERE status <> 'closed';
CREATE INDEX IF NOT EXISTS clusters_elevation_active_idx ON clusters (elevation_type) WHERE status <> 'closed';
CREATE INDEX IF NOT EXISTS reports_cluster_idx ON reports (cluster_id);
CREATE INDEX IF NOT EXISTS reports_user_idx ON reports (user_id);
CREATE INDEX IF NOT EXISTS tenders_cluster_idx ON tenders (cluster_id);
CREATE INDEX IF NOT EXISTS tenders_contractor_idx ON tenders (contractor_id);
CREATE INDEX IF NOT EXISTS bids_contractor_idx ON bids (contractor_id);

CREATE TABLE IF NOT EXISTS dig_once_zones (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  agency text NOT NULL,
  work_type text NOT NULL,
  scheduled_date text NOT NULL,
  advice text NOT NULL,
  geometry jsonb NOT NULL,
  geom geometry(MultiPolygon, 4326) GENERATED ALWAYS AS (
    ST_Multi(ST_SetSRID(ST_GeomFromGeoJSON(geometry), 4326))
  ) STORED CHECK (ST_IsValid(geom) AND NOT ST_IsEmpty(geom)),
  created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS dig_once_zones_geom_gist ON dig_once_zones USING gist (geom);

ALTER TABLE reports ADD COLUMN IF NOT EXISTS user_name text;
ALTER TABLE reports ADD COLUMN IF NOT EXISTS watermark_hash text;
ALTER TABLE reports ADD COLUMN IF NOT EXISTS image_hash text;
ALTER TABLE reports ADD COLUMN IF NOT EXISTS capture_source text;
ALTER TABLE reports ADD COLUMN IF NOT EXISTS accuracy_m double precision;
ALTER TABLE reports ADD COLUMN IF NOT EXISTS captured_at timestamptz;
ALTER TABLE reports ADD COLUMN IF NOT EXISTS verification_json jsonb;
CREATE INDEX IF NOT EXISTS reports_image_hash_idx ON reports (image_hash) WHERE image_hash IS NOT NULL;
ALTER TABLE clusters ADD COLUMN IF NOT EXISTS submission_count integer NOT NULL DEFAULT 0;
ALTER TABLE clusters ADD COLUMN IF NOT EXISTS duplicate_photo_count integer NOT NULL DEFAULT 0;
ALTER TABLE clusters ADD COLUMN IF NOT EXISTS exact_photo_duplicate_count integer NOT NULL DEFAULT 0;
ALTER TABLE clusters ADD COLUMN IF NOT EXISTS near_photo_duplicate_count integer NOT NULL DEFAULT 0;
UPDATE clusters SET submission_count = report_count WHERE submission_count = 0 AND report_count > 0;
ALTER TABLE tenders ADD COLUMN IF NOT EXISTS approval_reason text;
ALTER TABLE tenders ADD COLUMN IF NOT EXISTS approval_officer_id uuid REFERENCES users(id);
ALTER TABLE tenders ADD COLUMN IF NOT EXISTS award_reason text;
ALTER TABLE tenders ADD COLUMN IF NOT EXISTS award_officer_id uuid REFERENCES users(id);
ALTER TABLE milestones ADD COLUMN IF NOT EXISTS approval_reason text;
ALTER TABLE milestones ADD COLUMN IF NOT EXISTS approval_officer_id uuid REFERENCES users(id);
ALTER TABLE bids ADD COLUMN IF NOT EXISTS quotation_filename text;
ALTER TABLE bids ADD COLUMN IF NOT EXISTS quotation_mime_type text;
ALTER TABLE bids ADD COLUMN IF NOT EXISTS quotation_file_data text;
ALTER TABLE bids ADD COLUMN IF NOT EXISTS quotation_extracted_text text;
ALTER TABLE bids ADD COLUMN IF NOT EXISTS quotation_analysis_json jsonb;
ALTER TABLE tenders ADD COLUMN IF NOT EXISTS quotation_comparison_json jsonb;
ALTER TABLE milestones
  ADD COLUMN IF NOT EXISTS day50_citizen_id uuid REFERENCES users(id),
  ADD COLUMN IF NOT EXISTS day50_citizen_name text;

ALTER TABLE reports
  ADD COLUMN IF NOT EXISTS road_name text,
  ADD COLUMN IF NOT EXISTS neighborhood text,
  ADD COLUMN IF NOT EXISTS geocode_source text,
  ADD COLUMN IF NOT EXISTS ward_no integer,
  ADD COLUMN IF NOT EXISTS ward_system text;
ALTER TABLE clusters
  ADD COLUMN IF NOT EXISTS neighborhood text,
  ADD COLUMN IF NOT EXISTS geocode_source text,
  ADD COLUMN IF NOT EXISTS ward_no integer,
  ADD COLUMN IF NOT EXISTS ward_system text;
ALTER TABLE milestones
  ADD COLUMN IF NOT EXISTS payment_mode text,
  ADD COLUMN IF NOT EXISTS razorpay_order_id text,
  ADD COLUMN IF NOT EXISTS authorized_at timestamptz;
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'milestones'::regclass AND conname = 'milestones_status_check'
      AND pg_get_constraintdef(oid) NOT LIKE '%order_created%'
  ) THEN
    ALTER TABLE milestones DROP CONSTRAINT milestones_status_check;
    ALTER TABLE milestones ADD CONSTRAINT milestones_status_check
      CHECK (status IN ('locked', 'pending_approval', 'released', 'order_created'));
  END IF;
END $$;
CREATE UNIQUE INDEX IF NOT EXISTS milestones_razorpay_order_idx ON milestones (razorpay_order_id)
  WHERE razorpay_order_id IS NOT NULL;
