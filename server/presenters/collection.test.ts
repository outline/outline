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
});
