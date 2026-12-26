import type { ChatCard } from "@server/chat/types";
import { DiscordMessageHelper } from "./DiscordMessageHelper";

const card = (overrides: Partial<ChatCard> = {}): ChatCard => ({
  title: "Title",
  url: "https://app.outline.dev/doc/title-abc",
  text: "Summary",
  ...overrides,
});

describe("DiscordMessageHelper", () => {
  describe("toPayload", () => {
    it("should put the context above the text as subtext", () => {
      const payload = DiscordMessageHelper.toPayload({
        context: "Answer to “*why*”",
        text: "**Because**",
        visibility: "conversation",
        cards: [],
      });

      expect(payload.content).toEqual("-# Answer to “\\*why\\*”\n**Because**");
      expect(payload.flags).toBeUndefined();
      expect(payload.embeds).toBeUndefined();
    });

    it("should mark ephemeral messages and never notify mentions", () => {
      const payload = DiscordMessageHelper.toPayload({
        text: "@everyone",
        visibility: "ephemeral",
        cards: [],
      });

      expect(payload.flags).toEqual(64);
      expect(payload.allowed_mentions).toEqual({ parse: [] });
    });

    it("should convert cards to embeds", () => {
      const timestamp = new Date("2026-01-01T00:00:00.000Z");
      const payload = DiscordMessageHelper.toPayload({
        text: "",
        visibility: "ephemeral",
        cards: [card({ color: "#FF0000", footer: "Engineering", timestamp })],
      });

      expect(payload.content).toEqual("");
      expect(payload.embeds).toEqual([
        {
          title: "Title",
          url: "https://app.outline.dev/doc/title-abc",
          description: "Summary",
          color: 0xff0000,
          footer: { text: "Engineering" },
          timestamp: "2026-01-01T00:00:00.000Z",
        },
      ]);
    });

    it("should keep embeds within the total length limit", () => {
      const cards = Array.from({ length: 12 }, () =>
        card({ text: "a".repeat(4000) })
      );
      const payload = DiscordMessageHelper.toPayload({
        text: "",
        visibility: "ephemeral",
        cards,
      });

      expect(payload.embeds).toHaveLength(10);
      const total = (payload.embeds ?? []).reduce(
        (sum, embed) =>
          sum + (embed.title?.length ?? 0) + (embed.description?.length ?? 0),
        0
      );
      expect(total).toBeLessThanOrEqual(6000);
    });

    it("should convert card actions to a select menu", () => {
      const payload = DiscordMessageHelper.toPayload({
        text: "",
        visibility: "ephemeral",
        cards: [
          card({
            title: "One",
            footer: "Team A",
            actions: [{ id: "postDocument", label: "Post", value: "doc-1" }],
          }),
          card({
            title: "Two",
            actions: [{ id: "postDocument", label: "Post", value: "doc-2" }],
          }),
        ],
      });

      expect(payload.components).toEqual([
        {
          type: 1,
          components: [
            {
              type: 3,
              custom_id: "postDocument",
              placeholder: "Post",
              options: [
                { label: "One", description: "Team A", value: "doc-1" },
                { label: "Two", description: undefined, value: "doc-2" },
              ],
            },
          ],
        },
      ]);
    });

    it("should convert message actions to buttons", () => {
      const payload = DiscordMessageHelper.toPayload({
        text: "Answer",
        visibility: "ephemeral",
        cards: [],
        actions: [{ id: "postAnswer", label: "Post", value: "query-1" }],
      });

      expect(payload.components).toEqual([
        {
          type: 1,
          components: [
            {
              type: 2,
              style: 1,
              label: "Post",
              custom_id: "postAnswer:query-1",
            },
          ],
        },
      ]);
    });

    it("should leave out components when asked", () => {
      const payload = DiscordMessageHelper.toPayload(
        {
          text: "Answer",
          visibility: "conversation",
          cards: [],
          actions: [{ id: "postAnswer", label: "Post", value: "query-1" }],
        },
        { components: false }
      );

      expect(payload.components).toBeUndefined();
    });

    it("should shorten long text", () => {
      const payload = DiscordMessageHelper.toPayload({
        text: "a".repeat(3000),
        visibility: "ephemeral",
        cards: [],
      });

      expect(payload.content).toHaveLength(2000);
    });
  });

  describe("truncate", () => {
    it("should not change short text", () => {
      expect(DiscordMessageHelper.truncate("short", 10)).toEqual("short");
    });

    it("should not cut inside a link", () => {
      expect(
        DiscordMessageHelper.truncate("See [the doc](https://a.com/x)", 20)
      ).toEqual("See…");
    });

    it("should not leave a trailing escape character", () => {
      expect(DiscordMessageHelper.truncate("abcd\\*efgh", 6)).toEqual("abcd…");
    });
  });

  describe("actionFromComponent", () => {
    it("should parse a button", () => {
      expect(DiscordMessageHelper.actionFromComponent("postAnswer:q1")).toEqual(
        { action: "postAnswer", value: "q1" }
      );
    });

    it("should parse a select menu", () => {
      expect(
        DiscordMessageHelper.actionFromComponent("postDocument", ["doc-1"])
      ).toEqual({ action: "postDocument", value: "doc-1" });
    });

    it("should reject unknown actions", () => {
      expect(
        DiscordMessageHelper.actionFromComponent("delete:doc-1")
      ).toBeUndefined();
      expect(
        DiscordMessageHelper.actionFromComponent("postDocument", [])
      ).toBeUndefined();
    });
  });
});
