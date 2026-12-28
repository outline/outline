import {
  IntegrationService,
  IntegrationType,
  NotificationEventType,
} from "@shared/types";
import type { BaseChatProvider } from "@server/chat/BaseChatProvider";
import { ChatService } from "@server/chat/ChatService";
import {
  Event,
  Integration,
  Notification,
  UserMembership,
} from "@server/models";
import { buildDocument, buildUser } from "@server/test/factories";
import ChatPostDocumentTask from "./ChatPostDocumentTask";

const setup = async () => {
  const provider = ChatService.getProvider(IntegrationService.Slack);
  if (!provider) {
    throw new Error("Slack provider is not registered");
  }
  const postMessage = vi.spyOn(provider as BaseChatProvider, "postMessage");
  const user = await buildUser();
  const document = await buildDocument({
    teamId: user.teamId,
    userId: user.id,
  });
  const integration = await Integration.create<
    Integration<IntegrationType.Post>
  >({
    service: IntegrationService.Slack,
    type: IntegrationType.Post,
    userId: user.id,
    teamId: user.teamId,
    collectionId: document.collectionId,
    events: ["documents.publish"],
    settings: {
      url: "https://hooks.slack.com/x",
      channel: "x",
      channelId: "x",
    },
  });
  const props = {
    integrationId: integration.id,
    documentId: document.id,
    eventName: "documents.publish" as const,
  };
  const findNotifications = () =>
    Notification.unscoped().findAll({
      where: {
        userId: user.id,
        event: NotificationEventType.DisconnectIntegration,
      },
    });
  return { postMessage, findNotifications, user, document, integration, props };
};

afterEach(() => {
  vi.restoreAllMocks();
});

describe("ChatPostDocumentTask", () => {
  it("should post the document to the channel", async () => {
    const { postMessage, document, integration, props } = await setup();
    postMessage.mockResolvedValue(true);

    await new ChatPostDocumentTask().perform(props);

    expect(postMessage).toHaveBeenCalledTimes(1);
    const [postedIntegration, message] = postMessage.mock.calls[0];
    expect(postedIntegration.id).toEqual(integration.id);
    expect(message.text).toContain("published");
    expect(message.cards[0].title).toEqual(document.displayTitle);
    expect(await Integration.findByPk(integration.id)).not.toBeNull();
  });

  it("should reject when the post fails, so that the queue retries", async () => {
    const { postMessage, integration, props } = await setup();
    postMessage.mockRejectedValue(new Error("Channel unavailable"));

    await expect(new ChatPostDocumentTask().perform(props)).rejects.toThrow(
      "Channel unavailable"
    );
    expect(await Integration.findByPk(integration.id)).not.toBeNull();
  });

  it("should disconnect and notify once when the channel is gone", async () => {
    const { postMessage, findNotifications, document, integration, props } =
      await setup();
    postMessage.mockResolvedValue(false);

    await Promise.all([
      new ChatPostDocumentTask().perform(props),
      new ChatPostDocumentTask().perform(props),
    ]);

    expect(await Integration.findByPk(integration.id)).toBeNull();
    expect(
      await Event.count({
        where: { name: "integrations.delete", modelId: integration.id },
      })
    ).toEqual(1);
    const notifications = await findNotifications();
    expect(notifications).toHaveLength(1);
    expect(notifications[0].collectionId).toEqual(document.collectionId);
    expect(notifications[0].data).toEqual({
      service: IntegrationService.Slack,
      serviceName: "Slack",
    });
  });

  it("should not notify a suspended user when the channel is gone", async () => {
    const { postMessage, findNotifications, user, integration, props } =
      await setup();
    postMessage.mockResolvedValue(false);
    await user.update({ suspendedAt: new Date() });

    await new ChatPostDocumentTask().perform(props);

    expect(await Integration.findByPk(integration.id)).toBeNull();
    expect(await findNotifications()).toHaveLength(0);
  });

  it("should not notify a user that lost access to the collection", async () => {
    const { postMessage, findNotifications, document, integration, props } =
      await setup();
    postMessage.mockResolvedValue(false);
    const collection = await document.$get("collection");
    await collection?.update({ permission: null });
    await UserMembership.destroy({
      where: { collectionId: document.collectionId },
    });

    await new ChatPostDocumentTask().perform(props);

    expect(await Integration.findByPk(integration.id)).toBeNull();
    expect(await findNotifications()).toHaveLength(0);
  });
});
