import { createHmac, timingSafeEqual } from "node:crypto";
import { env } from "./env";
import { AppError } from "./errors";

// Short-lived signed tokens (JWT, HS256) shared with the invoice reader (Part 4).
// Each direction has its own issuer and audience, so one can't be used as the other.

const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
const HEADER = encode({ alg: "HS256", typ: "JWT" });
const sign = (text: string, secret: string) => createHmac("sha256", secret).update(text).digest();

export type Entry = { store_id: string; store_name: string; sub: string; name: string; role: string };

/** Lets one person into the reader. Works for a minute; the reader swaps it for its own session. */
export function entryToken(entry: Entry, secret: string, now = Date.now()): string {
  const iat = Math.floor(now / 1000);
  const text = `${HEADER}.${encode({ ...entry, iss: "store-app", aud: "invoice-reader-entry", iat, exp: iat + 60 })}`;
  return `${text}.${sign(text, secret).toString("base64url")}`;
}

/** Checks a token the reader sent and returns the one store it is for. */
export function storeFromReaderToken(token: string, now = Date.now()): string {
  const refused = new AppError("unauthorized", "This token is not valid.");
  const secret = env().INVOICE_READER_SECRET;
  const [header, body, signature, ...rest] = token.split(".");
  if (!secret || !header || !body || !signature || rest.length) throw refused;
  // The signature is always checked as HS256, whatever the header claims.
  const expected = sign(`${header}.${body}`, secret);
  const given = Buffer.from(signature, "base64url");
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) throw refused;
  let claims: Record<string, unknown>;
  try {
    claims = JSON.parse(Buffer.from(body, "base64url").toString());
  } catch {
    throw refused;
  }
  const { iss, aud, exp, store_id } = claims;
  if (iss !== "invoice-reader" || aud !== "store-app" || typeof exp !== "number" || exp * 1000 <= now || typeof store_id !== "string") throw refused;
  return store_id;
}
