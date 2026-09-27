import { createContextFromJob } from "@server/queues/jobContext";
import type { Context, Event } from "@server/types";

export default abstract class BaseProcessor {
  /**
   * The event names this processor handles. The global event queue only creates
   * a job for the processor when an event's name is listed here, or when it
   * contains the `"*"` wildcard to match every event.
   */
  static applicableEvents: (Event["name"] | "*")[] = [];

  /**
   * Optional hook run in the global event queue before a job is created for this
   * processor. Implement it to cheaply opt out of events the processor will not
   * act on and avoid the cost of an empty job. When omitted, every applicable
   * event is queued.
   *
   * @param event The event about to be queued.
   * @returns true if a job should be queued for this processor.
   */
  static shouldQueue?: (event: Event) => Promise<boolean>;

  /**
   * Run the processor for an event. Rebuilds the API context from the event
   * and then hands both to `perform`.
   *
   * @param event The event to process.
   * @returns A promise that resolves once the event has been processed.
   */
  public async run(event: Event): Promise<void> {
    const ctx = await this.createContext(event);
    await this.perform(ctx, event);
  }

  /**
   * Handle an applicable event. Called once per queued job, with retries on
   * failure.
   *
   * @param ctx The API context rebuilt from the event, with the actor loaded.
   * @param event The event to process.
   * @returns A promise that resolves once the event has been processed.
   */
  public abstract perform(ctx: Context, event: Event): Promise<void>;

  /**
   * Handle failure when all attempts are exhausted for the processor.
   *
   * @param event processor event
   * @returns A promise that resolves once the processor handles the failure.
   */
  // oxlint-disable-next-line @typescript-eslint/no-unused-vars
  public onFailed(event: Event): Promise<void> {
    return Promise.resolve();
  }

  /**
   * Build the API context passed to `perform`. Override to change how the
   * actor is resolved from the event.
   *
   * @param event The event to build the context from.
   * @returns A promise that resolves to the API context.
   */
  protected createContext(event: Event): Promise<Context> {
    return createContextFromJob(event);
  }
}
