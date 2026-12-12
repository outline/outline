import {
  buildComment,
  buildDocument,
  buildGroup,
  buildUser,
} from "@server/test/factories";
import CommentCreatedNotificationsTask from "../tasks/CommentCreatedNotificationsTask";
import DocumentAddUserNotificationsTask from "../tasks/DocumentAddUserNotificationsTask";
import GroupUserNotificationsTask from "../tasks/GroupUserNotificationsTask";
import NotificationsProcessor from "./NotificationsProcessor";

const ip = "127.0.0.1";

describe("NotificationsProcessor", () => {
  describe("group membership", () => {
    let schedule: ReturnType<typeof vi.spyOn>;

    beforeEach(() => {
      schedule = vi.spyOn(GroupUserNotificationsTask.prototype, "schedule");
    });

    afterEach(() => {
      schedule.mockRestore();
    });

    it("should schedule a notification when another user changes membership", async () => {
      const actor = await buildUser();
      const user = await buildUser({ teamId: actor.teamId });
      const group = await buildGroup({ teamId: actor.teamId });

      await new NotificationsProcessor().perform({
        name: "groups.add_user",
        userId: user.id,
        modelId: group.id,
        teamId: actor.teamId,
        actorId: actor.id,
        ip,
      });

      expect(schedule).toHaveBeenCalledTimes(1);
    });

    it("should not schedule a notification when the user changes their own membership", async () => {
      const user = await buildUser();
      const group = await buildGroup({ teamId: user.teamId });

      await new NotificationsProcessor().perform({
        name: "groups.add_user",
        userId: user.id,
        modelId: group.id,
        teamId: user.teamId,
        actorId: user.id,
        ip,
      });

      expect(schedule).not.toHaveBeenCalled();
    });
  });

  describe("document add user", () => {
    let schedule: ReturnType<typeof vi.spyOn>;

    beforeEach(() => {
      schedule = vi.spyOn(
        DocumentAddUserNotificationsTask.prototype,
        "schedule"
      );
    });

    afterEach(() => {
      schedule.mockRestore();
    });

    const perform = async (notify?: boolean) => {
      const actor = await buildUser();
      const user = await buildUser({ teamId: actor.teamId });
      const document = await buildDocument({ teamId: actor.teamId });

      await new NotificationsProcessor().perform({
        name: "documents.add_user",
        userId: user.id,
        modelId: user.id,
        documentId: document.id,
        teamId: actor.teamId,
        actorId: actor.id,
        data: { isNew: true, notify },
        ip,
      });
    };

    it("should schedule a notification by default", async () => {
      await perform();
      expect(schedule).toHaveBeenCalledTimes(1);
    });

    it("should not schedule a notification when notify is false", async () => {
      await perform(false);
      expect(schedule).not.toHaveBeenCalled();
    });
  });

  describe("comment created", () => {
    let schedule: ReturnType<typeof vi.spyOn>;

    beforeEach(() => {
      schedule = vi.spyOn(
        CommentCreatedNotificationsTask.prototype,
        "schedule"
      );
    });

    afterEach(() => {
      schedule.mockRestore();
    });

    const perform = async (data?: { source: "duplicate" }) => {
      const user = await buildUser();
      const document = await buildDocument({
        userId: user.id,
        teamId: user.teamId,
      });
      const comment = await buildComment({
        userId: user.id,
        documentId: document.id,
      });

      await new NotificationsProcessor().perform({
        name: "comments.create",
        modelId: comment.id,
        documentId: document.id,
        teamId: user.teamId,
        actorId: user.id,
        ip,
        data,
      });
    };

    it("should schedule notifications for a new comment", async () => {
      await perform();
      expect(schedule).toHaveBeenCalledTimes(1);
    });

    it("should not schedule notifications for a duplicated comment", async () => {
      await perform({ source: "duplicate" });
      expect(schedule).not.toHaveBeenCalled();
    });
  });
});
