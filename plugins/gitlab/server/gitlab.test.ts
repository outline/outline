import { randomUUID } from "node:crypto";
import { addHours, subHours } from "date-fns";
import { http, HttpResponse } from "msw";
import { IntegrationService, IntegrationType } from "@shared/types";
import { Integration, IntegrationAuthentication } from "@server/models";
import { buildUser } from "@server/test/factories";
import { server } from "@server/test/msw";
import { GitLabIssueProvider } from "./GitLabIssueProvider";
import env from "./env";
import { GitLab } from "./gitlab";

const author = { id: 7, username: "octo", avatar_url: "https://a.test/a.png" };

const tokenResponse = {
  access_token: "new-token",
  token_type: "Bearer",
  expires_in: 7200,
  refresh_token: "new-refresh",
  scope: "read_api read_user",
  created_at: 0,
};

const buildBaseUrl = () => `https://${randomUUID()}.example.com`;

async function buildGitLabIntegration({
  teamId,
  userId,
  url,
  clientId = "client-id",
  clientSecret = "client-secret",
  expiresAt = addHours(new Date(), 1),
}: {
  teamId: string;
  userId: string;
  url?: string;
  clientId?: string | null;
  clientSecret?: string | null;
  expiresAt?: Date;
}) {
  const authentication = await IntegrationAuthentication.create({
    service: IntegrationService.GitLab,
    userId,
    teamId,
    clientId,
    clientSecret,
    token: "token",
    refreshToken: "refresh",
    expiresAt,
  });

  const integration = await Integration.create({
    service: IntegrationService.GitLab,
    type: IntegrationType.Embed,
    userId,
    teamId,
    authenticationId: authentication.id,
    settings: { gitlab: { url } },
  });
  return { integration, authentication };
}

