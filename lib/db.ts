import "server-only";
import { Pool } from "@neondatabase/serverless";

// Uses the DATABASE_URL from .env.local (a Neon Postgres connection string).
export const pool = new Pool({ connectionString: process.env.DATABASE_URL });

let schemaReady: Promise<void> | null = null;

export function ensureSchema(): Promise<void> {
  if (!schemaReady) {
    schemaReady = pool
      .query(`
        CREATE TABLE IF NOT EXISTS nextstep_sessions (
          session_key TEXT PRIMARY KEY,
          flow JSONB NOT NULL,
          updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
        );
        CREATE TABLE IF NOT EXISTS nextstep_history (
          id BIGSERIAL PRIMARY KEY,
          session_key TEXT NOT NULL,
          goal TEXT NOT NULL,
          next_step TEXT,
          current_step INTEGER NOT NULL DEFAULT 0,
          total_steps INTEGER NOT NULL DEFAULT 0,
          completed_steps INTEGER NOT NULL DEFAULT 0,
          is_goal_complete BOOLEAN NOT NULL DEFAULT false,
          updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
        );
        CREATE UNIQUE INDEX IF NOT EXISTS nextstep_history_session_key_idx
          ON nextstep_history (session_key);
        CREATE TABLE IF NOT EXISTS nextstep_users (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          email TEXT NOT NULL UNIQUE,
          name TEXT,
          password_hash TEXT NOT NULL,
          created_at TIMESTAMPTZ NOT NULL DEFAULT now()
        );
        CREATE TABLE IF NOT EXISTS nextstep_auth_sessions (
          token_hash TEXT PRIMARY KEY,
          user_id UUID NOT NULL REFERENCES nextstep_users(id) ON DELETE CASCADE,
          expires_at TIMESTAMPTZ NOT NULL,
          created_at TIMESTAMPTZ NOT NULL DEFAULT now()
        );
        ALTER TABLE nextstep_sessions ADD COLUMN IF NOT EXISTS user_id UUID;
        ALTER TABLE nextstep_history ADD COLUMN IF NOT EXISTS user_id UUID;
        CREATE INDEX IF NOT EXISTS nextstep_sessions_user_idx
          ON nextstep_sessions (user_id, updated_at DESC);
        CREATE INDEX IF NOT EXISTS nextstep_history_user_idx
          ON nextstep_history (user_id, updated_at DESC);
      `)
      .then(() => undefined)
      .catch((err) => {
        schemaReady = null;
        throw err;
      });
  }
  return schemaReady;
}

// Saves a session. Guests write rows with no owner; a signed-in user owns
// the rows they write. A row that already belongs to someone can only be
// updated by that same user, so nobody can overwrite another account's data.
// Returns false when the row exists but belongs to someone else.
export async function upsertSession(
  sessionKey: string,
  flow: unknown,
  userId: string | null,
): Promise<boolean> {
  await ensureSchema();
  const res = await pool.query(
    `INSERT INTO nextstep_sessions (session_key, flow, user_id, updated_at)
     VALUES ($1, $2::jsonb, $3, now())
     ON CONFLICT (session_key)
     DO UPDATE SET
       flow = EXCLUDED.flow,
       user_id = COALESCE(nextstep_sessions.user_id, EXCLUDED.user_id),
       updated_at = now()
     WHERE nextstep_sessions.user_id IS NULL
        OR nextstep_sessions.user_id = EXCLUDED.user_id`,
    [sessionKey, JSON.stringify(flow), userId],
  );
  return (res.rowCount ?? 0) > 0;
}

// Loads one session by key (only if it is unowned or owned by this user),
// or, failing that, the signed-in user's most recent session.
export async function latestSession(
  sessionKey: string | undefined,
  userId: string | null,
): Promise<{
  sessionKey: string;
  flow: unknown;
} | null> {
  await ensureSchema();
  if (sessionKey) {
    const res = await pool.query(
      `SELECT session_key, flow FROM nextstep_sessions
       WHERE session_key = $1 AND (user_id IS NULL OR user_id = $2)`,
      [sessionKey, userId],
    );
    if (res.rows[0]) {
      return { sessionKey: res.rows[0].session_key, flow: res.rows[0].flow };
    }
  }
  if (!userId) return null;
  const res = await pool.query(
    `SELECT session_key, flow FROM nextstep_sessions
     WHERE user_id = $1 ORDER BY updated_at DESC LIMIT 1`,
    [userId],
  );
  if (!res.rows[0]) return null;
  return { sessionKey: res.rows[0].session_key, flow: res.rows[0].flow };
}

