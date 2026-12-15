import { IntegrationService, IntegrationType } from "@shared/types";
import { IntegrationAuthentication } from "@server/models";
import {
  buildDocument,
  buildIntegration,
  buildUser,
} from "@server/test/factories";
import LinearBacklinksTask from "../tasks/LinearBacklinksTask";
import LinearProcessor from "./LinearProcessor";

const ip = "127.0.0.1";

describe("LinearProcessor", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it.each([
    [["read", "write"], 1],
    [["read", "issues:create"], 0],
  ])("with scopes %j should schedule %i tasks", async (scopes, count) => {
    const schedule = vi
      .spyOn(LinearBacklinksTask.prototype, "schedule")
      .mockResolvedValue({} as never);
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
});
