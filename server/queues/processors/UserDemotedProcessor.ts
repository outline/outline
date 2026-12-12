import type { Context, Event as TEvent, UserEvent } from "@server/types";
import CleanupDemotedUserTask from "../tasks/CleanupDemotedUserTask";
import BaseProcessor from "./BaseProcessor";

export default class UserDemotedProcessor extends BaseProcessor {
  static applicableEvents: TEvent["name"][] = ["users.demote", "users.suspend"];

  async perform(ctx: Context, event: UserEvent) {
    await new CleanupDemotedUserTask().schedule(ctx, { userId: event.userId });
  }
}
