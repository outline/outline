import { randomUUID } from "node:crypto";
import { MentionType } from "@shared/types";
import presentCollection from "@server/presenters/collection";
import { buildCollection } from "@server/test/factories";

describe("presentCollection", () => {
  const content = {
    type: "doc",
    content: [
      {
        type: "paragraph",
        content: [
          {
            type: "text",
            text: "hello",
            marks: [
              {
                type: "comment",
                attrs: {
                  id: "comment-id",
                  userId: "user-id",
                  resolved: false,
                  draft: false,
                },
              },
            ],
          },
        ],
      },
    ],
  };

  it("should remove comment marks when public", async () => {
    const collection = await buildCollection({ content });

    const result = await presentCollection(undefined, collection, {
      isPublic: true,
      shareId: "share-id",
    });

    expect(result.data).toEqual({
      type: "doc",
      content: [
        { type: "paragraph", content: [{ type: "text", text: "hello" }] },
      ],
    });
  });

  it("should keep comment marks when not public", async () => {
    const collection = await buildCollection({ content });

    const result = await presentCollection(undefined, collection);

    expect(result.data).toEqual(content);
  });

  describe("with a user mention", () => {
    const modelId = randomUUID();
    const actorId = randomUUID();
    const description = `@[Alan Kay](mention://${randomUUID()}/user/${modelId})`;
    const mentionContent = {
      type: "doc",
      content: [
        {
          type: "paragraph",
          content: [
            {
              type: "mention",
              attrs: {
                id: randomUUID(),
                type: MentionType.User,
                label: "Alan Kay",
                modelId,
                actorId,
              },
            },
          ],
        },
      ],
    };

    it("should only include the name when public", async () => {
      const collection = await buildCollection({
        content: mentionContent,
        description,
      });

      const result = await presentCollection(undefined, collection, {
        isPublic: true,
        shareId: "share-id",
        includeText: true,
      });

      const json = JSON.stringify(result);
      expect(json).not.toContain(modelId);
      expect(json).not.toContain(actorId);
      expect(JSON.stringify(result.data)).toContain("Alan Kay");
      expect(result.description).toEqual("@Alan Kay");

      await collection.reload();
      expect(collection.content).toEqual(mentionContent);
      expect(collection.description).toEqual(description);
    });

    it("should not change when not public", async () => {
      const collection = await buildCollection({
        content: mentionContent,
        description,
      });

      const result = await presentCollection(undefined, collection, {
        includeText: true,
      });

      expect(result.data).toEqual(mentionContent);
      expect(result.description).toEqual(description);
    });
  });
});
