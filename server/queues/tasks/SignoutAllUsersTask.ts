import { Op } from "sequelize";
import { createContext } from "@server/context";
import { Event, User } from "@server/models";
import { sequelize } from "@server/storage/database";
import { BaseTask, TaskPriority } from "./base/BaseTask";

interface Props {
  /** The team whose users are signed out. */
  teamId: string;
  /** The admin that requested the sign out, who remains signed in. */
  actorId: string;
  /** The IP address of the actor. */
  ip: string | null;
}

/**
 * Task to sign out every user in a team except the actor, by rotating each
 * user's JWT secret.
 */
export default class SignoutAllUsersTask extends BaseTask<Props> {
  public async perform({ teamId, actorId, ip }: Props) {
    const actor = await User.findByPk(actorId);
    if (!actor) {
      return;
    }

    await User.findAllInBatches<User>(
      {
        where: { teamId, id: { [Op.ne]: actorId } },
        batchLimit: 100,
      },
      async (users) => {
        for (const user of users) {
          await sequelize.transaction(async (transaction) => {
            const ctx = createContext({ user: actor, transaction });
            await user.rotateJwtSecret({ transaction });
            await Event.createFromContext(
              ctx,
              {
                name: "users.signout",
                userId: user.id,
                data: {
                  name: user.name,
                  reason: "admin",
                },
              },
              { ip }
            );
          });
        }
      }
    );
  }

  public get options() {
    return {
      priority: TaskPriority.Background,
    };
  }
}
