import { t } from "i18next";
import { z } from "zod";
import type { IntegrationType } from "@shared/types";
import { IntegrationService, UnfurlResourceType } from "@shared/types";
import { toError } from "@shared/utils/error";
import { Second } from "@shared/utils/time";
import Logger from "@server/logging/Logger";
import { Integration } from "@server/models";
import type User from "@server/models/User";
import type {
  UnfurlIssueOrPR,
  UnfurlProject,
  UnfurlSignature,
} from "@server/types";
import fetch from "@server/utils/fetch";
import { opts } from "@server/utils/i18n";
import { AsanaUtils } from "../shared/AsanaUtils";
import env from "./env";

const RefreshTokenResponseSchema = z.object({
  access_token: z.string(),
  refresh_token: z.string().optional(),
  expires_in: z.number(),
});

const AccessTokenResponseSchema = RefreshTokenResponseSchema.extend({
  refresh_token: z.string(),
  data: z.object({ gid: z.string(), name: z.string() }),
});

const WorkspaceSchema = z.object({ gid: z.string(), name: z.string() });

const UserSchema = z.object({
  name: z.string().optional(),
  photo: z.object({ image_60x60: z.string().nullish() }).nullish(),
});

const TaskSchema = z.object({
  name: z.string(),
  notes: z.string().nullish(),
  permalink_url: z.string(),
  completed: z.boolean(),
  resource_subtype: z.string(),
  approval_status: z.string().nullish(),
  created_at: z.string(),
  created_by: UserSchema.nullish(),
  assignee: UserSchema.nullish(),
  due_on: z.string().nullish(),
  due_at: z.string().nullish(),
  custom_fields: z
    .array(
      z.object({
        representation_type: z.string().nullish(),
        display_value: z.string().nullish(),
      })
    )
    .nullish(),
  tags: z.array(z.object({ name: z.string(), color: z.string().nullish() })),
});

const ProjectSchema = z.object({
  gid: z.string(),
  name: z.string(),
  notes: z.string().nullish(),
  permalink_url: z.string(),
  color: z.string().nullish(),
  completed: z.boolean(),
  archived: z.boolean(),
  created_at: z.string(),
  due_on: z.string().nullish(),
  owner: UserSchema.nullish(),
});

const TaskCountsSchema = z.object({
  num_tasks: z.number(),
  num_completed_tasks: z.number(),
});

type Task = z.infer<typeof TaskSchema>;
type Project = z.infer<typeof ProjectSchema>;
type TaskCounts = z.infer<typeof TaskCountsSchema>;

export class Asana {
  /**
   * Exchanges an OAuth code for an access token.
   *
   * @param code the OAuth code.
   * @returns the tokens, and the Asana user that authorized the connection.
   */
  public static async oauthAccess(code: string) {
    const res = await Asana.postOAuth(AsanaUtils.tokenUrl, {
      grant_type: "authorization_code",
      redirect_uri: AsanaUtils.callbackUrl(),
      code,
    });
    return AccessTokenResponseSchema.parse(await res.json());
  }

  /**
   * Exchanges a refresh token for a new access token.
   *
   * @param refreshToken the refresh token.
   * @returns the new access token.
   */
  public static async refreshToken(refreshToken: string) {
    const res = await Asana.postOAuth(AsanaUtils.tokenUrl, {
      grant_type: "refresh_token",
      refresh_token: refreshToken,
    });
    return RefreshTokenResponseSchema.parse(await res.json());
  }

  /**
   * Revokes a refresh token and all access tokens created from it.
   *
   * @param refreshToken the refresh token, Asana rejects access tokens.
   */
  public static async revokeAccess(refreshToken: string) {
    await Asana.postOAuth(AsanaUtils.revokeUrl, { token: refreshToken });
  }

