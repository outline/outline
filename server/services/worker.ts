import type { Job } from "bull";
import { toError } from "@shared/utils/error";
import env from "@server/env";
import Logger from "@server/logging/Logger";
import { setResource, addTags } from "@server/logging/tracer";
import { traceFunction } from "@server/logging/tracing";
import HealthMonitor from "@server/queues/HealthMonitor";
import type { Event } from "@server/types";
import { initI18n } from "@server/utils/i18n";
import {
  flattenDocumentStateQueue,
  globalEventQueue,
  processorEventQueue,
  websocketQueue,
  taskQueue,
} from "../queues";
import processors from "../queues/processors";
import FlattenDocumentStateTask from "../queues/tasks/FlattenDocumentStateTask";
import tasks from "../queues/tasks";

export interface TaskJobData {
  /** The registered task class name. */
  name?: string;
  /** The serialized task properties. */
  props?: object;
}

export type TaskJobContext = Pick<
  Job<TaskJobData>,
  "data" | "attemptsMade" | "opts"
>;

/**
 * Execute a task through the shared registry and lifecycle.
 *
 * @param job the Bull job containing the task name, props, and attempts.
 * @returns a promise resolving to the task result.
 */
export async function processTaskJob(job: TaskJobContext): Promise<unknown> {
  const { name, props } = job.data;
  const TaskClass = name ? tasks[name] : undefined;

  setResource(`Task.${name ?? "unknown"}`);
  addTags({ props });

  if (!TaskClass || !props) {
    throw new Error(
      `Task "${name}" is not registered. Check the file name matches the class name.`
    );
  }

  Logger.info("worker", `${name} running`, props);

  const task = new TaskClass();

  try {
    return await task.perform(props);
  } catch (err) {
    // last attempt has failed.
    if (job.attemptsMade + 1 >= (job.opts.attempts || 1)) {
      await task.onFailed(props).catch(); // suppress exception from 'onFailed'.
    }

    Logger.error(`Error processing task in ${name}`, toError(err), props);
    throw err;
  }
}

/**
 * Register a fixed-concurrency consumer for idle document state flattening.
 *
 * @param queue the Bull queue to consume.
 * @returns the consumer lifetime promise, which rejects on a processing failure.
 */
export function registerFlattenDocumentStateConsumer(
  queue = flattenDocumentStateQueue()
): Promise<void> {
  return queue.process(
    1,
    traceFunction({
      serviceName: "worker",
      spanName: "process",
      isRoot: true,
    })(async function (job: Job<TaskJobData>) {
      if (job.data.name !== FlattenDocumentStateTask.name) {
        throw new Error("Invalid FlattenDocumentStateTask job");
      }

      return processTaskJob(job);
    })
  );
}

/**
 * Start health monitoring for all worker queues.
 */
export function startWorkerHealthMonitors(): void {
  HealthMonitor.start(globalEventQueue());
  HealthMonitor.start(processorEventQueue());
  HealthMonitor.start(taskQueue());
  HealthMonitor.start(flattenDocumentStateQueue());
}

export default async function init() {
  await initI18n();
  registerFlattenDocumentStateConsumer().catch((err) => {
    Logger.fatal("Error starting flattenDocumentStateQueue", err);
  });

  // This queue processes the global event bus
  globalEventQueue()
    .process(
      env.WORKER_CONCURRENCY_EVENTS,
      traceFunction({
        serviceName: "worker",
        spanName: "process",
        isRoot: true,
      })(async function (job) {
        const event = job.data as Event | undefined;
        let err;

        // Bull can hand us an orphaned job whose hash was already deleted by
        // removeOnComplete/removeOnFail (data deserializes to `{}`). Discard it
        // rather than crashing.
        if (!event?.name) {
          Logger.warn("Discarding malformed job in globalEventQueue", {
            data: job.data,
          });
          return;
        }

        setResource(`Event.${event.name}`);

        Logger.info("worker", `Processing ${event.name}`, {
          event,
          attempt: job.attemptsMade,
        });

        // For each registered processor we check to see if it wants to handle the
        // event (applicableEvents), and if so add a new queued job specifically
        // for that processor.
        for (const name in processors) {
          if (!processors[name]) {
            throw new Error(
              `Received event "${event.name}" for processor (${name}) that isn't registered. Check the file name matches the class name.`
            );
          }
        }

        await Promise.all(
          Object.entries(processors).map(async ([name, ProcessorClass]) => {
            try {
              if (name === "WebsocketsProcessor") {
                // websockets are a special case on their own queue because they must
                // only be consumed by the websockets service rather than workers.
                await websocketQueue().add(job.data);
              } else if (
                ProcessorClass.applicableEvents.includes(event.name) ||
                ProcessorClass.applicableEvents.includes("*")
              ) {
                // A processor may optionally opt out of an event before a job is
                // created, avoiding the cost of an empty job.
                if (
                  !ProcessorClass.shouldQueue ||
                  (await ProcessorClass.shouldQueue(event))
                ) {
                  await processorEventQueue().add({ event, name });
                }
              }
            } catch (error) {
              Logger.error(
                `Error adding ${event.name} to ${name} queue`,
                toError(error),
                event
              );
              err = error;
            }
          })
        );

        if (err) {
          throw err;
        }
      })
    )
    .catch((err) => {
      Logger.fatal("Error starting globalEventQueue", err);
    });

  // Jobs for individual processors are processed here. Only applicable events
  // as unapplicable events were filtered in the global event queue above.
  processorEventQueue()
    .process(
      env.WORKER_CONCURRENCY_EVENTS,
      traceFunction({
        serviceName: "worker",
        spanName: "process",
        isRoot: true,
      })(async function (job) {
        const { event, name } = job.data ?? {};

        // Bull can hand us an orphaned job whose hash was already deleted by
        // removeOnComplete/removeOnFail (data deserializes to `{}`). Discard it
        // rather than crashing.
        if (!event || !name) {
          Logger.warn("Discarding malformed job in processorEventQueue", {
            data: job.data,
          });
          return;
        }

        const ProcessorClass = processors[name];

        setResource(`Processor.${name}`);
        addTags({ event });

        if (!ProcessorClass) {
          throw new Error(
            `Received event "${event.name}" for processor (${name}) that isn't registered. Check the file name matches the class name.`
          );
        }

        const processor = new ProcessorClass();

        if (processor.perform) {
          Logger.info("worker", `${name} running ${event.name}`, {
            event,
          });

          try {
            await processor.perform(event);
          } catch (err) {
            // last attempt has failed.
            if (job.attemptsMade + 1 >= (job.opts.attempts || 1)) {
              await processor.onFailed(event).catch(); // suppress exception from 'onFailed'.
            }

            Logger.error(
              `Error processing ${event.name} in ${name}`,
              toError(err),
              event
            );
            throw err;
          }
        }
      })
    )
    .catch((err) => {
      Logger.fatal("Error starting processorEventQueue", err);
    });

  // Jobs for async tasks are processed here.
  taskQueue()
    .process(
      env.WORKER_CONCURRENCY_TASKS,
      traceFunction({
        serviceName: "worker",
        spanName: "process",
        isRoot: true,
      })(processTaskJob)
    )
    .catch((err) => {
      Logger.fatal("Error starting taskQueue", err);
    });

  startWorkerHealthMonitors();
}