describe("GitLab", () => {
  describe("getIssue", () => {
    it("should request the issue with an encoded project path", async () => {
      const customUrl = buildBaseUrl();
      let requestUrl: URL | undefined;
      let authorization: string | null = null;
      server.use(
        http.get(
          `${customUrl}/api/v4/projects/:project/issues`,
          ({ request }) => {
            requestUrl = new URL(request.url);
            authorization = request.headers.get("authorization");
            return HttpResponse.json([
              {
                iid: 12,
                title: "Fix it",
                description: "Details",
                web_url: `${customUrl}/group/repo/-/issues/12`,
                state: "opened",
                author,
                labels: [{ name: "bug", color: "#ff0000" }],
                created_at: "2026-01-01T00:00:00Z",
              },
            ]);
          }
        )
      );

      const issue = await GitLab.getIssue({
        accessToken: "token",
        customUrl,
        path: "group/repo",
        id: 12,
      });

      expect(issue.title).toEqual("Fix it");
      expect(requestUrl?.pathname).toEqual(
        "/api/v4/projects/group%2Frepo/issues"
      );
      expect(requestUrl?.searchParams.get("iids[]")).toEqual("12");
      expect(authorization).toEqual("Bearer token");
    });
  });

  describe("getProjects", () => {
    it("should follow pagination", async () => {
      const pages: (string | null)[] = [];
      server.use(
        http.get("https://gitlab.com/api/v4/projects", ({ request }) => {
          const page = new URL(request.url).searchParams.get("page");
          pages.push(page);
          return HttpResponse.json(
            [
              {
                id: Number(page),
                name: `project-${page}`,
                namespace: { id: 1, full_path: "group" },
              },
            ],
            { headers: { "x-next-page": page === "1" ? "2" : "" } }
          );
        })
      );

      const projects = await GitLab.getProjects({
        accessToken: "token",
      });

      expect(pages).toEqual(["1", "2"]);
      expect(projects.map((project) => project.name)).toEqual([
        "project-1",
        "project-2",
      ]);
    });
  });

  describe("oauthAccess", () => {
    it("should require client credentials for a custom url", async () => {
      const customUrl = buildBaseUrl();
      const requests: string[] = [];
      server.use(
        http.post(`${customUrl}/oauth/token`, ({ request }) => {
          requests.push(request.url);
          return HttpResponse.json(tokenResponse);
        })
      );

      await expect(
        GitLab.oauthAccess({ code: "code", customUrl })
      ).rejects.toThrow("client credentials");
      expect(requests).toEqual([]);
    });
  });

  describe("fetchSources", () => {
    it("should use the url of the given integration", async () => {
      const user = await buildUser();
      const props = { teamId: user.teamId, userId: user.id };
      const customUrl = buildBaseUrl();
      const otherUrl = buildBaseUrl();
      await buildGitLabIntegration({ ...props, url: otherUrl });
      const { integration } = await buildGitLabIntegration({
        ...props,
        url: customUrl,
      });
      const hosts: string[] = [];
      server.use(
        ...[customUrl, otherUrl].map((url) =>
          http.get(`${url}/api/v4/projects`, () => {
            hosts.push(url);
            return HttpResponse.json([]);
          })
        )
      );

      await new GitLabIssueProvider().fetchSources(integration);

      expect(hosts).toEqual([customUrl]);
    });

    it("should not fetch when a custom url has no client credentials", async () => {
      const user = await buildUser();
      const customUrl = buildBaseUrl();
      const { integration } = await buildGitLabIntegration({
        teamId: user.teamId,
        userId: user.id,
        url: customUrl,
        clientId: null,
        clientSecret: null,
      });
      const requests: string[] = [];
      server.use(
        http.get(`${customUrl}/api/v4/projects`, ({ request }) => {
          requests.push(request.url);
          return HttpResponse.json([]);
        })
      );

      const sources = await new GitLabIssueProvider().fetchSources(integration);

      expect(sources).toEqual([]);
      expect(requests).toEqual([]);
    });
  });

  describe("unfurl", () => {
    it("should refresh an expired token and use the new token", async () => {
      const user = await buildUser();
      const customUrl = buildBaseUrl();
      const { authentication } = await buildGitLabIntegration({
        teamId: user.teamId,
        userId: user.id,
        url: customUrl,
        expiresAt: subHours(new Date(), 1),
      });
      let tokenRequest: Record<string, string> | undefined;
      let authorization: string | null = null;
      server.use(
        http.post(`${customUrl}/oauth/token`, async ({ request }) => {
          tokenRequest = (await request.json()) as Record<string, string>;
          return HttpResponse.json(tokenResponse);
        }),
        http.get(
          `${customUrl}/api/v4/projects/:project/merge_requests/5`,
          ({ request }) => {
            authorization = request.headers.get("authorization");
            return HttpResponse.json({
              iid: 5,
              title: "Change",
              web_url: `${customUrl}/group/repo/-/merge_requests/5`,
              state: "opened",
              author,
              created_at: "2026-01-01T00:00:00Z",
            });
          }
        )
      );

      const result = await GitLab.unfurl(
        `${customUrl}/group/repo/-/merge_requests/5`,
        user
      );

      expect(result).toMatchObject({ title: "Change" });
      expect(tokenRequest).toMatchObject({
        grant_type: "refresh_token",
        refresh_token: "refresh",
        client_id: "client-id",
        client_secret: "client-secret",
      });
      expect(authorization).toEqual("Bearer new-token");

      await authentication.reload();
      expect(authentication.token).toEqual("new-token");
      expect(authentication.refreshToken).toEqual("new-refresh");
    });

    it("should refresh a GitLab.com token with the server credentials", async () => {
      const user = await buildUser();
      await buildGitLabIntegration({
        teamId: user.teamId,
        userId: user.id,
        clientId: null,
        clientSecret: null,
        expiresAt: subHours(new Date(), 1),
      });
      let tokenRequest: Record<string, string> | undefined;
      let authorization: string | null = null;
      server.use(
        http.post("https://gitlab.com/oauth/token", async ({ request }) => {
          tokenRequest = (await request.json()) as Record<string, string>;
          return HttpResponse.json(tokenResponse);
        }),
        http.get(
          "https://gitlab.com/api/v4/projects/:project/merge_requests/5",
          ({ request }) => {
            authorization = request.headers.get("authorization");
            return HttpResponse.json({}, { status: 404 });
          }
        )
      );

      await GitLab.unfurl(
        "https://gitlab.com/group/repo/-/merge_requests/5",
        user
      );

      expect(tokenRequest).toMatchObject({
        client_id: env.GITLAB_CLIENT_ID,
        client_secret: env.GITLAB_CLIENT_SECRET,
      });
      expect(authorization).toEqual("Bearer new-token");
    });

    it.each([
      {
        name: "a custom url without client credentials",
        url: "https://gitlab.example.com",
        clientId: null,
        clientSecret: null,
      },
      { name: "client credentials without a custom url", url: undefined },
    ])("should not send requests for $name", async ({ name: _, ...props }) => {
      const user = await buildUser();
      await buildGitLabIntegration({
        teamId: user.teamId,
        userId: user.id,
        expiresAt: subHours(new Date(), 1),
        ...props,
      });
      const baseUrl = props.url ?? "https://gitlab.com";
      const requests: string[] = [];
      server.use(
        http.all(`${baseUrl}/*`, ({ request }) => {
          requests.push(request.url);
          return HttpResponse.json(tokenResponse);
        })
      );

      const result = await GitLab.unfurl(
        `${baseUrl}/group/repo/-/merge_requests/5`,
        user
      );

      expect(result).toHaveProperty("error");
      expect(requests).toEqual([]);
    });

    it("should unfurl a project without progress when statistics fail", async () => {
      const user = await buildUser();
      const customUrl = buildBaseUrl();
      await buildGitLabIntegration({
        teamId: user.teamId,
        userId: user.id,
        url: customUrl,
      });
      server.use(
        http.get(`${customUrl}/api/v4/projects/:project`, () =>
          HttpResponse.json({
            id: 1,
            name: "repo",
            web_url: `${customUrl}/group/repo`,
            visibility: "public",
            created_at: "2026-01-01T00:00:00Z",
          })
        ),
        http.get(
          `${customUrl}/api/v4/projects/:project/issues_statistics`,
          () => HttpResponse.json({}, { status: 500 })
        )
      );

      const result = await GitLab.unfurl(`${customUrl}/group/repo`, user);

      expect(result).toMatchObject({ name: "repo", progress: undefined });
    });

    it("should not return the response body of a failed request", async () => {
      const user = await buildUser();
      const customUrl = buildBaseUrl();
      await buildGitLabIntegration({
        teamId: user.teamId,
        userId: user.id,
        url: customUrl,
      });
      server.use(
        http.get(`${customUrl}/api/v4/projects/:project/merge_requests/5`, () =>
          HttpResponse.json({ message: "secret" }, { status: 500 })
        )
      );

      const result = await GitLab.unfurl(
        `${customUrl}/group/repo/-/merge_requests/5`,
        user
      );

      expect(result).toEqual({
        error:
          "Error while requesting /projects/group%2Frepo/merge_requests/5 from GitLab; status: 500",
      });
    });
  });
});
