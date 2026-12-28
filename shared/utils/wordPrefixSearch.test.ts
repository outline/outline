import { wordPrefixSearch } from "./wordPrefixSearch";

const items = [
  { id: "education", terms: ["education", "school"] },
  { id: "catalog", terms: ["catalog", "list"] },
  { id: "cat", terms: ["cat", "pet"] },
];
const getTerms = (item: (typeof items)[number]) => item.terms;
const searchIds = (query: string) =>
  wordPrefixSearch(items, query, getTerms).map(({ id }) => id);

describe("wordPrefixSearch", () => {
  it("matches the start of a term only", () => {
    expect(searchIds("cat")).toEqual(["cat", "catalog"]);
    expect(searchIds("tion")).toEqual([]);
  });

  it("requires every query word to match", () => {
    expect(searchIds("cat pet")).toEqual(["cat"]);
    expect(searchIds("cat school")).toEqual([]);
  });

  it("ignores case and extra whitespace", () => {
    expect(searchIds("  CAT  ")).toEqual(["cat", "catalog"]);
  });

  it("returns every item for an empty query", () => {
    expect(searchIds(" ")).toEqual(["education", "catalog", "cat"]);
  });
});
