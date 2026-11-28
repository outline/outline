import {
  buildCollection,
  buildDocument,
  buildIntegration,
  buildUser,
} from "@server/test/factories";
import type { DocumentEvent } from "@server/types";
import SlackProcessor from "./SlackProcessor";

describe("SlackProcessor", () => {
  it("should not post a restricted document", async () => {
    const user = await buildUser();
    const collection = await buildCollection({
      userId: user.id,
      teamId: user.teamId,
    });
    await buildIntegration({
      teamId: user.teamId,
      collectionId: collection.id,
      settings: { url: "https://hooks.slack.com/services/test" },
    });
    const document = await buildDocument({
      userId: user.id,
      teamId: user.teamId,
      collectionId: collection.id,
      isPrivate: true,
    });
    const event: DocumentEvent = {
      name: "documents.publish",
      documentId: document.id,
      collectionId: collection.id,
      teamId: user.teamId,
      actorId: user.id,
      ip: "127.0.0.1",
    };

    // An unhandled request to Slack rejects, as there is no handler for it.
    await expect(new SlackProcessor().perform(event)).resolves.toBeUndefined();
  });
});