// Attaches sessions this browser created as a guest to the user who just
// signed in or signed up. Sessions already owned by someone are left alone.
export async function claimGuestSessions(
  userId: string,
  sessionKeys: string[],
): Promise<void> {
  const keys = sessionKeys
    .filter((k) => typeof k === "string" && k.length > 0 && k.length <= 100)
    .slice(0, 100);
  if (keys.length === 0) return;
  await ensureSchema();
  await pool.query(
    `UPDATE nextstep_sessions SET user_id = $1
     WHERE session_key = ANY($2::text[]) AND user_id IS NULL`,
    [userId, keys],
  );
  await pool.query(
    `UPDATE nextstep_history SET user_id = $1
     WHERE session_key = ANY($2::text[]) AND user_id IS NULL`,
    [userId, keys],
  );
}

export type HistoryEntry = {
  id: number;
  sessionKey: string;
  goal: string;
  nextStep: string | null;
  currentStep: number;
  totalSteps: number;
  completedSteps: number;
  isGoalComplete: boolean;
  updatedAt: string;
};

type FlowSummary = {
  goal: string;
  nextStep: string;
  plan: { status?: string }[] | null;
};

// Records a compressed snapshot of a session once it becomes actionable
// (a plan or a next step exists). Keyed by session, so one row per session.
export async function upsertHistory(
  sessionKey: string,
  flow: unknown,
  userId: string | null,
): Promise<void> {
  const f = (flow ?? {}) as FlowSummary;
  const goal = typeof f.goal === "string" ? f.goal.trim() : "";
  const nextStep = typeof f.nextStep === "string" ? f.nextStep.trim() : "";
  const plan = Array.isArray(f.plan) ? f.plan.filter(Boolean) : null;

  if (!goal || (!plan && !nextStep)) return;

  const totalSteps = plan?.length ?? 0;
  const completedSteps = plan?.filter((s) => s?.status === "completed").length ?? 0;
  const currentIndex = plan?.findIndex((s) => s?.status === "current") ?? -1;
  const currentStep = currentIndex >= 0 ? currentIndex + 1 : 0;
  const isGoalComplete = totalSteps > 0 && completedSteps === totalSteps;

  await ensureSchema();
  await pool.query(
    `INSERT INTO nextstep_history
       (session_key, goal, next_step, current_step, total_steps, completed_steps, is_goal_complete, user_id, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, now())
     ON CONFLICT (session_key)
     DO UPDATE SET
       user_id = COALESCE(nextstep_history.user_id, EXCLUDED.user_id),
       goal = EXCLUDED.goal,
       next_step = EXCLUDED.next_step,
       current_step = EXCLUDED.current_step,
       total_steps = EXCLUDED.total_steps,
       completed_steps = EXCLUDED.completed_steps,
       is_goal_complete = EXCLUDED.is_goal_complete,
       updated_at = now()
     WHERE nextstep_history.user_id IS NULL
        OR nextstep_history.user_id = EXCLUDED.user_id`,
    [
      sessionKey,
      goal,
      nextStep || null,
      currentStep,
      totalSteps,
      completedSteps,
      isGoalComplete,
      userId,
    ],
  );
}

// History is private: only the signed-in user's own sessions are listed.
export async function listHistory(
  userId: string,
  limit = 30,
): Promise<HistoryEntry[]> {
  await ensureSchema();
  const res = await pool.query(
    `SELECT id, session_key, goal, next_step, current_step, total_steps,
            completed_steps, is_goal_complete, updated_at
     FROM nextstep_history
     WHERE user_id = $1
     ORDER BY updated_at DESC
     LIMIT $2`,
    [userId, limit],
  );
  return res.rows.map((r) => ({
    id: Number(r.id),
    sessionKey: String(r.session_key),
    goal: String(r.goal),
    nextStep: r.next_step ? String(r.next_step) : null,
    currentStep: Number(r.current_step),
    totalSteps: Number(r.total_steps),
    completedSteps: Number(r.completed_steps),
    isGoalComplete: Boolean(r.is_goal_complete),
    updatedAt:
      typeof r.updated_at?.toISOString === "function"
        ? r.updated_at.toISOString()
        : String(r.updated_at),
  }));
}

export async function clearHistory(userId: string): Promise<void> {
  await ensureSchema();
  await pool.query(`DELETE FROM nextstep_history WHERE user_id = $1`, [userId]);
}