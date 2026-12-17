import Router from "@koa/router";
import { createContext } from "@server/context";
import env from "@server/env";
import { AuthenticationError } from "@server/errors";
import Logger from "@server/logging/Logger";
import validate from "@server/middlewares/validate";
import tasks from "@server/queues/tasks";
import { CronTask, TaskInterval } from "@server/queues/tasks/base/CronTask";
import type { Context } from "@server/types";
import { AuthenticationType } from "@server/types";
import { safeEqual } from "@server/utils/crypto";
import * as T from "./schema";
import { Minute } from "@shared/utils/time";

const router = new Router();
const receivedPeriods = new Set<TaskInterval>();

const cronHandler = async (ctx: Context<T.CronSchemaReq>) => {
  const period = Object.values(TaskInterval).includes(
    ctx.params.period as TaskInterval
  )
    ? (ctx.params.period as TaskInterval)
    : TaskInterval.Day;
  const token = (ctx.input.body.token ?? ctx.input.query.token) as string;
  const limit = ctx.input.body.limit ?? ctx.input.query.limit;

  if (!safeEqual(env.UTILS_SECRET, token)) {
    throw AuthenticationError("Invalid secret token");
  }

  receivedPeriods.add(period);

  const scheduledAt = Date.now();
  const internal = createContext({
    authType: AuthenticationType.INTERNAL,
    ip: ctx.ip,
  });

  for (const name in tasks) {
    const TaskClass = tasks[name];
    if (!(TaskClass.prototype instanceof CronTask)) {
      continue;
    }

    const taskInstance = new TaskClass() as CronTask;

    const cronConfig = taskInstance.cron;
    const partitionWindow = cronConfig.partitionWindow;
    const shouldSchedule =
      cronConfig.interval === period ||
      // Backwards compatibility for installations that have not set up
      // cron jobs periods other than daily.
      (cronConfig.interval === TaskInterval.Hour &&
        !receivedPeriods.has(TaskInterval.Hour) &&
        period === TaskInterval.Day);

    if (shouldSchedule) {
      // Stagger different tasks so they don't all hit the database at once
      const taskDelay =
        (cronConfig.startDelay ?? 0) +
        CronTask.getStaggerDelay(name, cronConfig.interval);

      if (partitionWindow && partitionWindow > 0) {
        // Split the task into partitions to spread work across time window
        // by dividing the partitionWindow into minutes and scheduling a delayed
        // task for each minute. The taskDelay offsets the entire partition
        // window so different tasks don't overlap. Partitions are capped at the
        // task limit so that every UUID range gets at least one item per run.
        const partitions = Math.min(
          Math.ceil(partitionWindow / Minute.ms),
          cronConfig.limit ?? Infinity
        );
        for (let i = 0; i < partitions; i++) {
          const delay =
            taskDelay + Math.floor((partitionWindow / partitions) * i);
          const partition = {
            partitionIndex: i,
            partitionCount: partitions,
          };

          // A task-defined limit applies to the whole run, so split it across
          // partitions rather than allowing each partition the full amount.
          const partitionLimit = cronConfig.limit
            ? Math.min(
                limit,
                CronTask.getPartitionLimit(cronConfig.limit, partition)
              )
            : limit;

          Logger.debug(
            "task",
            `Scheduling partitioned task ${name} (partition ${
              i + 1
            }/${partitions}) with delay of ${delay / 1000}s`
          );

          await taskInstance.schedule(
            internal,
            { limit: partitionLimit, partition, scheduledAt },
            { delay }
          );
        }
      } else {
        await taskInstance.schedule(
          internal,
          {
            limit: cronConfig.limit ? Math.min(limit, cronConfig.limit) : limit,
            partition: {
              partitionIndex: 0,
              partitionCount: 1,
            },
            scheduledAt,
          },
          { delay: taskDelay }
        );
      }
    }
  }

  ctx.body = {
    success: true,
  };
};
router.register(
  "cron.:period",
  ["get", "post"],
  [validate(T.CronSchema), cronHandler]
);

// For backwards compatibility
router.register(
  "utils.gc",
  ["get", "post"],
  [validate(T.CronSchema), cronHandler]
);

export default router;
