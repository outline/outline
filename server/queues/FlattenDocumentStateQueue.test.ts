import HealthMonitor from "@server/queues/HealthMonitor";
import FlattenDocumentStateTask from "@server/queues/tasks/FlattenDocumentStateTask";
import {
  processTaskJob,
  registerFlattenDocumentStateConsumer,
  startWorkerHealthMonitors,
  type TaskJobContext,
} from "@server/services/worker";
import { flattenDocumentStateQueue } from ".";

describe("FlattenDocumentStateQueue", () => {
  const documentId = "document-id";
  const actorId = "actor-id";
  const buildTaskJob = (attemptsMade: number): TaskJobContext => ({
    data: {
      name: "FlattenDocumentStateTask",
      props: { documentId, actorId },
    },
    attemptsMade,
    opts: { attempts: 2 },
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("registers each idle flatten consumer with fixed concurrency", async () => {
    const process = vi
      .spyOn(flattenDocumentStateQueue(), "process")
      .mockResolvedValue();

    await registerFlattenDocumentStateConsumer();

    expect(process).toHaveBeenCalledWith(1, expect.any(Function));
  });

  it("propagates consumer startup failures", async () => {
    const error = new Error("Unable to start FlattenDocumentState consumer");
    vi.spyOn(flattenDocumentStateQueue(), "process").mockImplementation(
      async () => {
        throw error;
      }
    );

    await expect(registerFlattenDocumentStateConsumer()).rejects.toThrow(error);
  });

  it("calls onFailed only after the final failed attempt", async () => {
    const perform = vi
      .spyOn(FlattenDocumentStateTask.prototype, "perform")
      .mockRejectedValue(new Error("task failed"));
    const onFailed = vi
      .spyOn(FlattenDocumentStateTask.prototype, "onFailed")
      .mockResolvedValue();

    await expect(processTaskJob(buildTaskJob(0))).rejects.toThrow(
      "task failed"
    );
    expect(onFailed).not.toHaveBeenCalled();

    await expect(processTaskJob(buildTaskJob(1))).rejects.toThrow(
      "task failed"
    );
    expect(perform).toHaveBeenCalledTimes(2);
    expect(onFailed).toHaveBeenCalledWith({ documentId, actorId });
  });

  it("monitors the dedicated flatten queue", () => {
    const start = vi.spyOn(HealthMonitor, "start").mockImplementation(() => {});

    startWorkerHealthMonitors();

    expect(start).toHaveBeenCalledWith(flattenDocumentStateQueue());
  });
});
