import { describe, expect, it } from "vitest";
import { extractSpreadsheetId } from "@/lib/googleApi";
import { sealRefreshPayload, unsealRefreshPayload } from "@/lib/serverAuth";

describe("googleApi helpers", () => {
  it("extracts spreadsheet ID from full Google Sheets URLs and raw IDs", () => {
    expect(
      extractSpreadsheetId(
        "https://docs.google.com/spreadsheets/d/1nHlvMhPywNiC767yEZy8WD-4e3LhMvNSWiYZccJAewg/edit#gid=0"
      )
    ).toBe("1nHlvMhPywNiC767yEZy8WD-4e3LhMvNSWiYZccJAewg");

    expect(extractSpreadsheetId("1nHlvMhPywNiC767yEZy8WD-4e3LhMvNSWiYZccJAewg")).toBe(
      "1nHlvMhPywNiC767yEZy8WD-4e3LhMvNSWiYZccJAewg"
    );

    expect(extractSpreadsheetId("not-valid")).toBeNull();
  });

  it("seals and unseals AES-256-GCM refresh-token payloads securely", () => {
    const secret = "test-cookie-secret-key";
    const payload = {
      refreshToken: "1//0g_test_refresh_token",
      userKey: "sub-123",
      email: "user@example.com",
      displayName: "Vishnu",
    };

    const sealed = sealRefreshPayload(payload, secret);
    expect(sealed.split(".")).toHaveLength(3);
    expect(sealed).not.toContain("1//0g_test_refresh_token");

    expect(unsealRefreshPayload(sealed, secret)).toEqual(payload);
    expect(unsealRefreshPayload(sealed, "wrong-secret")).toBeNull();
    expect(unsealRefreshPayload(`${sealed}tamper`, secret)).toBeNull();
  });
});
