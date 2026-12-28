import { CollectionPermission } from "@shared/types";
import { GroupMembership } from "@server/models";
import {
  buildCollection,
  buildGroup,
  buildGroupUser,
  buildUser,
} from "@server/test/factories";
import CollectionAddGroupNotificationsTask from "./CollectionAddGroupNotificationsTask";
import CollectionAddUserNotificationsTask from "./CollectionAddUserNotificationsTask";

const ip = "127.0.0.1";

describe("CollectionAddGroupNotificationsTask", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("should schedule a notification for group members except the actor", async () => {
    const schedule = vi.spyOn(
      CollectionAddUserNotificationsTask.prototype,
      "schedule"
    );
    const actor = await buildUser();
    const member = await buildUser({ teamId: actor.teamId });
    const group = await buildGroup({ teamId: actor.teamId });
    await buildGroupUser({ groupId: group.id, userId: member.id });
    await buildGroupUser({ groupId: group.id, userId: actor.id });
    const collection = await buildCollection({
      teamId: actor.teamId,
      userId: actor.id,
    });
    const membership = await GroupMembership.create({
      collectionId: collection.id,
      groupId: group.id,
      createdById: actor.id,
      permission: CollectionPermission.Read,
    });

    await new CollectionAddGroupNotificationsTask().perform({
      name: "collections.add_group",
      modelId: group.id,
      collectionId: collection.id,
      teamId: actor.teamId,
      actorId: actor.id,
      data: { isNew: true, membershipId: membership.id },
      ip,
    });

    expect(schedule).toHaveBeenCalledTimes(1);
    expect(schedule).toHaveBeenCalledWith(
      expect.objectContaining({
        name: "collections.add_user",
        userId: member.id,
        modelId: membership.id,
        collectionId: collection.id,
      })
    );
  });
});
