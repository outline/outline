import type { WhereAttributeHash } from "sequelize";
import { Op } from "sequelize";
import { Minute } from "@shared/utils/time";
import { BaseTask } from "./BaseTask";

export enum TaskInterval {
  Day = "daily",
  Hour = "hourly",
}

/**
 * Stagger windows per interval to spread task start times and prevent
 * concurrent heavy database operations from saturating PostgreSQL.
 */
const staggerWindows: Record<TaskInterval, number> = {
  [TaskInterval.Hour]: 10 * Minute.ms,
  [TaskInterval.Day]: 30 * Minute.ms,
};

export type TaskSchedule = {
  /** The interval at which to run this task */
  interval: TaskInterval;
  /**
   * The maximum number of items to process per scheduled run. When the run is
   * partitioned, the limit is split across all partitions. When unset, the limit
   * provided by the scheduler applies to each partition.
   */
  limit?: number;
  /**
   * An optional time (in milliseconds) to wait after the scheduler triggers
   * before the task starts. Use it to keep tasks that are heavy on the database
   * from running at the same time. It does not change the number of partitions.
   */
  startDelay?: number;
  /**
   * An optional time window (in milliseconds) over which to spread the START time
   * of this task when triggered by cron.
   *
   * **Important**: This only delays when tasks START - it does NOT partition the work.
   * To distribute work across multiple workers, tasks must also use the `partition`
   * prop and implement partitioned queries using `getPartitionWhereClause()`.
   *
   * When set, each task gets a deterministic delay based on its name, ensuring
   * consistent scheduling across runs and preventing all tasks from starting
   * simultaneously.
   *
   * @example
   * // Run hourly, but spread task start times over 10 minutes
   * interval: TaskInterval.Hour,
   * partitionWindow: 10 * Minute.ms // 10 minutes
   *
   * @example
   * // Run daily, but spread task start times over 1 hour
   * interval: TaskInterval.Day,
   * partitionWindow: 60 * Minute.ms // 1 hour
   */
  partitionWindow?: number;
};

/**
 * Partition information for distributing work across multiple worker instances.
 */
export type PartitionInfo = {
  /**
   * The partition number for this task instance (0-based).
   */
  partitionIndex: number;
  /**
   * The total number of partitions.
   */
  partitionCount: number;
};

/**
 * Properties for cron-scheduled tasks.
 */
export type Props = {
  limit: number;
  partition: PartitionInfo;
  /**
   * Epoch milliseconds at which the run this partition belongs to was
   * scheduled. Tasks spread over a long `partitionWindow` should derive any
   * time-of-day decisions from this rather than the execution time.
   */
  scheduledAt?: number;
};

export abstract class CronTask extends BaseTask<Props> {
  /** The schedule configuration for this cron task */
  public abstract get cron(): TaskSchedule;

  /**
   * Compute a deterministic delay for a task based on its name and a stagger
   * window. Different tasks are likely to get different offsets within the
   * window, reducing concurrent heavy database operations.
   *
   * @param taskName the name of the task class.
   * @param interval the task interval used to select the default stagger window.
   * @param windowMs an optional window in milliseconds that replaces the default.
   * @returns a delay in milliseconds.
   */
  public static getStaggerDelay(
    taskName: string,
    interval: TaskInterval,
    windowMs = staggerWindows[interval]
  ): number {
    let hash = 0;
    for (let i = 0; i < taskName.length; i++) {
      hash = ((hash << 5) - hash + taskName.charCodeAt(i)) | 0;
    }
    return Math.abs(hash) % windowMs;
  }

  /**
   * Split a per-run limit across partitions so that the run as a whole never
   * processes more than the limit. Any remainder goes to the first partitions.
   *
   * @param limit the maximum number of items to process across the whole run.
   * @param partition the partition to compute the limit for.
   * @returns the maximum number of items the partition may process, may be zero.
   */
  public static getPartitionLimit(
    limit: number,
    { partitionIndex, partitionCount }: PartitionInfo
  ): number {
    const base = Math.floor(limit / partitionCount);
    return partitionIndex < limit % partitionCount ? base + 1 : base;
  }