  /**
   * Fetches the workspaces and organizations that the connected user can access.
   *
   * @param accessToken the OAuth access token.
   * @returns the workspaces.
   */
  public static async getWorkspaces(accessToken: string) {
    const workspaces: z.infer<typeof WorkspaceSchema>[] = [];
    let offset: string | undefined;

    for (let page = 0; page < Asana.maxPages; page++) {
      const res = await Asana.requestPage(
        accessToken,
        `/workspaces?limit=100&opt_fields=name${offset ? `&offset=${encodeURIComponent(offset)}` : ""}`,
        z.array(WorkspaceSchema)
      );
      workspaces.push(...res.data);
      offset = res.next_page?.offset;
      if (!offset) {
        break;
      }
    }

    return workspaces;
  }

  /**
   * Unfurls an Asana task or project with the connections of the actor's team.
   *
   * @param url the Asana resource url.
   * @param actor the user attempting to unfurl the url.
   * @returns the resource details.
   */
  public static unfurl: UnfurlSignature = async (url: string, actor?: User) => {
    const resource = URL.canParse(url)
      ? AsanaUtils.parseUrl(new URL(url))
      : undefined;

    if (!resource || !actor) {
      return;
    }

    const integrations = (await Integration.scope("withAuthentication").findAll(
      {
        where: {
          service: IntegrationService.Asana,
          teamId: actor.teamId,
        },
      }
    )) as Integration<IntegrationType.Embed>[];

    const { workspaceId } = resource;
    const candidates = workspaceId
      ? integrations.filter((integration) =>
          integration.settings.asana?.workspaces.some(
            (workspace) => workspace.id === workspaceId
          )
        )
      : integrations;

    if (candidates.length === 0) {
      return;
    }

    // Access differs per connected user, so try each until one can read it.
    let error = "Unknown error";
    for (const integration of candidates) {
      try {
        const accessToken =
          await integration.authentication.refreshTokenIfNeeded(
            (refreshToken) => Asana.refreshToken(refreshToken)
          );

        return resource.type === UnfurlResourceType.Project
          ? await Asana.unfurlProject(accessToken, resource.id, actor)
          : await Asana.unfurlTask(accessToken, resource.id, actor);
      } catch (err) {
        Logger.warn("Failed to fetch resource from Asana", toError(err));
        error = toError(err).message;
      }
    }

    return { error };
  };

  private static timeout = 10 * Second.ms;

  private static maxDescriptionLength = 10_000;

  private static maxPages = 10;

  private static async unfurlTask(
    accessToken: string,
    id: string,
    actor: User
  ) {
    const fields = [
      "name",
      "notes",
      "permalink_url",
      "completed",
      "resource_subtype",
      "approval_status",
      "created_at",
      "created_by.name",
      "created_by.photo.image_60x60",
      "assignee.name",
      "assignee.photo.image_60x60",
      "due_on",
      "due_at",
      "custom_fields.representation_type",
      "custom_fields.display_value",
      "tags.name",
      "tags.color",
    ];
    const task = await Asana.request(
      accessToken,
      `/tasks/${id}?opt_fields=${fields.join(",")}`,
      TaskSchema
    );

    return Asana.transformTask(task, actor);
  }

  private static async unfurlProject(
    accessToken: string,
    id: string,
    actor: User
  ) {
    const fields = [
      "name",
      "notes",
      "permalink_url",
      "color",
      "completed",
      "archived",
      "created_at",
      "due_on",
      "owner.name",
      "owner.photo.image_60x60",
    ];
    const [project, counts] = await Promise.all([
      Asana.request(
        accessToken,
        `/projects/${id}?opt_fields=${fields.join(",")}`,
        ProjectSchema
      ),
      Asana.request(
        accessToken,
        `/projects/${id}/task_counts?opt_fields=num_tasks,num_completed_tasks`,
        TaskCountsSchema
      ),
    ]);

    return Asana.transformProject(project, counts, actor);
  }

