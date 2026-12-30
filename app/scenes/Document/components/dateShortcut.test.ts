import {
  getCurrentDateAsString,
  getCurrentDateTimeAsString,
  getCurrentTimeAsString,
} from "@shared/utils/date";
import { matchDateShortcut } from "./dateShortcut";

describe("matchDateShortcut", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 30, 9, 30));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("should match only the shortcut at the end of the text", () => {
    expect(matchDateShortcut("Weekly sync /date ")).toEqual({
      shortcut: "/date ",
      replacement: `${getCurrentDateAsString()} `,
    });
    expect(matchDateShortcut("Weekly sync /time")).toEqual({
      shortcut: "/time",
      replacement: getCurrentTimeAsString(),
    });
    expect(matchDateShortcut("Weekly sync /datetime")).toEqual({
      shortcut: "/datetime",
      replacement: getCurrentDateTimeAsString(),
    });
  });

  it.each(["/date ", "Weekly /date\u00a0", "(/date ", "会議/date "])(
    "should match %j",
    (text) => {
      expect(matchDateShortcut(text)).toBeDefined();
    }
  );

  it.each(["", "/date", "/dates ", "a/date ", "a/time", "/time off"])(
    "should not match %j",
    (text) => {
      expect(matchDateShortcut(text)).toBeUndefined();
    }
  );
});
