import { http, HttpResponse } from "msw";
import { IntegrationService } from "@shared/types";
import { Integration, IntegrationAuthentication } from "@server/models";
import { buildAdmin, buildUser, buildViewer } from "@server/test/factories";
import { server as msw } from "@server/test/msw";
import { getTestServer } from "@server/test/support";

const server = getTestServer();

describe("#asana.callback", () => {
  it("should reject callback when state nonce does not match cookie", async () => {
    const user = await buildUser();
    const state = JSON.stringify({
      teamId: user.teamId,
      nonce: "attacker-nonce",
    });
    const res = await server.get(
      `/api/asana.callback?state=${encodeURIComponent(state)}&code=123`,
      user,
      { redirect: "manual" }
    );
    const body = await res.json();
    expect(res.status).toEqual(400);
    expect(body.error).toEqual("state_mismatch");
  });

  it("should reject callback when nonce is missing from state", async () => {
    const user = await buildUser();
    const state = JSON.stringify({ teamId: user.teamId });
    const res = await server.get(
      `/api/asana.callback?state=${encodeURIComponent(state)}&code=123`,
      user,
      { redirect: "manual" }
    );
    expect(res.status).toEqual(400);
  });

  it("should fail when state is not valid JSON", async () => {
    const user = await buildUser();
    const res = await server.get(
      `/api/asana.callback?state=bad&code=123`,
      user,
      { redirect: "manual" }
    );
    expect(res.status).toEqual(400);
  });

  it.each([
    ["member", buildUser],
    ["viewer", buildViewer],
  ])("should not allow a %s to create an integration", async (_, build) => {
    const user = await build();
    const state = JSON.stringify({ teamId: user.teamId, nonce: "nonce" });
    const res = await server.get(
      `/api/asana.callback?state=${encodeURIComponent(state)}&code=123`,
      user,
      {
        redirect: "manual",
        headers: { Cookie: "asanaOAuthNonce=nonce" },
      }
    );
    expect(res.status).toEqual(403);
  });

  it("should connect several accounts and update one that reconnects", async () => {
    const admin = await buildAdmin();
    const where = { teamId: admin.teamId, service: IntegrationService.Asana };

    const connect = async (gid: string, workspaces: string[]) => {
      msw.use(
        http.post("https://app.asana.com/-/oauth_token", () =>
          HttpResponse.json({
            access_token: "access",
            refresh_token: "refresh",
            expires_in: 3600,
            data: { gid, name: "Ada" },
          })
        ),
        http.get("https://app.asana.com/api/1.0/workspaces", () =>
          HttpResponse.json({
            data: workspaces.map((id) => ({ gid: id, name: `W${id}` })),
          })
        )
      );
      const state = JSON.stringify({ teamId: admin.teamId, nonce: "nonce" });
      const res = await server.get(
        `/api/asana.callback?state=${encodeURIComponent(state)}&code=123`,
        admin,
        { redirect: "manual", headers: { Cookie: "asanaOAuthNonce=nonce" } }
      );
      expect(res.status).toEqual(302);
      expect(res.headers.get("location")).not.toContain("error");
    };

    await Promise.all([connect("1", ["10"]), connect("1", ["10"])]);
    await connect("2", ["11"]);
    await connect("1", ["10", "12"]);

    const integrations = await Integration.findAll({
      where,
      order: [["createdAt", "ASC"]],
    });
    expect(integrations.map((integration) => integration.settings)).toEqual([
      {
        asana: {
          user: { id: "1", name: "Ada" },
          workspaces: [
            { id: "10", name: "W10" },
            { id: "12", name: "W12" },
          ],
        },
      },
      {
        asana: {
          user: { id: "2", name: "Ada" },
          workspaces: [{ id: "11", name: "W11" }],
        },
      },
    ]);
    expect(await IntegrationAuthentication.count({ where })).toEqual(2);
  });
});
