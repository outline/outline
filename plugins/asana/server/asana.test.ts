import { addHours } from "date-fns";
import { http, HttpResponse } from "msw";
import {
  IntegrationService,
  IntegrationType,
  UnfurlResourceType,
} from "@shared/types";
import type { User } from "@server/models";
import { Integration, IntegrationAuthentication } from "@server/models";
import { buildUser } from "@server/test/factories";
import { server } from "@server/test/msw";
import { Asana } from "./asana";

const api = "https://app.asana.com/api/1.0";

const task = {
  gid: "30",
  name: "Write docs",
  notes: "Details",
  permalink_url: "https://app.asana.com/1/10/project/20/task/30",
  completed: false,
  resource_subtype: "default_task",
  created_at: "2026-01-01T00:00:00.000Z",
  created_by: { gid: "1", name: "Ada" },
  assignee: {
    gid: "2",
    name: "Grace",
    photo: { image_60x60: "https://example.com/grace.png" },
  },
  due_on: "2026-02-01",
  due_at: null,
  custom_fields: [
    { gid: "5", representation_type: "text", display_value: "other" },
    { gid: "6", representation_type: "custom_id", display_value: "ENG-12" },
  ],
  tags: [{ gid: "7", name: "Urgent", color: "dark-red" }],
};

async function buildAsanaIntegration(
  user: User,
  token: string,
  workspaceId: string
) {
  const authentication = await IntegrationAuthentication.create({
    service: IntegrationService.Asana,
    userId: user.id,
    teamId: user.teamId,
    token,
    refreshToken: "refresh",
    expiresAt: addHours(new Date(), 1),
  });

  return Integration.create<Integration<IntegrationType.Embed>>({
    service: IntegrationService.Asana,
    type: IntegrationType.Embed,
    userId: user.id,
    teamId: user.teamId,
    authenticationId: authentication.id,
    settings: {
      asana: {
        user: { id: token, name: token },
        workspaces: [{ id: workspaceId, name: "Acme" }],
      },
    },
  });
}

/** Responds with a task to one token, and records every token that is used. */
function mockTask(data: object, allowedToken: string) {
  const tokens: (string | null)[] = [];
  server.use(
    http.get(`${api}/tasks/30`, ({ request }) => {
      const authorization = request.headers.get("Authorization");
      tokens.push(authorization);
      return authorization === `Bearer ${allowedToken}`
        ? HttpResponse.json({ data })
        : HttpResponse.json({ errors: [] }, { status: 404 });
    })
  );
  return tokens;
}

describe("Asana.getWorkspaces", () => {
  it("should follow pagination", async () => {
    server.use(
      http.get(`${api}/workspaces`, ({ request }) => {
        const offset = new URL(request.url).searchParams.get("offset");
        return HttpResponse.json(
          offset === "next"
            ? { data: [{ gid: "11", name: "B" }], next_page: null }
            : {
                data: [{ gid: "10", name: "A" }],
                next_page: { offset: "next", path: "", uri: "" },
              }
        );
      })
    );

    expect(await Asana.getWorkspaces("token")).toEqual([
      { gid: "10", name: "A" },
      { gid: "11", name: "B" },
    ]);
  });
});

describe("Asana.unfurl", () => {
  it("should unfurl a task with the connection of its workspace", async () => {
    const user = await buildUser();
    await buildAsanaIntegration(user, "a", "10");
    await buildAsanaIntegration(user, "b", "11");
    const tokens = mockTask(task, "b");

    const result = await Asana.unfurl(
      "https://app.asana.com/1/11/project/20/task/30",
      user
    );

    expect(tokens).toEqual(["Bearer b"]);
    expect(result).toMatchObject({
      type: UnfurlResourceType.Issue,
      id: "ENG-12",
      title: "Write docs",
      author: { name: "Ada" },
      labels: [{ name: "Urgent", color: "#fd767b" }],
      state: { type: "task", name: "incomplete" },
      assignee: { name: "Grace", avatarUrl: "https://example.com/grace.png" },
      dueDate: "2026-02-01",
    });
  });

  it("should try each connection when the url has no workspace", async () => {
    const user = await buildUser();
    await buildAsanaIntegration(user, "a", "10");
    await buildAsanaIntegration(user, "b", "11");
    const url = "https://app.asana.com/0/20/30/f";

    mockTask(task, "a");
    expect(await Asana.unfurl(url, user)).toMatchObject({ id: "ENG-12" });

    mockTask(task, "b");
    expect(await Asana.unfurl(url, user)).toMatchObject({ id: "ENG-12" });

    mockTask(task, "c");
    expect(await Asana.unfurl(url, user)).toHaveProperty("error");
  });

  it("should not use connections of another workspace or team", async () => {
    const user = await buildUser();
    await buildAsanaIntegration(user, "a", "10");
    const tokens = mockTask(task, "a");

    expect(
      await Asana.unfurl("https://app.asana.com/1/99/task/30", user)
    ).toBeUndefined();
    expect(
      await Asana.unfurl("https://app.asana.com/0/0/30", await buildUser())
    ).toBeUndefined();
    expect(tokens).toEqual([]);
  });

  it.each([
    [{ completed: true }, { type: "task", name: "completed" }],
    [{ resource_subtype: "milestone" }, { type: "milestone" }],
    [
      {
        resource_subtype: "approval",
        approval_status: "rejected",
        completed: true,
      },
      { type: "task", name: "rejected", color: "#f06a6a" },
    ],
  ])("should map the state of a task with %j", async (overrides, state) => {
    const user = await buildUser();
    await buildAsanaIntegration(user, "a", "10");
    mockTask({ ...task, custom_fields: [], ...overrides }, "a");

    expect(
      await Asana.unfurl("https://app.asana.com/1/10/task/30", user)
    ).toMatchObject({ id: "", state });
  });

  it("should unfurl a project", async () => {
    const user = await buildUser();
    await buildAsanaIntegration(user, "a", "10");
    server.use(
      http.get(`${api}/projects/20`, () =>
        HttpResponse.json({
          data: {
            gid: "20",
            name: "Launch",
            notes: "",
            permalink_url: "https://app.asana.com/1/10/project/20",
            color: "light-teal",
            completed: false,
            archived: false,
            created_at: "2026-01-01T00:00:00.000Z",
            due_on: "2026-02-01",
            owner: { gid: "1", name: "Ada", photo: null },
          },
        })
      ),
      http.get(`${api}/projects/20/task_counts`, () =>
        HttpResponse.json({ data: { num_tasks: 4, num_completed_tasks: 1 } })
      )
    );

    expect(
      await Asana.unfurl("https://app.asana.com/0/20/board", user)
    ).toMatchObject({
      type: UnfurlResourceType.Project,
      name: "Launch",
      description: null,
      color: "#5ec5dc",
      lead: { name: "Ada" },
      targetDate: "2026-02-01",
      state: { type: "active", name: "" },
      progress: 0.25,
    });
  });
});
