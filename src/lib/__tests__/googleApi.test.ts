import { describe, expect, it } from "vitest";
import { extractSpreadsheetId } from "@/lib/googleApi";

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
});
