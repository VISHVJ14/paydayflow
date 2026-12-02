import { NextRequest, NextResponse } from "next/server";
import {
  getGoogleOAuthServerConfig,
  REFRESH_COOKIE_MAX_AGE_SECONDS,
  REFRESH_COOKIE_NAME,
  resolveGoogleUserProfile,
  sealRefreshPayload,
} from "@/lib/serverAuth";

export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  const oauthCfg = getGoogleOAuthServerConfig();
  if (!oauthCfg) {
    return NextResponse.json({ enabled: false, error: "Server offline auth not configured" }, { status: 400 });
  }

  let body: { code?: string };
  try {
    body = (await req.json()) as { code?: string };
  } catch {
    return NextResponse.json({ error: "Invalid request JSON" }, { status: 400 });
  }

  const code = (body.code || "").trim();
  if (!code) {
    return NextResponse.json({ error: "Missing authorization code" }, { status: 400 });
  }

  const tokenParams = new URLSearchParams({
    code,
    client_id: oauthCfg.clientId,
    client_secret: oauthCfg.clientSecret,
    redirect_uri: "postmessage",
    grant_type: "authorization_code",
  });

  const googleResp = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: tokenParams.toString(),
  });

  const tokenJson = (await googleResp.json()) as {
    access_token?: string;
    expires_in?: number;
    refresh_token?: string;
    error?: string;
    error_description?: string;
  };

  if (!googleResp.ok || !tokenJson.access_token) {
    return NextResponse.json(
      { error: tokenJson.error_description || tokenJson.error || "Token exchange failed" },
      { status: 401 }
    );
  }

  const profile = await resolveGoogleUserProfile(tokenJson.access_token);
  const res = NextResponse.json({
    enabled: true,
    accessToken: tokenJson.access_token,
    expiresIn: Number(tokenJson.expires_in) || 3500,
    userKey: profile.userKey,
    email: profile.email,
    displayName: profile.displayName,
    hasRefreshToken: Boolean(tokenJson.refresh_token),
  });

  if (tokenJson.refresh_token) {
    const sealed = sealRefreshPayload(
      {
        refreshToken: tokenJson.refresh_token,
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
  }

  return res;
}
