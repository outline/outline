import { Op } from "sequelize";
import { IntegrationType, NotificationEventType } from "@shared/types";
import type { BaseChatProvider } from "@server/chat/BaseChatProvider";
import { ChatMessageHelper } from "@server/chat/ChatMessageHelper";
import { ChatService } from "@server/chat/ChatService";
import { createContext } from "@server/context";
import Logger from "@server/logging/Logger";
import {
  Collection,
  Document,
  Integration,
  Notification,
  Team,
  User,
} from "@server/models";
import { can } from "@server/policies";
import { sequelize } from "@server/storage/database";
import { BaseTask } from "./base/BaseTask";

interface Props {
  /** The post integration of the channel. */
  integrationId: string;
  /** The document that changed. */
  documentId: string;
  /** The change to post. */
  eventName: "documents.publish" | "documents.update";
}

/**
 * Posts a document change to one chat channel. Each channel has its own
 * task, so a failed post is retried without a second post to other channels.
 */
export default class ChatPostDocumentTask extends BaseTask<Props> {
  public async perform({ integrationId, documentId, eventName }: Props) {
    const integration = await Integration.findOne({
      where: { id: integrationId, type: IntegrationType.Post },
    });
    const provider = integration
      ? ChatService.getProvider(integration.service)
      : undefined;
    if (!integration || !provider) {
      return;
    }

    const document = await Document.findByPk(documentId);
    if (!document?.publishedAt) {
      return;
    }
    const team = await Team.findByPk(document.teamId, { rejectOnEmpty: true });

    const text =
      eventName === "documents.publish"
        ? `${document.createdBy.name} published "${document.displayTitle}"`
        : `${document.updatedBy.name} updated "${document.displayTitle}"`;

    const posted = await provider.postMessage(
      integration as Integration<IntegrationType.Post>,
      {
        text: ChatMessageHelper.escape(text),
        visibility: "conversation",
        cards: [
          ChatMessageHelper.documentCard(document, team, document.collection),
        ],
      }
    );

    if (!posted) {
      await this.disconnect(integration, provider);
    }
  }

  /**
   * Deletes an integration whose channel can no longer receive messages, and
   * notifies the user that connected it.
   */
  private async disconnect({ id }: Integration, provider: BaseChatProvider) {
    await sequelize.transaction(async (transaction) => {
      // The lock ensures that only one of several concurrent tasks notifies.
      const integration = await Integration.findByPk(id, {
        transaction,
        lock: transaction.LOCK.NO_KEY_UPDATE,
      });
      if (!integration) {
        return;
      }

      await integration.destroyWithCtx(
        createContext({ authType: null, transaction })
      );
      Logger.info("task", "Disconnected integration with a dead channel", {
        integrationId: id,
        service: provider.service,
      });

      const { userId, collectionId } = integration;
      const user = await User.findOne({
        where: { id: userId, suspendedAt: { [Op.is]: null } },
        transaction,
      });
      if (!user || !collectionId) {
        return;
      }

      const collection = await Collection.findByPk(collectionId, {
        userId,
        transaction,
      });
      if (!can(user, "read", collection)) {
        return;
      }

      await Notification.create(
        {
          event: NotificationEventType.DisconnectIntegration,
          userId,
          actorId: userId,
          teamId: user.teamId,
          collectionId,
          data: { service: provider.service, serviceName: provider.name },
        },
        { transaction }
      );
    });
  }
}
