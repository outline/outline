import type { Emoji as RawEmoji } from "@emoji-mart/data";
import {
  getEmojiId,
  getEmojiSearchTerms,
  getLocalizedEmojiTerms,
  search,
} from "./emoji";

const emoji = (overrides: Partial<RawEmoji>): RawEmoji => ({
  id: "id",
  name: "Name",
  keywords: [],
  skins: [{ unified: "1f600", native: "😀" }],
  version: 1,
  ...overrides,
});

describe("getEmojiSearchTerms", () => {
  it("includes the id, name words, keywords, emoticons and natives", () => {
    expect([
      ...getEmojiSearchTerms(
        emoji({
          id: "grinning",
          name: "Grinning Face",
          keywords: ["smile", "happy", ":D"],
          emoticons: [":D"],
          skins: [
            { unified: "1f600", native: "😀" },
            { unified: "1f600-1f3fb", native: "😀🏻" },
          ],
        })
      ),
    ]).toEqual(["grinning", "face", "smile", "happy", ":d", "😀", "😀🏻"]);
  });

  it("splits the name and keywords on hyphens, underscores, pipes and whitespace", () => {
    expect([
      ...getEmojiSearchTerms(
        emoji({ name: "A-b_c|d  E", keywords: ["office-worker", "", " "] })
      ),
    ]).toEqual([
      "id",
      "a",
      "b",
      "c",
      "d",
      "e",
      "office-worker",
      "office",
      "worker",
      "😀",
    ]);
  });
});

describe("search", () => {
  it("finds an emoji by keyword", () => {
    const ids = search({ query: "smile" }).map(({ id }) => id);
    expect(ids).toContain("grinning");
  });

  it("finds an emoji by emoticon", () => {
    const ids = search({ query: ":D" }).map(({ id }) => id);
    expect(ids).toContain("grinning");
  });

  it("does not match characters that are not at the start of a word", () => {
    const ids = search({ query: "ace" }).map(({ id }) => id);
    expect(ids).not.toContain("grinning");
  });

  it("requires every query word to match", () => {
    const ids = search({ query: "cat face" }).map(({ id }) => id);
    expect(ids).toContain("cat");
    expect(ids).not.toContain("grinning");
  });

  it("ranks exact word matches above prefix matches", () => {
    const ids = search({ query: "pet" }).map(({ id }) => id);
    expect(ids.indexOf("cat")).toBeLessThan(ids.indexOf("petri_dish"));
  });
});

describe("getLocalizedEmojiTerms", () => {
  it("adds lowercase labels and tags to the English terms", () => {
    const terms = getLocalizedEmojiTerms(
      [
        {
          label: "Lächelndes Gesicht",
          tags: ["Fröhlich"],
          unicode: "\u263A\uFE0F",
        },
      ],
      "de-DE"
    ).get("relaxed");

    expect([...(terms ?? [])]).toEqual(
      expect.arrayContaining([
        "relaxed",
        "lächelndes gesicht",
        "lächelndes",
        "gesicht",
        "fröhlich",
      ])
    );
  });

  it("splits words in languages without spaces", () => {
    const terms = getLocalizedEmojiTerms(
      [{ label: "ネコの顔", tags: ["子猫"], unicode: "🐱" }],
      "ja-JP"
    ).get("cat");

    expect([...(terms ?? [])]).toEqual(
      expect.arrayContaining(["ネコの顔", "顔", "子猫"])
    );
  });

  it("skips emoji that are not in the dataset", () => {
    const terms = getLocalizedEmojiTerms(
      [{ label: "unbekannt", unicode: "\u{10FFFF}" }],
      "de-DE"
    );
    expect(terms.size).toBe(0);
  });
});

describe("search with localized terms", () => {
  const localizedTerms = getLocalizedEmojiTerms(
    [{ label: "Katzengesicht", tags: ["Katze", "Haustier"], unicode: "🐱" }],
    "de-DE"
  );

  it("finds an emoji by a localized keyword prefix", () => {
    const ids = search({ query: "katz", localizedTerms }).map(({ id }) => id);
    expect(ids).toContain("cat");
  });

  it("still finds emoji by English keyword", () => {
    const ids = search({ query: "smile", localizedTerms }).map(({ id }) => id);
    expect(ids).toContain("grinning");
  });
});

describe("getEmojiId", () => {
  it("finds the id from the native emoji", () => {
    expect(getEmojiId("😀")).toBe("grinning");
  });

  it("finds the id from a skin variant", () => {
    expect(getEmojiId("👋🏻")).toBe("wave");
  });

  it("finds the id without a variation selector", () => {
    expect(getEmojiId("\u2764")).toBe("heart");
  });
});
