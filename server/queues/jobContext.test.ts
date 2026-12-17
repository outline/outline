import { randomUUID } from "node:crypto";
import { buildUser } from "@server/test/factories";
import { AuthenticationType } from "@server/types";
import { createContextFromJob } from "./jobContext";

describe("createContextFromJob", () => {
  it("should load the actor", async () => {
    const user = await buildUser();
    const ctx = await createContextFromJob({
      actorId: user.id,
      ip: "127.0.0.1",
      authType: AuthenticationType.APP,
    });

    expect(ctx.auth.user.id).toEqual(user.id);
    expect(ctx.ip).toEqual("127.0.0.1");
    expect(ctx.auth.type).toEqual(AuthenticationType.APP);
  });

  it("should build an anonymous context without an actor", async () => {
    const ctx = await createContextFromJob({
      authType: AuthenticationType.INTERNAL,
    });

    expect(ctx.auth.user).toBeUndefined();
    expect(ctx.auth.type).toEqual(AuthenticationType.INTERNAL);
  });

  it("should throw a job context error when the actor does not exist", async () => {
    await expect(
      createContextFromJob({ actorId: randomUUID() })
    ).rejects.toMatchObject({ id: "job_context_error" });
  });
});