  private static transformTask(task: Task, actor: User) {
    const isApproval = task.resource_subtype === "approval";
    const status =
      (isApproval && task.approval_status) ||
      (task.completed ? "completed" : "incomplete");
    const customId = task.custom_fields?.find(
      (field) => field.representation_type === "custom_id"
    )?.display_value;

    return {
      type: UnfurlResourceType.Issue,
      url: task.permalink_url,
      // The gid is never shown in Asana, only the optional custom ID is.
      id: customId ?? "",
      title: task.name,
      description: task.notes?.slice(0, Asana.maxDescriptionLength) || null,
      author: {
        name: task.created_by?.name ?? t("Unknown", opts(actor)),
        avatarUrl: task.created_by?.photo?.image_60x60 ?? "",
      },
      labels: task.tags.map((tag) => ({
        name: tag.name,
        color: AsanaUtils.getColor(tag.color),
      })),
      state: {
        type: task.resource_subtype === "milestone" ? "milestone" : "task",
        name: status,
        color: AsanaUtils.getStatusColor(status),
      },
      createdAt: task.created_at,
      assignee: task.assignee
        ? {
            name: task.assignee.name ?? t("Unknown", opts(actor)),
            avatarUrl: task.assignee.photo?.image_60x60 ?? "",
          }
        : null,
      dueDate: task.due_at ?? task.due_on ?? null,
    } satisfies UnfurlIssueOrPR;
  }

  private static transformProject(
    project: Project,
    counts: TaskCounts,
    actor: User
  ) {
    const status = project.completed
      ? "complete"
      : project.archived
        ? "archived"
        : "active";

    return {
      type: UnfurlResourceType.Project,
      url: project.permalink_url,
      id: project.gid,
      name: project.name,
      color: AsanaUtils.getColor(project.color),
      description: project.notes?.slice(0, Asana.maxDescriptionLength) || null,
      lead: project.owner
        ? {
            name: project.owner.name ?? t("Unknown", opts(actor)),
            avatarUrl: project.owner.photo?.image_60x60 ?? "",
          }
        : null,
      state: {
        type: status,
        name: Asana.getStatusName(status, actor),
        color: AsanaUtils.getStatusColor(status),
      },
      labels: [],
      progress: counts.num_tasks
        ? counts.num_completed_tasks / counts.num_tasks
        : 0,
      createdAt: project.created_at,
      targetDate: project.due_on ?? null,
    } satisfies UnfurlProject;
  }

  private static getStatusName(status: string, actor: User) {
    switch (status) {
      case "complete":
        return t("Complete", opts(actor));
      case "archived":
        return t("Archived", opts(actor));
      default:
        return "";
    }
  }

  private static async postOAuth(url: string, params: Record<string, string>) {
    const res = await fetch(url, {
      method: "POST",
      timeout: Asana.timeout,
      headers: { Accept: "application/json" },
      body: new URLSearchParams({
        client_id: env.ASANA_CLIENT_ID!,
        client_secret: env.ASANA_CLIENT_SECRET!,
        ...params,
      }),
    });

    if (!res.ok) {
      throw new Error(`Error in Asana OAuth request; status: ${res.status}`);
    }

    return res;
  }

  private static async request<T>(
    accessToken: string,
    path: string,
    schema: z.ZodType<T>
  ): Promise<T> {
    return (await Asana.requestPage(accessToken, path, schema)).data;
  }

  private static async requestPage<T>(
    accessToken: string,
    path: string,
    schema: z.ZodType<T>
  ) {
    const res = await fetch(`${AsanaUtils.apiUrl}${path}`, {
      timeout: Asana.timeout,
      headers: {
        Accept: "application/json",
        Authorization: `Bearer ${accessToken}`,
      },
    });

    if (!res.ok) {
      throw new Error(`Error in Asana API request; status: ${res.status}`);
    }

    return z
      .object({
        data: schema,
        next_page: z.object({ offset: z.string() }).nullish(),
      })
      .parse(await res.json());
  }
}
