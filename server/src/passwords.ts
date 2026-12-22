import bcrypt from "bcryptjs";
import { hash as argonHash, verify as argonVerify } from "@node-rs/argon2";

/** Argon2id for new hashes; legacy bcrypt hashes still verify and are
 *  upgraded on next successful login / password change. */
export async function hashPassword(password: string): Promise<string> {
  return argonHash(String(password).slice(0, 256));
}
export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const pw = String(password || "").slice(0, 256);
  if (!stored) return false;
  try {
    if (stored.startsWith("$argon2")) return await argonVerify(stored, pw);
    return await bcrypt.compare(pw, stored);
  } catch { return false; }
}
export const isLegacyHash = (stored: string) => !!stored && !stored.startsWith("$argon2");
