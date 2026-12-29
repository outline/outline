import { subDays } from "date-fns";
import { Document } from "@server/models";
import {
  buildAttachment,
  buildDocument,
  buildTeam,
  buildUser,
} from "@server/test/factories";
import { mockTaskSchedule } from "@server/test/support";
import CleanupDeletedDocumentsTask from "./CleanupDeletedDocumentsTask";

const schedule = mockTaskSchedule();

const props = {
  limit: 100,
  partition: {
    partitionIndex: 0,
    partitionCount: 1,
  },
};

describe("CleanupDeletedDocumentsTask", () => {
  it("should not destroy documents not deleted", async () => {
    const team = await buildTeam();
    await buildDocument({
      teamId: team.id,
      publishedAt: new Date(),
    });

    const task = new CleanupDeletedDocumentsTask();
    await task.perform(props);

    expect(
      await Document.unscoped().count({
        where: {
          teamId: team.id,
        },
        paranoid: false,
      })
    ).toEqual(1);
  });

  it("should not destroy documents deleted less than 30 days ago", async () => {
    const team = await buildTeam();
    await buildDocument({
      teamId: team.id,
      publishedAt: new Date(),
      deletedAt: subDays(new Date(), 25),
    });

    const task = new CleanupDeletedDocumentsTask();
    await task.perform(props);

    expect(
      await Document.unscoped().count({
        where: {
          teamId: team.id,
        },
        paranoid: false,
      })
    ).toEqual(1);
  });

  it("should destroy documents deleted more than 30 days ago", async () => {
    const team = await buildTeam();
    await buildDocument({
      teamId: team.id,
      publishedAt: new Date(),
      deletedAt: subDays(new Date(), 60),
    });

    const task = new CleanupDeletedDocumentsTask();
    await task.perform(props);

    expect(
      await Document.unscoped().count({
        where: {
          teamId: team.id,
        },
        paranoid: false,
      })
    ).toEqual(0);
  });

  it("should destroy draft documents deleted more than 30 days ago", async () => {
    const team = await buildTeam();
    await buildDocument({
      teamId: team.id,
      publishedAt: undefined,
      deletedAt: subDays(new Date(), 60),
    });

    const task = new CleanupDeletedDocumentsTask();
    await task.perform(props);

    expect(
      await Document.unscoped().count({
        where: {
          teamId: team.id,
        },
        paranoid: false,
      })
    ).toEqual(0);
  });

  it("should destroy a referenced attachment uploaded by the only contributor", async () => {
    const user = await buildUser();
    const attachment = await buildAttachment({
      teamId: user.teamId,
      userId: user.id,
      documentId: null,
    });
    await buildDocument({
      teamId: user.teamId,
      userId: user.id,
      text: `![text](${attachment.redirectUrl})`,
      deletedAt: subDays(new Date(), 60),
    });

    await new CleanupDeletedDocumentsTask().perform(props);

    expect(schedule).toHaveBeenCalledWith({
      attachmentId: attachment.id,
      teamId: user.teamId,
    });
  });
});
