import type { Issue, LinearClient, WorkflowState } from "@linear/sdk";
import { toError } from "@shared/utils/error";
import fetch from "@server/utils/fetch";
import { sortBy } from "es-toolkit/compat";
import { z } from "zod";
import type { IntegrationType } from "@shared/types";
import { IntegrationService, UnfurlResourceType } from "@shared/types";
import Logger from "@server/logging/Logger";
import { Integration } from "@server/models";
import type User from "@server/models/User";
import type {
  UnfurlIssueOrPR,
  UnfurlProject,
  UnfurlSignature,
} from "@server/types";
import { LinearUtils } from "../shared/LinearUtils";
import env from "./env";
import { Minute } from "@shared/utils/time";
import { opts } from "@server/utils/i18n";
import { t } from "i18next";

const AccessTokenResponseSchema = z.object({
  access_token: z.string(),
  // Linear is in the process of switching to short-lived refresh tokens. Some apps
  // may not return a refresh token before April 2026, hence it's optional here.
  refresh_token: z.string().optional(),
  token_type: z.string(),
  expires_in: z.number(),
  scope: z.string(),
});

export class Linear {
  private static supportedUnfurls = [
    UnfurlResourceType.Issue,
    UnfurlResourceType.Project,
  ];

  static async oauthAccess(code: string) {
    const headers = {
      "Content-Type": "application/x-www-form-urlencoded",
      Accept: "application/json",
    };

    const body = new URLSearchParams();
    body.set("code", code);
    body.set("client_id", env.LINEAR_CLIENT_ID!);
    body.set("client_secret", env.LINEAR_CLIENT_SECRET!);
    body.set("redirect_uri", LinearUtils.callbackUrl());
    body.set("grant_type", "authorization_code");

    const res = await fetch(LinearUtils.tokenUrl, {
      method: "POST",
      headers,
      body,
    });

    if (res.status !== 200) {
      throw new Error(
        `Error while exchanging oauth code from Linear; status: ${res.status}`
      );
    }

    return AccessTokenResponseSchema.parse(await res.json());
  }

  static async refreshToken(refreshToken: string) {
    const headers = {
      "Content-Type": "application/x-www-form-urlencoded",
      Accept: "application/json",
    };

    const body = new URLSearchParams();
    body.set("refresh_token", refreshToken);
    body.set("client_id", env.LINEAR_CLIENT_ID!);
    body.set("client_secret", env.LINEAR_CLIENT_SECRET!);
    body.set("grant_type", "refresh_token");

    const res = await fetch(LinearUtils.tokenUrl, {
      method: "POST",
      headers,
      body,
    });

    if (res.status !== 200) {
      throw new Error(
        `Error while refreshing access token from Linear; status: ${res.status}`
      );
    }

    return AccessTokenResponseSchema.parse(await res.json());
  }

  static async revokeAccess(accessToken: string) {
    const headers = {
      Authorization: `Bearer ${accessToken}`,
    };

    await fetch(LinearUtils.revokeUrl, {
      method: "POST",
      headers,
    });
  }

  static async getInstalledWorkspace(accessToken: string) {
    const client = await Linear.createClient(accessToken);
    return client.organization;
  }

  /**
   *
   * @param url Linear resource url
   * @param actor User attempting to unfurl resource url
   * @returns An object containing resource details e.g, a Linear issue or project details
   */
  static unfurl: UnfurlSignature = async (url: string, actor?: User) => {
    const resource = Linear.parseUrl(url);

    if (!resource || !actor) {
      return;
    }

    const integrations = (await Integration.scope("withAuthentication").findAll(
      {
        where: {
          service: IntegrationService.Linear,
          teamId: actor.teamId,
        },
      }
    )) as Integration<IntegrationType.Embed>[];

    if (integrations.length === 0) {
      return;
    }

    // Prefer integration with matching workspaceKey, otherwise pick the first one
    const integration =
      integrations.find(
        (int) => int.settings.linear?.workspace.key === resource.workspaceKey
      ) ?? integrations[0];

    try {
      const client = await Linear.clientForIntegration(integration);

      switch (resource.type) {
        case UnfurlResourceType.Issue:
          return await Linear.unfurlIssue(client, resource.id, actor);
        case UnfurlResourceType.Project:
          return await Linear.unfurlProject(client, resource.id, actor);
        default:
          return;
      }
    } catch (err) {
      const error = toError(err);
      Logger.warn("Failed to fetch resource from Linear", error);
      return { error: error.message || "Unknown error" };
    }
  };

  /**
   * Whether an integration was authorized with the scope needed to add and
   * remove links on Linear issues and projects.
   *
   * @param integration the Linear integration, loaded with its authentication.
   * @returns true if the integration can write to Linear.
   */
  static canWrite(integration: Integration) {
    return !!integration.authentication?.scopes.includes("write");
  }

