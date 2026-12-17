import { subDays } from "date-fns";
import { Op } from "sequelize";
import InviteReminderEmail from "@server/emails/templates/InviteReminderEmail";
import { User } from "@server/models";
import { UserFlag } from "@server/models/User";
import { sequelize } from "@server/storage/database";
import { TaskPriority } from "./base/BaseTask";
import { CronTask, TaskInterval } from "./base/CronTask";
import type { Context } from "@server/types";

export default class InviteReminderTask extends CronTask {
  public async perform(_ctx: Context) {
    const users = await User.scope("invited").findAll({
      attributes: ["id"],
      where: {
        createdAt: {
          [Op.lt]: subDays(new Date(), 2),
          [Op.gt]: subDays(new Date(), 3),
        },
      },
    });
    const userIds = users.map((user) => user.id);

    for (const userId of userIds) {
      await sequelize.transaction(async (transaction) => {
        const user = await User.scope("withTeam").findByPk(userId, {
          lock: {
            level: transaction.LOCK.NO_KEY_UPDATE,
            of: User,
          },
          transaction,
        });

        const invitedBy = user?.invitedById
          ? await User.findByPk(user?.invitedById, { transaction })
          : undefined;

        if (
          user &&
          invitedBy &&
          user.getFlag(UserFlag.InviteReminderSent) === 0
        ) {
          await new InviteReminderEmail({
            to: user.email,
            language: user.language,
            name: user.name,
            actorName: invitedBy.name,
            actorEmail: invitedBy.email,
            teamName: user.team.name,
            teamUrl: user.team.url,
          }).schedule();

          user.incrementFlag(UserFlag.InviteReminderSent);
          await user.save({ transaction });
        }
      });
    }
  }

  public get cron() {
    return {
      interval: TaskInterval.Day,
    };
  }

  public get options() {
    return {
      attempts: 1,
      priority: TaskPriority.Background,
    };
  }
}
