import bcrypt from "bcryptjs";

// @node-rs/argon2 is a native module. A top-level import crashes the whole
// Vercel function at module load if the platform binary is not traced into
// the bundle (FUNCTION_INVOCATION_FAILED on every route, King 2026-12-26).
// Load it lazily and fall back to bcrypt so the API always starts; argon2
// hashes still verify whenever the native module is present.
let argon: Promise<any> | null = null;
function loadArgon(): Promise<any> {
  if (!argon) {
    argon = Promise.resolve()
      // eslint-disable-next-line @typescript-eslint/no-require-imports -- lazy native load, see above
      .then(() => require("@node-rs/argon2"))
      .catch((e) => { argon = null; throw e; });
  }
  return argon;
}

/** Argon2id for new hashes; legacy bcrypt hashes still verify and are
 *  upgraded on next successful login / password change. */
export async function hashPassword(password: string): Promise<string> {
  const pw = String(password).slice(0, 256);
  try {
    return await (await loadArgon()).hash(pw);
  } catch {
    return bcrypt.hash(pw, 10);
  }
}
export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const pw = String(password || "").slice(0, 256);
  if (!stored) return false;
  try {
    if (stored.startsWith("$argon2")) return await (await loadArgon()).verify(stored, pw);
    return await bcrypt.compare(pw, stored);
  } catch { return false; }
}
export const isLegacyHash = (stored: string) => !!stored && !stored.startsWith("$argon2");
