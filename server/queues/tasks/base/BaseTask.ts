import type { Job, JobOptions } from "bull";
import { errToString } from "@shared/utils/error";
import type { SerializedContext } from "@server/context";
import { serializeContext } from "@server/context";
import { createContextFromJob } from "@server/queues/jobContext";
import Logger from "@server/logging/Logger";
import type { Context } from "@server/types";
import { taskQueue } from "../../";

export enum TaskPriority {
  Background = 40,
  Low = 30,
  Normal = 20,
  High = 10,
}

/**
 * Base class for background tasks. Props are persisted in the queue, so when
 * they change, `perform` must still accept props queued by older versions.
 */
export abstract class BaseTask<T extends object> {
  /**
   * Schedule this task type to be processed asynchronously by a worker. The
   * actor, ip and auth type of the context travel with the job and are
   * rebuilt into the context passed to `perform`.
   *
   * @param ctx The API context the task is scheduled from
   * @param props Properties to be used by the task
   * @param options Job options such as priority and retry strategy, as defined by Bull.
   * @returns A promise that resolves once the job is placed on the task queue
   */
  public schedule(ctx: Context, props: T, options?: JobOptions): Promise<Job> {
    const jobId = this.jobId(props) ?? options?.jobId;
    return taskQueue().add(
      {
        name: this.constructor.name,
        props,
        context: serializeContext(ctx),
      },
      { ...options, jobId, ...this.options }
    );
  }

  /**
   * Schedule this task when its work is optional. A failure to add the job is
   * logged, not thrown, so that it does not fail the caller.
   *
   * @param ctx The API context to propagate to the task
   * @param props Properties to be used by the task
   * @param options Job options such as priority and retry strategy, as defined by Bull.
   * @returns A promise that resolves to the job, or undefined if it was not added
   */
  public async scheduleOptional(
    ctx: Context,
    props: T,
    options?: JobOptions
  ): Promise<Job | undefined> {
    try {
      return await this.schedule(ctx, props, options);
    } catch (err) {
      Logger.warn(`Failed to schedule ${this.constructor.name}`, {
        error: errToString(err),
      });
      return undefined;
    }
  }

  /**
   * Run the task. Rebuilds the API context from the serialized context of the
   * job and then hands both to `perform`.
   *
   * @param context The serialized context the task was scheduled with
   * @param props Properties to be used by the task
   * @returns A promise that resolves once the task has completed.
   */
  public async run(context: SerializedContext, props: T): Promise<unknown> {
    const ctx = await this.createContext(context, props);
    return this.perform(ctx, props);
  }

  /**
   * Execute the task.
   *
   * @param ctx The API context rebuilt from the job
   * @param props Properties to be used by the task
   * @returns A promise that resolves once the task has completed.
   */
  public abstract perform(ctx: Context, props: T): Promise<unknown>;

  /**
   * Handle failure when all attempts are exhausted for the task.
   *
   * @param props Properties to be used by the task
   * @returns A promise that resolves once the task handles the failure.
   */
  // oxlint-disable-next-line @typescript-eslint/no-unused-vars
  public onFailed(props: T): Promise<void> {
    return Promise.resolve();
  }

  /**
   * A stable ID for the job. When defined, a job with the same ID that is
   * already queued or active prevents a duplicate from being added.
   *
   * @param props Properties to be used by the task
   * @returns The job ID, or undefined to let the queue assign one.
   */
  // oxlint-disable-next-line @typescript-eslint/no-unused-vars
  protected jobId(props: T): string | undefined {
    return undefined;
  }

  /**
   * Job options such as priority and retry strategy.
   */
  public get options(): JobOptions {
    return {
      priority: TaskPriority.Normal,
      attempts: 5,
      backoff: {
        type: "exponential",
        delay: 60 * 1000,
      },
    };
  }

  /**
   * Build the API context passed to `perform`. Override to change how the
   * actor is resolved for the job.
   *
   * @param context The serialized context the task was scheduled with
   * @param props Properties to be used by the task
   * @returns A promise that resolves to the API context.
   */
  protected createContext(
    context: SerializedContext,
    // oxlint-disable-next-line @typescript-eslint/no-unused-vars
    props: T
  ): Promise<Context> {
    return createContextFromJob(context);
  }
}
