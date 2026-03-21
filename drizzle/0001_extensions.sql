-- Open Mind: Extension Tables
-- All extensions follow the same pattern: user_id FK, RLS, auto-update triggers

-- ============================================================
-- Extension: Household Knowledge Base
-- ============================================================
CREATE TABLE household_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  category TEXT,                -- paint, appliance, fixture, furniture, etc.
  location TEXT,                -- room or area
  details JSONB NOT NULL DEFAULT '{}',  -- brand, model, color, serial, purchase_date, etc.
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE household_items ENABLE ROW LEVEL SECURITY;
CREATE POLICY household_items_isolation ON household_items
  USING (user_id = current_setting('app.current_user_id', true)::uuid);
CREATE TRIGGER household_items_updated_at BEFORE UPDATE ON household_items
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();
CREATE INDEX idx_household_items_user ON household_items (user_id);
CREATE INDEX idx_household_items_category ON household_items (user_id, category);

-- ============================================================
-- Extension: Home Maintenance Tracker
-- ============================================================
CREATE TABLE maintenance_tasks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  description TEXT,
  category TEXT,                -- hvac, plumbing, electrical, exterior, interior, etc.
  priority TEXT DEFAULT 'medium', -- low, medium, high, urgent
  status TEXT DEFAULT 'pending',  -- pending, in_progress, completed, skipped
  recurrence TEXT,              -- monthly, quarterly, annually, etc.
  next_due_date DATE,
  last_completed_date DATE,
  estimated_cost DECIMAL(10,2),
  notes TEXT,
  metadata JSONB NOT NULL DEFAULT '{}',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE maintenance_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  task_id UUID REFERENCES maintenance_tasks(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  completed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  cost DECIMAL(10,2),
  contractor TEXT,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE maintenance_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE maintenance_history ENABLE ROW LEVEL SECURITY;
CREATE POLICY maintenance_tasks_isolation ON maintenance_tasks
  USING (user_id = current_setting('app.current_user_id', true)::uuid);
CREATE POLICY maintenance_history_isolation ON maintenance_history
  USING (user_id = current_setting('app.current_user_id', true)::uuid);
CREATE TRIGGER maintenance_tasks_updated_at BEFORE UPDATE ON maintenance_tasks
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();
CREATE INDEX idx_maintenance_tasks_user ON maintenance_tasks (user_id);
CREATE INDEX idx_maintenance_tasks_due ON maintenance_tasks (user_id, next_due_date);
CREATE INDEX idx_maintenance_tasks_status ON maintenance_tasks (user_id, status);

-- ============================================================
-- Extension: Family Calendar
-- ============================================================
CREATE TABLE calendar_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  description TEXT,
  location TEXT,
  start_time TIMESTAMPTZ NOT NULL,
  end_time TIMESTAMPTZ,
  all_day BOOLEAN NOT NULL DEFAULT false,
  recurrence TEXT,              -- daily, weekly, monthly, yearly, custom RRULE
  category TEXT,                -- family, work, school, health, social, etc.
  participants TEXT[],          -- array of participant names
  reminders JSONB DEFAULT '[]', -- [{minutes_before: 30, method: 'notification'}]
  metadata JSONB NOT NULL DEFAULT '{}',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE calendar_events ENABLE ROW LEVEL SECURITY;
CREATE POLICY calendar_events_isolation ON calendar_events
  USING (user_id = current_setting('app.current_user_id', true)::uuid);
CREATE TRIGGER calendar_events_updated_at BEFORE UPDATE ON calendar_events
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();
CREATE INDEX idx_calendar_events_user ON calendar_events (user_id);
CREATE INDEX idx_calendar_events_time ON calendar_events (user_id, start_time);
CREATE INDEX idx_calendar_events_category ON calendar_events (user_id, category);

-- ============================================================
-- Extension: Meal Planning
-- ============================================================
CREATE TABLE recipes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  description TEXT,
  servings INTEGER,
  prep_time_minutes INTEGER,
  cook_time_minutes INTEGER,
  ingredients JSONB NOT NULL DEFAULT '[]',  -- [{name, amount, unit}]
  instructions TEXT[],
  tags TEXT[],                              -- vegetarian, quick, kid-friendly, etc.
  source TEXT,                              -- URL, cookbook name, etc.
  rating INTEGER CHECK (rating >= 1 AND rating <= 5),
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE meal_plans (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  plan_date DATE NOT NULL,
  meal_type TEXT NOT NULL,                  -- breakfast, lunch, dinner, snack
  recipe_id UUID REFERENCES recipes(id) ON DELETE SET NULL,
  custom_meal TEXT,                         -- if not using a recipe
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE grocery_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  quantity TEXT,
  category TEXT,                            -- produce, dairy, meat, pantry, etc.
  is_purchased BOOLEAN NOT NULL DEFAULT false,
  meal_plan_id UUID REFERENCES meal_plans(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE recipes ENABLE ROW LEVEL SECURITY;
ALTER TABLE meal_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE grocery_items ENABLE ROW LEVEL SECURITY;
CREATE POLICY recipes_isolation ON recipes
  USING (user_id = current_setting('app.current_user_id', true)::uuid);
CREATE POLICY meal_plans_isolation ON meal_plans
  USING (user_id = current_setting('app.current_user_id', true)::uuid);
CREATE POLICY grocery_items_isolation ON grocery_items
  USING (user_id = current_setting('app.current_user_id', true)::uuid);
CREATE TRIGGER recipes_updated_at BEFORE UPDATE ON recipes
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();
CREATE TRIGGER meal_plans_updated_at BEFORE UPDATE ON meal_plans
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();
CREATE INDEX idx_recipes_user ON recipes (user_id);
CREATE INDEX idx_meal_plans_user_date ON meal_plans (user_id, plan_date);
CREATE INDEX idx_grocery_items_user ON grocery_items (user_id, is_purchased);

-- ============================================================
-- Extension: Professional CRM
-- ============================================================
CREATE TABLE crm_contacts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  company TEXT,
  title TEXT,
  email TEXT,
  phone TEXT,
  linkedin_url TEXT,
  how_we_met TEXT,
  tags TEXT[],
  notes TEXT,
  last_contacted TIMESTAMPTZ,
  follow_up_date DATE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE crm_interactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  contact_id UUID NOT NULL REFERENCES crm_contacts(id) ON DELETE CASCADE,
  thought_id UUID REFERENCES thoughts(id) ON DELETE SET NULL,
  interaction_type TEXT NOT NULL,          -- meeting, email, call, coffee, event, linkedin, other
  occurred_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  summary TEXT,
  follow_up_needed BOOLEAN DEFAULT false,
  follow_up_notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE crm_opportunities (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  contact_id UUID REFERENCES crm_contacts(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  description TEXT,
  value DECIMAL(12,2),
  stage TEXT DEFAULT 'identified',        -- identified, in_conversation, proposal, negotiation, won, lost
  expected_close_date DATE,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE crm_contacts ENABLE ROW LEVEL SECURITY;
ALTER TABLE crm_interactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE crm_opportunities ENABLE ROW LEVEL SECURITY;
CREATE POLICY crm_contacts_isolation ON crm_contacts
  USING (user_id = current_setting('app.current_user_id', true)::uuid);
CREATE POLICY crm_interactions_isolation ON crm_interactions
  USING (user_id = current_setting('app.current_user_id', true)::uuid);
CREATE POLICY crm_opportunities_isolation ON crm_opportunities
  USING (user_id = current_setting('app.current_user_id', true)::uuid);
CREATE TRIGGER crm_contacts_updated_at BEFORE UPDATE ON crm_contacts
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();
CREATE TRIGGER crm_opportunities_updated_at BEFORE UPDATE ON crm_opportunities
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();
CREATE INDEX idx_crm_contacts_user ON crm_contacts (user_id);
CREATE INDEX idx_crm_contacts_follow_up ON crm_contacts (user_id, follow_up_date) WHERE follow_up_date IS NOT NULL;
CREATE INDEX idx_crm_interactions_contact ON crm_interactions (user_id, contact_id, occurred_at DESC);
CREATE INDEX idx_crm_opportunities_user ON crm_opportunities (user_id, stage);

-- Auto-update last_contacted on new interaction
CREATE OR REPLACE FUNCTION update_contact_last_contacted()
RETURNS TRIGGER AS $$
BEGIN
  UPDATE crm_contacts SET last_contacted = NEW.occurred_at
  WHERE id = NEW.contact_id AND (last_contacted IS NULL OR last_contacted < NEW.occurred_at);
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER crm_interactions_update_contact
  AFTER INSERT ON crm_interactions
  FOR EACH ROW EXECUTE FUNCTION update_contact_last_contacted();

-- ============================================================
-- Extension: Job Hunt Pipeline
-- ============================================================
CREATE TABLE job_applications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  company TEXT NOT NULL,
  role TEXT NOT NULL,
  url TEXT,
  contact_id UUID REFERENCES crm_contacts(id) ON DELETE SET NULL,
  stage TEXT DEFAULT 'identified',        -- identified, applied, phone_screen, interview, offer, accepted, rejected, withdrawn
  applied_date DATE,
  salary_range TEXT,
  location TEXT,
  remote_policy TEXT,                     -- remote, hybrid, onsite
  notes TEXT,
  excitement_level INTEGER CHECK (excitement_level >= 1 AND excitement_level <= 5),
  metadata JSONB NOT NULL DEFAULT '{}',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE job_interviews (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  application_id UUID NOT NULL REFERENCES job_applications(id) ON DELETE CASCADE,
  interview_type TEXT,                    -- phone, video, onsite, technical, behavioral, panel
  scheduled_at TIMESTAMPTZ,
  interviewer_names TEXT[],
  prep_notes TEXT,
  post_notes TEXT,
  outcome TEXT,                           -- pending, passed, failed, unknown
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE job_applications ENABLE ROW LEVEL SECURITY;
ALTER TABLE job_interviews ENABLE ROW LEVEL SECURITY;
CREATE POLICY job_applications_isolation ON job_applications
  USING (user_id = current_setting('app.current_user_id', true)::uuid);
CREATE POLICY job_interviews_isolation ON job_interviews
  USING (user_id = current_setting('app.current_user_id', true)::uuid);
CREATE TRIGGER job_applications_updated_at BEFORE UPDATE ON job_applications
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();
CREATE TRIGGER job_interviews_updated_at BEFORE UPDATE ON job_interviews
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();
CREATE INDEX idx_job_applications_user ON job_applications (user_id, stage);
CREATE INDEX idx_job_interviews_app ON job_interviews (user_id, application_id);
