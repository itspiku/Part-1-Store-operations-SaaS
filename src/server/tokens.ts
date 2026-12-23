import { createHash, randomBytes } from "node:crypto";

/** A secret that can't be guessed, for invitation links and API keys. */
export const newToken = () => randomBytes(32).toString("base64url");

/** What is stored instead of the secret. The secrets are random, so a fast hash is enough. */
export const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");
