import { NotificationEventType } from "@shared/types";
import type { User } from "@server/models";
import { Notification } from "@server/models";
import {
  buildCollection,
  buildGuestUser,
  buildUser,
} from "@server/test/factories";
import CollectionCreatedNotificationsTask from "./CollectionCreatedNotificationsTask";

const ip = "127.0.0.1";

describe("CollectionCreatedNotificationsTask", () => {
  const perform = (collectionId: string, teamId: string, actorId: string) =>
    new CollectionCreatedNotificationsTask().perform({
      name: "collections.create",
      modelId: collectionId,
      collectionId,
      teamId,
      actorId,
      ip,
    });

  const subscribe = async (user: User): Promise<void> => {
    user.setNotificationEventType(NotificationEventType.CreateCollection);
    await user.save();
  };

  it("should notify subscribed members", async () => {
    const actor = await buildUser();
    const member = await buildUser({ teamId: actor.teamId });
    await subscribe(member);
    const collection = await buildCollection({
      teamId: actor.teamId,
      createdById: actor.id,
    });

    await perform(collection.id, actor.teamId, actor.id);

    expect(await Notification.count({ where: { userId: member.id } })).toBe(1);
  });

  it("should not notify subscribed guests", async () => {
    const actor = await buildUser();
    const guest = await buildGuestUser({ teamId: actor.teamId });
    await subscribe(guest);
    const collection = await buildCollection({
      teamId: actor.teamId,
      createdById: actor.id,
    });

    await perform(collection.id, actor.teamId, actor.id);

    expect(await Notification.count({ where: { userId: guest.id } })).toBe(0);
  });
});