  /**
   * Creates a Linear API client for an integration, refreshing its access
   * token if needed.
   *
   * @param integration the Linear integration, loaded with its authentication.
   * @returns a configured Linear client.
   */
  static async clientForIntegration(
    integration: Integration<IntegrationType.Embed>
  ) {
    const accessToken = await integration.authentication.refreshTokenIfNeeded(
      async (refreshToken: string) => Linear.refreshToken(refreshToken),
      5 * Minute.ms
    );
    return Linear.createClient(accessToken);
  }

  /**
   * Creates a Linear API client, loading the ESM-only SDK on demand.
   *
   * @param accessToken the OAuth access token to authenticate with.
   * @returns a configured Linear client.
   */
  private static async createClient(accessToken: string) {
    const { LinearClient: Client } = await import("@linear/sdk");
    return new Client({ accessToken });
  }

  private static async unfurlIssue(
    client: LinearClient,
    id: string,
    actor: User | undefined
  ) {
    const issue = await client.issue(id);

    if (!issue) {
      return { error: "Resource not found" };
    }

    const [author, assignee, state, labels] = await Promise.all([
      issue.creator,
      issue.assignee,
      issue.state,
      issue.paginate((args) => issue.labels(args), {}),
    ]);

    if (!state || !labels) {
      return { error: "Failed to fetch auxiliary data from Linear" };
    }

    const completionPercentage = await Linear.completionPercentage(
      client,
      issue,
      state
    );

    return {
      type: UnfurlResourceType.Issue,
      url: issue.url,
      id: issue.identifier,
      title: issue.title,
      description: issue.description ?? null,
      author: {
        name:
          author?.name ??
          issue.botActor?.userDisplayName ??
          issue.botActor?.name ??
          t("Unknown", opts(actor)),
        avatarUrl: author?.avatarUrl ?? "",
      },
      labels: labels.map((label) => ({
        name: label.name,
        color: label.color,
      })),
      state: {
        type: state.type,
        name: state.name,
        color: state.color,
        completionPercentage,
      },
      createdAt: issue.createdAt.toISOString(),
      assignee: assignee
        ? { name: assignee.name, avatarUrl: assignee.avatarUrl ?? "" }
        : null,
      dueDate: issue.dueDate ?? null,
    } satisfies UnfurlIssueOrPR;
  }

  private static async unfurlProject(
    client: LinearClient,
    id: string,
    _actor: User | undefined
  ) {
    const project = await client.project(id);

    if (!project) {
      return { error: "Resource not found" };
    }

    const [lead, status, labels] = await Promise.all([
      project.lead,
      project.status,
      project.paginate((args) => project.labels(args), {}),
    ]);

    if (!status || !labels) {
      return { error: "Failed to fetch auxiliary data from Linear" };
    }

    return {
      type: UnfurlResourceType.Project,
      url: project.url,
      id: project.id,
      name: project.name,
      color: project.color ?? status.color,
      description: project.description ?? null,
      lead: lead
        ? {
            name: lead.name,
            avatarUrl: lead.avatarUrl ?? "",
          }
        : null,
      state: {
        type: status.type,
        name: status.name,
        color: status.color,
      },
      labels: labels.map((label) => ({
        name: label.name,
        color: label.color,
      })),
      progress: project.progress,
      createdAt: project.createdAt.toISOString(),
      targetDate: project.targetDate ?? null,
    } satisfies UnfurlProject;
  }

  private static async completionPercentage(
    client: LinearClient,
    issue: Issue,
    state: WorkflowState
  ) {
    const defaultCompletionPercentage = 0.5; // fallback when we cannot determine actual value.

    if (state.type !== "started") {
      return defaultCompletionPercentage;
    }

    const team = await issue.team;
    if (!team) {
      return defaultCompletionPercentage;
    }

    const allStates = await client.paginate(
      (args) => client.workflowStates(args),
      {
        filter: {
          team: { id: { eq: team.id } },
          type: { eq: "started" },
        },
      }
    );
    const states = sortBy(
      allStates.map((s) => ({
        name: s.name,
        position: s.position,
      })),
      (s) => s.position
    );

    const idx = states.findIndex((s) => s.name === state.name);

    if (idx === -1) {
      return defaultCompletionPercentage;
    } else if (states.length === 1) {
      return 0.5;
    } else if (states.length === 2) {
      return idx === 0 ? 0.5 : 0.75;
    } else {
      return (idx + 1) / (states.length + 1); // add 1 to states for the "done" state.
    }
  }

  /**
   * Parses a given URL and returns resource identifiers for Linear specific URLs
   *
   * @param url URL to parse
   * @returns An object containing resource identifiers - `workspaceKey`, `type`, `id` and `name`.
   */
  static parseUrl(url: string) {
    try {
      const { hostname, pathname } = new URL(url);
      if (hostname !== "linear.app") {
        return;
      }

      const parts = pathname.split("/");
      const workspaceKey = parts[1];
      const type = parts[2] ? (parts[2] as UnfurlResourceType) : undefined;
      const id = parts[3];
      const name = parts[4];

      if (!type || !Linear.supportedUnfurls.includes(type)) {
        return;
      }

      return { workspaceKey, type, id, name };
    } catch (_err) {
      // Invalid URL format
      return;
    }
  }
}
