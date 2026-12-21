import { IconLibrary } from "./IconLibrary";
import { iconNames } from "./IconNames";

describe("IconNames", () => {
  it("stays in sync with IconLibrary.mapping", () => {
    expect(Object.keys(IconLibrary.mapping)).toEqual([...iconNames]);
  });
});

describe("findIcons", () => {
  it("matches the words of an icon name", () => {
    expect(IconLibrary.findIcons("cap")).toContain("academicCap");
    expect(IconLibrary.findIcons("academic cap")).toContain("academicCap");
  });
});
