import { NextRequest, NextResponse } from "next/server";
import {
  getGoogleOAuthServerConfig,
  REFRESH_COOKIE_MAX_AGE_SECONDS,
  REFRESH_COOKIE_NAME,
  resolveGoogleUserProfile,
  sealRefreshPayload,
  unsealRefreshPayload,
} from "@/lib/serverAuth";

export const runtime = "nodejs";

async function handleRefresh(req: NextRequest) {
  const oauthCfg = getGoogleOAuthServerConfig();
  if (!oauthCfg) {
    return NextResponse.json({ enabled: false, authenticated: false });
  }

  const rawCookie = req.cookies.get(REFRESH_COOKIE_NAME)?.value;
  if (!rawCookie) {
    return NextResponse.json({ enabled: true, authenticated: false });
  }

  const saved = unsealRefreshPayload(rawCookie, oauthCfg.cookieSecret);
  if (!saved) {
    const res = NextResponse.json({ enabled: true, authenticated: false });
    res.cookies.delete(REFRESH_COOKIE_NAME);
    return res;
  }

  const params = new URLSearchParams({
    client_id: oauthCfg.clientId,
    client_secret: oauthCfg.clientSecret,
    refresh_token: saved.refreshToken,
    grant_type: "refresh_token",
  });

  const googleResp = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: params.toString(),
  });

  const tokenJson = (await googleResp.json()) as {
    access_token?: string;
    expires_in?: number;
    refresh_token?: string;
    error?: string;
  };

  if (!googleResp.ok || !tokenJson.access_token) {
    const res = NextResponse.json({ enabled: true, authenticated: false });
    if (tokenJson.error === "invalid_grant") {
      res.cookies.delete(REFRESH_COOKIE_NAME);
    }
    return res;
  }

  const profile =
    saved.userKey && saved.userKey !== "default_google_user"
      ? {
          userKey: saved.userKey,
          email: saved.email,
          displayName: saved.displayName,
        }
      : await resolveGoogleUserProfile(tokenJson.access_token);

  const res = NextResponse.json({
    enabled: true,
    authenticated: true,
    accessToken: tokenJson.access_token,
    expiresIn: Number(tokenJson.expires_in) || 3500,
    userKey: profile.userKey,
    email: profile.email,
    displayName: profile.displayName,
  });

  // Slide 180-day cookie expiration whenever refreshed (and save rotated refresh_token if issued)
  const sealed = sealRefreshPayload(
    {
      refreshToken: tokenJson.refresh_token || saved.refreshToken,
      userKey: profile.userKey,
      email: profile.email,
      displayName: profile.displayName,
    },
    oauthCfg.cookieSecret
  );
  res.cookies.set(REFRESH_COOKIE_NAME, sealed, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: REFRESH_COOKIE_MAX_AGE_SECONDS,
  });

  return res;
}

export async function GET(req: NextRequest) {
  return handleRefresh(req);
}

export async function POST(req: NextRequest) {
  return handleRefresh(req);
}
