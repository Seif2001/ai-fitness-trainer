-- Users are anonymous device accounts to start with. Sign in with Apple/Google can
-- attach to the same row later.
CREATE TABLE users (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    token_hash  bytea NOT NULL UNIQUE,
    persona_id  text,
    profile     jsonb,
    created_at  timestamptz NOT NULL DEFAULT now(),
    updated_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE gyms (
    user_id     uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    name        text NOT NULL,
    latitude    double precision NOT NULL CHECK (latitude BETWEEN -90 AND 90),
    longitude   double precision NOT NULL CHECK (longitude BETWEEN -180 AND 180),
    radius_m    integer NOT NULL CHECK (radius_m BETWEEN 50 AND 1000),
    updated_at  timestamptz NOT NULL DEFAULT now()
);

-- Every generated plan is kept; the newest one is the current plan.
CREATE TABLE workout_plans (
    id          bigserial PRIMARY KEY,
    user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    persona_id  text NOT NULL,
    feedback    text NOT NULL DEFAULT '',
    plan        jsonb NOT NULL,
    created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX workout_plans_user_idx ON workout_plans (user_id, created_at DESC);

CREATE TABLE meal_plans (
    id          bigserial PRIMARY KEY,
    user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    persona_id  text NOT NULL,
    feedback    text NOT NULL DEFAULT '',
    plan        jsonb NOT NULL,
    created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX meal_plans_user_idx ON meal_plans (user_id, created_at DESC);

CREATE TABLE nudges (
    user_id     uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    persona_id  text NOT NULL,
    nudges      jsonb NOT NULL,
    updated_at  timestamptz NOT NULL DEFAULT now()
);

-- One check-in per user per local day.
CREATE TABLE check_ins (
    id            bigserial PRIMARY KEY,
    user_id       uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    day           date NOT NULL,
    checked_in_at timestamptz NOT NULL,
    latitude      double precision,
    longitude     double precision,
    -- true when the reported position was inside the saved gym's radius.
    verified      boolean NOT NULL DEFAULT false,
    created_at    timestamptz NOT NULL DEFAULT now(),
    UNIQUE (user_id, day)
);

CREATE TABLE chat_messages (
    id          bigserial PRIMARY KEY,
    user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    persona_id  text NOT NULL,
    role        text NOT NULL CHECK (role IN ('user', 'assistant')),
    content     text NOT NULL,
    created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX chat_messages_user_idx ON chat_messages (user_id, id DESC);
