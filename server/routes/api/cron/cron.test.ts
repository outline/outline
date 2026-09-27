import env from "@server/env";
import { BaseTask } from "@server/queues/tasks/base/BaseTask";
import RollupDocumentInsightsTask from "@server/queues/tasks/RollupDocumentInsightsTask";
import RollupWeeklyDocumentInsightsTask from "@server/queues/tasks/RollupWeeklyDocumentInsightsTask";
import UpdateDocumentsPopularityScoreTask from "@server/queues/tasks/UpdateDocumentsPopularityScoreTask";
import { getTestServer } from "@server/test/support";

const server = getTestServer();

describe("POST /api/cron.daily", () => {
  it("should require token", async () => {
    const res = await server.post("/api/cron.daily");
    const body = await res.json();
    expect(res.status).toEqual(400);
    expect(body.message).toBe("token is required");
  });

  it("should validate token", async () => {
    const res = await server.post("/api/cron.daily", {
      body: {
        token: "token",
      },
    });
    const body = await res.json();
    expect(res.status).toEqual(401);
    expect(body.message).toBe("Invalid secret token");
  });

  it("should validate limit", async () => {
    const res = await server.post("/api/cron.daily", {
      body: {
        limit: -1,
      },
    });
    const body = await res.json();
    expect(res.status).toEqual(400);
    expect(body.message).toBe("limit: Too small: expected number to be >0");
  });
});

describe("GET /api/cron.daily", () => {
  it("should require token", async () => {
    const res = await server.get("/api/cron.daily");
    const body = await res.json();
    expect(res.status).toEqual(400);
    expect(body.message).toBe("token is required");
  });

  it("should validate token", async () => {
    const res = await server.get("/api/cron.daily?token=token");
    const body = await res.json();
    expect(res.status).toEqual(401);
    expect(body.message).toBe("Invalid secret token");
  });

  it("should use limit from query", async () => {
    const res = await server.get(
      `/api/cron.daily?token=${env.UTILS_SECRET}&limit=50`
    );
    expect(res.status).toEqual(200);

    const schedule = vi.mocked(BaseTask.prototype.schedule);
    expect(schedule).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ limit: 50 }),
      expect.anything()
    );
    expect(schedule).not.toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ limit: 500 }),
      expect.anything()
    );
  });

  it("should validate limit", async () => {
    const res = await server.get("/api/cron.daily?limit=-1");
    const body = await res.json();
    expect(res.status).toEqual(400);
    expect(body.message).toBe("limit: Too small: expected number to be >0");
  });
});

describe("POST /api/utils.gc", () => {
  it("should require token", async () => {
    const res = await server.post("/api/utils.gc");
    const body = await res.json();
    expect(res.status).toEqual(400);
    expect(body.message).toBe("token is required");
  });

  it("should validate token", async () => {
    const res = await server.post("/api/utils.gc", {
      body: {
        token: "token",
      },
    });
    const body = await res.json();
    expect(res.status).toEqual(401);
    expect(body.message).toBe("Invalid secret token");
  });

  it("should validate limit", async () => {
    const res = await server.post("/api/utils.gc", {
      body: {
        limit: -1,
      },
    });
    const body = await res.json();
    expect(res.status).toEqual(400);
    expect(body.message).toBe("limit: Too small: expected number to be >0");
  });
});

describe("GET /api/utils.gc", () => {
  it("should require token", async () => {
    const res = await server.get("/api/utils.gc");
    const body = await res.json();
    expect(res.status).toEqual(400);
    expect(body.message).toBe("token is required");
  });

  it("should validate token", async () => {
    const res = await server.get("/api/utils.gc?token=token");
    const body = await res.json();
    expect(res.status).toEqual(401);
    expect(body.message).toBe("Invalid secret token");
  });

  it("should validate limit", async () => {
    const res = await server.get("/api/utils.gc?limit=-1");
    const body = await res.json();
    expect(res.status).toEqual(400);
    expect(body.message).toBe("limit: Too small: expected number to be >0");
  });
});

describe("cron scheduling", () => {
  it("should not overlap the document insight and popularity tasks", async () => {
    const schedule = vi.mocked(BaseTask.prototype.schedule);
    schedule.mockClear();

    for (const period of ["hourly", "daily"]) {
      const res = await server.post(`/api/cron.${period}`, {
        body: { token: env.UTILS_SECRET },
      });
      expect(res.status).toEqual(200);
    }

    const getDelays = (TaskClass: new () => BaseTask<never>) =>
      schedule.mock.calls
        .filter((_, i) => schedule.mock.contexts[i] instanceof TaskClass)
        .map(([, , options]) => Number(options?.delay));

    const popularity = getDelays(UpdateDocumentsPopularityScoreTask);
    const daily = getDelays(RollupDocumentInsightsTask);
    const weekly = getDelays(RollupWeeklyDocumentInsightsTask);

    expect(popularity).toHaveLength(60);
    expect(daily).toHaveLength(30);
    expect(weekly).toHaveLength(30);
    expect(Math.min(...daily)).toBeGreaterThan(Math.max(...popularity));
    expect(Math.min(...weekly)).toBeGreaterThan(Math.max(...daily));
  });
});

describe("cron period parsing", () => {
  it("should accept valid period 'daily'", async () => {
    const res = await server.post("/api/cron.daily", {
      body: {
        token: env.UTILS_SECRET,
      },
    });
    const body = await res.json();
    expect(res.status).toEqual(200);
    expect(body.success).toBe(true);
  });

  it("should accept valid period 'hourly'", async () => {
    const res = await server.post("/api/cron.hourly", {
      body: {
        token: env.UTILS_SECRET,
      },
    });
    const body = await res.json();
    expect(res.status).toEqual(200);
    expect(body.success).toBe(true);
  });

  it("should accept valid period 'minute'", async () => {
    const res = await server.post("/api/cron.minute", {
      body: {
        token: env.UTILS_SECRET,
      },
    });
    const body = await res.json();
    expect(res.status).toEqual(200);
    expect(body.success).toBe(true);
  });

  it("should fallback to daily for invalid period", async () => {
    const res = await server.post("/api/cron.invalid", {
      body: {
        token: env.UTILS_SECRET,
      },
    });
    const body = await res.json();
    expect(res.status).toEqual(200);
    expect(body.success).toBe(true);
  });
});