  /**
   * Optimized partitioning method for UUID primary keys using range-based distribution.
   * Divides the UUID space into N equal ranges and assigns each partition a range.
   *
   * The UUID space (0x00000000-... to 0xffffffff-...) is divided into N equal ranges.
   * For example, with 3 partitions:
   * - Partition 0: '00000000-0000-4000-8000-000000000000' to '55555554-ffff-4fff-bfff-ffffffffffff'
   * - Partition 1: '55555555-0000-4000-8000-000000000000' to 'aaaaaaaa-ffff-4fff-bfff-ffffffffffff'
   * - Partition 2: 'aaaaaaab-0000-4000-8000-000000000000' to 'ffffffff-ffff-4fff-bfff-ffffffffffff'
   *
   * @param partitionInfo The partition information
   * @returns The start and end UUID bounds for the partition
   */
  protected getPartitionBounds(
    partitionInfo: PartitionInfo | undefined
  ): [string, string] {
    if (!partitionInfo) {
      return [
        "00000000-0000-4000-8000-000000000000",
        "ffffffff-ffff-4fff-bfff-ffffffffffff",
      ];
    }

    const { partitionIndex, partitionCount } = partitionInfo;

    if (
      partitionCount <= 0 ||
      partitionIndex < 0 ||
      partitionIndex >= partitionCount
    ) {
      throw new Error(
        `Invalid partition info: index ${partitionIndex}, count ${partitionCount}`
      );
    }

    // 2^32 total possible values for the first 32 bits (4.3 billion)
    const TOTAL_VALUES = 0x100000000;

    // The maximum possible integer value (0xFFFFFFFF)
    const MAX_VALUE = TOTAL_VALUES - 1;

    // Ensure even distribution of values by calculating exact range size
    const rangeSize = Math.floor(TOTAL_VALUES / partitionCount);
    const rangeStart = partitionIndex * rangeSize;

    let rangeEnd: number;
    if (partitionIndex === partitionCount - 1) {
      // The last partition takes any remainder and goes up to the max value
      rangeEnd = MAX_VALUE;
    } else {
      // The end is the start of the *next* partition minus 1
      rangeEnd = (partitionIndex + 1) * rangeSize - 1;
    }

    // Use Number.prototype.toString(16) and padStart(8, '0') for the 32-bit hex prefix
    const startHex = rangeStart.toString(16).padStart(8, "0");
    const endHex = rangeEnd.toString(16).padStart(8, "0");

    // Start: First 32 bits (prefix) followed by the lowest possible values for the rest
    // Ensures correct UUID v4 version (4xxx) and variant (8|9|a|bxxx) bits
    const startUuid = `${startHex}-0000-4000-8000-000000000000`;

    // End: First 32 bits (prefix) followed by the highest possible values for the rest
    // Ensures correct UUID v4 version (4xxx) and variant (8|9|a|bxxx) bits
    const endUuid = `${endHex}-ffff-4fff-bfff-ffffffffffff`;

    return [startUuid, endUuid];
  }

  /**
   * Optimized partitioning method for UUID primary keys using range-based distribution.
   * Divides the UUID space into N equal ranges and assigns each partition a range.
   *
   * @param idField The name of the UUID primary key field to partition on
   * @param partitionInfo The partition information
   * @returns A WHERE clause for partitioned queries
   *
   * @example
   * const where = {
   *   deletedAt: { [Op.lt]: someDate },
   *   ...this.getPartitionWhereClause("id", props.partition)
   * };
   */
  protected getPartitionWhereClause(
    idField: string,
    partitionInfo: PartitionInfo | undefined
  ): WhereAttributeHash {
    if (!partitionInfo) {
      return {};
    }

    const [startUuid, endUuid] = this.getPartitionBounds(partitionInfo);

    return {
      [idField]: {
        [Op.gte]: startUuid,
        [Op.lte]: endUuid,
      },
    };
  }
}
