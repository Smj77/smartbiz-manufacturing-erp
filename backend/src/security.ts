import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";

const scryptAsync = (password: string, salt: Buffer | string, length: number, options: { N: number; r: number; p: number }) => new Promise<Buffer>((resolve, reject) => {
  scrypt(password, salt, length, options, (error, key) => error ? reject(error) : resolve(key as Buffer));
});

export function sha256(value: string) {
  return createHash("sha256").update(value).digest("hex");
}

export function newSessionToken() {
  return randomBytes(32).toString("base64url");
}

export async function hashPassword(password: string) {
  const salt = randomBytes(16);
  const derived = await scryptAsync(password, salt, 64, { N: 16384, r: 8, p: 1 }) as Buffer;
  return `scrypt$16384$8$1$${salt.toString("base64url")}$${derived.toString("base64url")}`;
}

export async function verifyPassword(password: string, encoded: string) {
  const [algorithm, nText, rText, pText, saltText, keyText] = encoded.split("$");
  if (algorithm !== "scrypt" || !saltText || !keyText) return false;
  const n = Number(nText);
  const r = Number(rText);
  const p = Number(pText);
  if (n !== 16384 || r !== 8 || p !== 1) return false;
  const expected = Buffer.from(keyText, "base64url");
  const actual = await scryptAsync(password, Buffer.from(saltText, "base64url"), expected.length, { N: n, r, p }) as Buffer;
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

export function passwordPolicy(password: string) {
  return password.length >= 12 && password.length <= 200
    && [/[a-z]/.test(password), /[A-Z]/.test(password), /\d/.test(password), /[^A-Za-z0-9]/.test(password)].filter(Boolean).length >= 3;
}

export function readCookie(header: string | undefined, name: string) {
  if (!header) return null;
  const entry = header.split(";").map((part) => part.trim()).find((part) => part.startsWith(`${name}=`));
  return entry ? decodeURIComponent(entry.slice(name.length + 1)) : null;
}

export const sessionCookie = (token: string, maxAgeSeconds: number, secure: boolean) =>
  `smartbiz_session=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSeconds}${secure ? "; Secure" : ""}`;

export const clearSessionCookie = (secure: boolean) =>
  `smartbiz_session=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure ? "; Secure" : ""}`;
