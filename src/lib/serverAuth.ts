import crypto from "node:crypto";

export const REFRESH_COOKIE_NAME = "paydayflow_rt";
export const REFRESH_COOKIE_MAX_AGE_SECONDS = 60 * 60 * 24 * 180; // 180 days

export interface StoredRefreshCookiePayload {
  refreshToken: string;
  userKey?: string;
  email?: string;
  displayName?: string;
}

/**
 * Returns Google OAuth client credentials when backend offline refresh is configured.
 */
export function getGoogleOAuthServerConfig(): {
  clientId: string;
  clientSecret: string;
  cookieSecret: string;
} | null {
  const clientId = (
    process.env.GOOGLE_CLIENT_ID ||
    process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID ||
    ""
  ).trim();
  const clientSecret = (process.env.GOOGLE_CLIENT_SECRET || "").trim();
  if (!clientId || !clientSecret) return null;
  const cookieSecret = (process.env.AUTH_COOKIE_SECRET || clientSecret).trim();
  return { clientId, clientSecret, cookieSecret };
}

function deriveAesKey(secret: string): Buffer {
  return crypto.createHash("sha256").update(`paydayflow-cookie:${secret}`).digest();
}

/**
 * Encrypts a JSON-serializable refresh-token payload into a compact AES-256-GCM string.
 */
export function sealRefreshPayload(
  payload: StoredRefreshCookiePayload,
  secret: string
): string {
  const key = deriveAesKey(secret);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const plaintext = Buffer.from(JSON.stringify(payload), "utf8");
  const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString("base64url")}.${tag.toString("base64url")}.${encrypted.toString("base64url")}`;
}

/**
 * Decrypts and validates an encrypted refresh-token cookie string; returns null on tamper/error.
 */
export function unsealRefreshPayload(
  token: string,
  secret: string
): StoredRefreshCookiePayload | null {
  try {
    const parts = token.split(".");
    if (parts.length !== 3) return null;
    const [ivB64, tagB64, dataB64] = parts;
    const iv = Buffer.from(ivB64, "base64url");
    const tag = Buffer.from(tagB64, "base64url");
    const data = Buffer.from(dataB64, "base64url");
    const decipher = crypto.createDecipheriv("aes-256-gcm", deriveAesKey(secret), iv);
    decipher.setAuthTag(tag);
    const decrypted = Buffer.concat([decipher.update(data), decipher.final()]);
    const parsed = JSON.parse(decrypted.toString("utf8")) as StoredRefreshCookiePayload;
    if (!parsed || typeof parsed.refreshToken !== "string" || !parsed.refreshToken) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export async function resolveGoogleUserProfile(accessToken: string): Promise<{
  userKey: string;
  email?: string;
  displayName?: string;
}> {
  try {
    const infoResp = await fetch(
      `https://oauth2.googleapis.com/tokeninfo?access_token=${encodeURIComponent(accessToken)}`
    );
    if (infoResp.ok) {
      const info = (await infoResp.json()) as { sub?: string; email?: string };
      if (info.sub) {
        return { userKey: info.sub, email: info.email };
      }
    }
  } catch {
    // fallback to Drive about
  }

  try {
    const aboutResp = await fetch(
      "https://www.googleapis.com/drive/v3/about?fields=user(permissionId,displayName,emailAddress)",
      { headers: { Authorization: `Bearer ${accessToken}` } }
    );
    if (aboutResp.ok) {
      const data = (await aboutResp.json()) as {
        user?: { permissionId?: string; displayName?: string; emailAddress?: string };
      };
      if (data.user?.permissionId) {
        return {
          userKey: data.user.permissionId,
          displayName: data.user.displayName,
          email: data.user.emailAddress,
        };
      }
    }
  } catch {
    // ignore
  }

  return { userKey: "default_google_user" };
}
