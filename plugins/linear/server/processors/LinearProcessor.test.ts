import { IntegrationService, IntegrationType } from "@shared/types";
import { IntegrationAuthentication } from "@server/models";
import {
  buildCollection,
  buildDocument,
  buildIntegration,
  buildUser,
} from "@server/test/factories";
import LinearBacklinksTask from "../tasks/LinearBacklinksTask";
import LinearProcessor from "./LinearProcessor";

const ip = "127.0.0.1";

const linearContent = {
  type: "doc",
  content: [
    {
      type: "paragraph",
      content: [
        {
          type: "mention",
          attrs: {
            id: "mention",
            type: "issue",
            modelId: "mention",
            label: "ACM-1",
            href: "https://linear.app/acme/issue/ACM-1/title",
          },
        },
      ],
    },
  ],
};

const setup = async (scopes = ["read", "write"]) => {
  const user = await buildUser();
  const authentication = await IntegrationAuthentication.create({
    service: IntegrationService.Linear,
    userId: user.id,
    teamId: user.teamId,
    token: "token",
    scopes,
  });
  await buildIntegration({
    teamId: user.teamId,
    authenticationId: authentication.id,
    service: IntegrationService.Linear,
    type: IntegrationType.Embed,
    events: [],
    settings: {},
  });
  return user;
};

describe("LinearProcessor", () => {
  let schedule: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    schedule = vi
      .spyOn(LinearBacklinksTask.prototype, "schedule")
      .mockResolvedValue({} as never);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it.each([
    [["read", "write"], 1],
    [["read", "issues:create"], 0],
  ])("with scopes %j should schedule %i tasks", async (scopes, count) => {
    const user = await setup(scopes);
    const document = await buildDocument({
      teamId: user.teamId,
      userId: user.id,
    });

    await new LinearProcessor().perform({
      name: "documents.publish",
      documentId: document.id,
      collectionId: document.collectionId ?? "",
      teamId: document.teamId,
      actorId: user.id,
      ip,
    });

    expect(schedule).toHaveBeenCalledTimes(count);
  });

  it("should schedule child documents that mention Linear on delete", async () => {
    const user = await setup();
    const parent = await buildDocument({
      teamId: user.teamId,
      userId: user.id,
    });
    const child = await buildDocument({
      teamId: user.teamId,
      userId: user.id,
      collectionId: parent.collectionId,
      parentDocumentId: parent.id,
      content: linearContent,
    });
    await buildDocument({
      teamId: user.teamId,
      userId: user.id,
      collectionId: parent.collectionId,
      parentDocumentId: parent.id,
    });

    await new LinearProcessor().perform({
      name: "documents.delete",
      documentId: parent.id,
      collectionId: parent.collectionId ?? "",
      teamId: parent.teamId,
      actorId: user.id,
      ip,
    });

    expect(schedule).toHaveBeenCalledTimes(2);
    expect(schedule).toHaveBeenCalledWith({ documentId: child.id });
  });

  it("should schedule documents that mention Linear on collection delete", async () => {
    const user = await setup();
    const collection = await buildCollection({
      teamId: user.teamId,
      userId: user.id,
    });
    const document = await buildDocument({
      teamId: user.teamId,
      userId: user.id,
      collectionId: collection.id,
      content: linearContent,
    });
    await buildDocument({
      teamId: user.teamId,
      userId: user.id,
      collectionId: collection.id,
    });

    await new LinearProcessor().perform({
      name: "collections.delete",
      collectionId: collection.id,
      teamId: user.teamId,
      actorId: user.id,
      ip,
    });

    expect(schedule).toHaveBeenCalledTimes(1);
    expect(schedule).toHaveBeenCalledWith({ documentId: document.id });
  });
});
