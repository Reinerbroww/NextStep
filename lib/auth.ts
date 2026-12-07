import "server-only";
import { cookies } from "next/headers";
import {
  createHash,
  randomBytes,
  scrypt as scryptCb,
  timingSafeEqual,
} from "node:crypto";
import { promisify } from "node:util";
import { pool, ensureSchema } from "@/lib/db";

const scrypt = promisify(scryptCb) as (
  password: string,
  salt: Buffer,
  keylen: number,
) => Promise<Buffer>;

export const AUTH_COOKIE = "nextstep_auth";
const SESSION_DAYS = 30;

export type AuthUser = { id: string; email: string; name: string | null };

export function normalizeEmail(email: unknown): string {
  return typeof email === "string" ? email.trim().toLowerCase() : "";
}

export function isValidEmail(email: string): boolean {
  return email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

export const MIN_PASSWORD_LENGTH = 8;

// Passwords are stored as "scrypt$<salt hex>$<hash hex>", never in plain text.
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const hash = await scrypt(password, salt, 64);
  return `scrypt$${salt.toString("hex")}$${hash.toString("hex")}`;
}

async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [algo, saltHex, hashHex] = stored.split("$");
  if (algo !== "scrypt" || !saltHex || !hashHex) return false;
  const expected = Buffer.from(hashHex, "hex");
  const actual = await scrypt(password, Buffer.from(saltHex, "hex"), expected.length);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export async function createUser(
  email: string,
  password: string,
  name: string | null,
): Promise<AuthUser | null> {
  await ensureSchema();
  const passwordHash = await hashPassword(password);
  const res = await pool.query(
    `INSERT INTO nextstep_users (email, name, password_hash)
     VALUES ($1, $2, $3)
     ON CONFLICT (email) DO NOTHING
     RETURNING id, email, name`,
    [email, name, passwordHash],
  );
  const row = res.rows[0];
  return row ? { id: String(row.id), email: row.email, name: row.name } : null;
}

export async function authenticate(
  email: string,
  password: string,
): Promise<AuthUser | null> {
  await ensureSchema();
  const res = await pool.query(
    `SELECT id, email, name, password_hash FROM nextstep_users WHERE email = $1`,
    [email],
  );
  const row = res.rows[0];
  if (!row) {
    // Spend the same time as a real check so response time does not reveal
    // which emails have accounts.
    await hashPassword(password);
    return null;
  }
  const ok = await verifyPassword(password, String(row.password_hash));
  return ok ? { id: String(row.id), email: row.email, name: row.name } : null;
}

// Starts a login session: a random token goes to the browser in an
// httpOnly cookie; only its hash is stored in the database.
export async function startLoginSession(userId: string): Promise<void> {
  const token = randomBytes(32).toString("base64url");
  const expires = new Date(Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000);
  await pool.query(
    `INSERT INTO nextstep_auth_sessions (token_hash, user_id, expires_at)
     VALUES ($1, $2, $3)`,
    [hashToken(token), userId, expires],
  );
  const store = await cookies();
  store.set(AUTH_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    expires,
  });
}

export async function endLoginSession(): Promise<void> {
  const store = await cookies();
  const token = store.get(AUTH_COOKIE)?.value;
  if (token) {
    try {
      await ensureSchema();
      await pool.query(`DELETE FROM nextstep_auth_sessions WHERE token_hash = $1`, [
        hashToken(token),
      ]);
    } catch {
      // The cookie is removed below either way.
    }
  }
  store.delete(AUTH_COOKIE);
}

// Returns the signed-in user, or null for guests and expired sessions.
export async function getCurrentUser(): Promise<AuthUser | null> {
  const store = await cookies();
  const token = store.get(AUTH_COOKIE)?.value;
  if (!token) return null;
  await ensureSchema();
  const res = await pool.query(
    `SELECT u.id, u.email, u.name
     FROM nextstep_auth_sessions s
     JOIN nextstep_users u ON u.id = s.user_id
     WHERE s.token_hash = $1 AND s.expires_at > now()`,
    [hashToken(token)],
  );
  const row = res.rows[0];
  return row ? { id: String(row.id), email: row.email, name: row.name } : null;
}
