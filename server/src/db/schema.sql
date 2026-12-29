DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'postgis') THEN
    BEGIN
      CREATE EXTENSION IF NOT EXISTS postgis;
    EXCEPTION WHEN insufficient_privilege OR undefined_file OR feature_not_supported THEN
      RAISE EXCEPTION USING ERRCODE = 'PZ001',
        MESSAGE = 'PostGIS is required. Enable it on the target database as an authorized role.',
        DETAIL = SQLERRM;
    END;
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS regions (
  id serial PRIMARY KEY,
  code text NOT NULL UNIQUE,
  name text NOT NULL,
  authority text NOT NULL,
  zone_or_corp text,
  city text,
  state text,
  country text NOT NULL DEFAULT 'IN',
  geom geometry(MultiPolygon, 4326) NOT NULL,
  is_active boolean NOT NULL DEFAULT true
);
CREATE INDEX IF NOT EXISTS idx_regions_geom ON regions USING gist (geom);

CREATE TABLE IF NOT EXISTS geocode_cache (
  key text PRIMARY KEY,
  result jsonb NOT NULL,
  expires_at timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_geocode_cache_expiry ON geocode_cache (expires_at);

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
DO $$
BEGIN
  CREATE UNIQUE INDEX IF NOT EXISTS users_role_normalized_name_idx ON users (role, lower(trim(name)));
EXCEPTION WHEN unique_violation THEN
  -- Legacy accounts remain intact. Registration also checks under an advisory lock.
  RAISE WARNING 'Legacy duplicate account names prevented the normalized-name index from being created';
END $$;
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
  defect_type text NOT NULL CHECK (defect_type IN ('pothole', 'alligator_cracking', 'edge_break', 'waterlogging')),
  severity text NOT NULL CHECK (severity IN ('high', 'medium', 'low')),
  estimated_area_m2 numeric(14,2) NOT NULL CHECK (estimated_area_m2 >= 0),
  ward_name text,
  mla_name text,
  ward_engineer text,
  cluster_id uuid REFERENCES clusters(id),
  created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS report_photos (
  id uuid PRIMARY KEY,
  report_id uuid NOT NULL REFERENCES reports(id) ON DELETE CASCADE,
  object_key text UNIQUE,
  photo_url text NOT NULL,
  sha256_hash text NOT NULL,
  mime_type text NOT NULL,
  bytes integer NOT NULL CHECK (bytes BETWEEN 1 AND 5242880),
  capture_source text NOT NULL CHECK (capture_source IN ('live_camera', 'gallery_upload')),
  captured_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_report_photos_report ON report_photos (report_id);
ALTER TABLE reports
  ADD COLUMN IF NOT EXISTS region_id integer REFERENCES regions(id),
  ADD COLUMN IF NOT EXISTS region_name text,
  ADD COLUMN IF NOT EXISTS region_status text,
  ADD COLUMN IF NOT EXISTS description text,
  ADD COLUMN IF NOT EXISTS locality text,
  ADD COLUMN IF NOT EXISTS city text,
  ADD COLUMN IF NOT EXISTS state text,
  ADD COLUMN IF NOT EXISTS formatted_address text,
  ADD COLUMN IF NOT EXISTS address_status text,
  ADD COLUMN IF NOT EXISTS gps_accuracy_m numeric,
  ADD COLUMN IF NOT EXISTS gps_precision_flag text,
  ADD COLUMN IF NOT EXISTS timestamp_flag text,
  ADD COLUMN IF NOT EXISTS capture_source text,
  ADD COLUMN IF NOT EXISTS captured_at timestamptz,
  ADD COLUMN IF NOT EXISTS server_received_at timestamptz,
  ADD COLUMN IF NOT EXISTS photo_url text;
ALTER TABLE clusters
  ADD COLUMN IF NOT EXISTS region_id integer REFERENCES regions(id),
  ADD COLUMN IF NOT EXISTS region_name text,
  ADD COLUMN IF NOT EXISTS region_status text,
  ADD COLUMN IF NOT EXISTS defect_type text;
CREATE INDEX IF NOT EXISTS idx_clusters_region ON clusters (region_id);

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
ALTER TABLE bids ADD COLUMN IF NOT EXISTS quotation_filename text;
ALTER TABLE bids ADD COLUMN IF NOT EXISTS quotation_mime_type text;
ALTER TABLE bids ADD COLUMN IF NOT EXISTS quotation_file_data text;
ALTER TABLE bids ADD COLUMN IF NOT EXISTS quotation_object jsonb;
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

ALTER TABLE reports ADD COLUMN IF NOT EXISTS image_sha256 text;
ALTER TABLE reports ADD COLUMN IF NOT EXISTS visual_hash text;
ALTER TABLE reports ADD COLUMN IF NOT EXISTS evidence_check jsonb;
CREATE INDEX IF NOT EXISTS reports_sha_idx ON reports (image_sha256);
ALTER TABLE tenders ADD COLUMN IF NOT EXISTS approval_history jsonb;
-- Official Sahaaya historical archive: additive DDL only, never a cold-start import.
CREATE TABLE IF NOT EXISTS official_grievances_archive (
 complaint_id text PRIMARY KEY, category text, sub_category text, grievance_date timestamptz,
 zone_name text, ward_name text, grievance_mode text, grievance_status text, staff_remarks text,
 staff_designation text, rating smallint CHECK (rating BETWEEN 1 AND 5),
 matched_region_id integer REFERENCES regions(id) ON DELETE SET NULL,
 source text NOT NULL DEFAULT 'BSCL / Mahiti Kanaja (Sahaaya 2.0)', imported_at timestamptz NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_oga_ward_cat_status ON official_grievances_archive (ward_name,category,grievance_status);
CREATE INDEX IF NOT EXISTS idx_oga_date ON official_grievances_archive (grievance_date DESC);
CREATE INDEX IF NOT EXISTS idx_oga_zone ON official_grievances_archive (zone_name);
CREATE INDEX IF NOT EXISTS idx_oga_region ON official_grievances_archive (matched_region_id);
CREATE TABLE IF NOT EXISTS official_archive_imports (
 id bigserial PRIMARY KEY, source_file text NOT NULL, filter_applied jsonb NOT NULL,
 rows_parsed bigint NOT NULL, rows_upserted bigint NOT NULL, invalid_dates_nulled bigint NOT NULL,
 pii_fields_omitted jsonb NOT NULL, imported_at timestamptz NOT NULL DEFAULT NOW()
);
