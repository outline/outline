import { toError } from "@shared/utils/error";
import type { IssueSource } from "@shared/schema";
import { IntegrationService, type IntegrationType } from "@shared/types";
import Logger from "@server/logging/Logger";
import { Integration, IntegrationAuthentication } from "@server/models";
import { BaseIssueProvider } from "@server/utils/BaseIssueProvider";
import { GitLab } from "./gitlab";
import { sequelize } from "@server/storage/database";
import { Op, type WhereOptions } from "sequelize";

interface GitLabWebhookPayload {
  event_name?: string;
  old_full_path?: string;
  old_username?: string;
  full_path?: string;
  username?: string;
  group_id?: string;
  user_id?: string;
  project_id?: string | number;
  project_namespace_id?: string | number;
  name?: string;
  path_with_namespace?: string;
  changes?: { before: string }[];
  project?: {
    name: string;
    path_with_namespace: string;
  };
}

export class GitLabIssueProvider extends BaseIssueProvider {
  constructor() {
    super(IntegrationService.GitLab);
  }

  async fetchSources(
    integration: Integration<IntegrationType.Embed>
  ): Promise<IssueSource[]> {
    await integration.reload({
      include: [
        {
          model: IntegrationAuthentication,
          as: "authentication",
          required: true,
        },
      ],
    });

    if (!integration.authentication) {
      Logger.warn("GitLab integration without authentication");
      return [];
    }

    const sources: IssueSource[] = [];

    try {
      const projects = await GitLab.getProjects({
        accessToken: integration.authentication.token,
        customUrl: integration.settings?.gitlab?.url,
        clientId: integration.authentication.clientId,
        clientSecret: integration.authentication.clientSecret,
      });

      sources.push(
        ...projects.map<IssueSource>((project) => ({
          id: String(project.id),
          name: project.name,
          owner: {
            id: String(project.namespace.id),
            name: project.namespace.full_path,
          },
          service: IntegrationService.GitLab,
        }))
      );
    } catch (err) {
      Logger.warn("Failed to fetch projects from GitLab", toError(err));
    }

    return sources;
  }

  async handleWebhook({
    payload,
    headers,
    teamId,
  }: {
    payload: Record<string, unknown>;
    headers: Record<string, unknown>;
    teamId: string | null | undefined;
  }) {
    const hookId = headers["x-gitlab-webhook-uuid"] as string;
    const typedPayload = payload as GitLabWebhookPayload;
    const eventName = typedPayload.event_name;

    if (!eventName) {
      Logger.warn(
        `Received GitLab webhook without event name; hookId: ${hookId}, eventName: ${eventName}`
      );
      return;
    }

    if (teamId === undefined) {
      Logger.warn(`Received GitLab webhook without authorization scope`);
      return;
    }

    switch (eventName) {
      case "project_update":
      case "project_transfer":
      case "project_rename":
        await this.updateProject(typedPayload, teamId);
        break;
      case "repository_update":
        await this.createProject(typedPayload, teamId);
        break;
      case "project_destroy":
        await this.destroyProject(typedPayload, teamId);
        break;
      case "group_rename":
      case "user_rename":
        await this.updateNamespace(typedPayload, teamId);
        break;
      case "user_destroy":
      case "group_destroy":
        await this.destroyNamespace(typedPayload, teamId);
        break;
      default:
        break;
    }
  }

  private async updateNamespace(
    payload: GitLabWebhookPayload,
    teamId: string | null
  ) {
    const name = payload.old_full_path ?? payload.old_username;
    const where = {
      service: IntegrationService.GitLab,
      ...(teamId ? { teamId } : {}),
      [Op.and]: sequelize.literal(`"issueSources"::jsonb @> :jsonCondition`),
    };
    const jsonCondition = JSON.stringify([{ owner: { name } }]);

    await sequelize.transaction(async (transaction) => {
      const integration = (await Integration.findOne({
        where,
        replacements: { jsonCondition },
        lock: transaction.LOCK.NO_KEY_UPDATE,
        transaction,
      })) as Integration<IntegrationType.Embed>;

      if (!integration) {
        Logger.warn(`GitLab namespace_update event without integration;`);
        return;
      }

      const newName = payload.full_path ?? payload.username;
      if (!newName) {
        Logger.warn(`GitLab namespace_update event without new name`);
        return;
      }

      const sources = integration.issueSources ?? [];
      const updatedSources = sources.map((source) => {
        if (source.owner.name === name) {
          return {
            ...source,
            owner: {
              id: payload.group_id || source.owner.id,
              name: newName,
            },
          };
        }
        return source;
      });

      integration.issueSources = updatedSources;
      integration.changed("issueSources", true);
      await integration.save({ transaction });
    });
  }

  private async destroyNamespace(
    payload: GitLabWebhookPayload,
    teamId: string | null
  ) {
    if (!payload.user_id && !payload.full_path) {
      Logger.warn(
        `GitLab namespace_destroy event without user_id or full_path`
      );
      return;
    }

    let replacements = {};
    const whereCondition: WhereOptions = {
      service: IntegrationService.GitLab,
      ...(teamId ? { teamId } : {}),
      ...(payload.user_id && {
        "settings.gitlab.installation.account.id": payload.user_id,
      }),
      ...(!payload.user_id &&
        payload.full_path && {
          [Op.and]: sequelize.literal(
            `"issueSources"::jsonb @> :jsonCondition`
          ),
        }),
    };

    if (!payload.user_id && payload.full_path) {
      replacements = {
        jsonCondition: JSON.stringify([{ owner: { name: payload.full_path } }]),
      };
    }

    await sequelize.transaction(async (transaction) => {
      const integrations = (await Integration.findAll({
        where: whereCondition,
        replacements,
        lock: transaction.LOCK.NO_KEY_UPDATE,
        transaction,
      })) as Integration<IntegrationType.Embed>[];

      if (!integrations.length) {
        Logger.warn(`GitLab namespace_destroy event without integration;`);
        return;
      }

      for (const integration of integrations) {
        if (payload.full_path) {
          const sources =
            integration.issueSources?.filter(
              (source) => payload.full_path !== source.owner.name
            ) ?? [];

          integration.issueSources = sources;
          integration.changed("issueSources", true);
          await integration.save({ transaction });
        } else if (payload.user_id) {
          await integration.destroy({ transaction });
        }
      }
    });
  }

  private async destroyProject(
    payload: GitLabWebhookPayload,
    teamId: string | null
  ) {
    await sequelize.transaction(async (transaction) => {
      const integrations = await Integration.findAll({
        where: {
          service: IntegrationService.GitLab,
          ...(teamId ? { teamId } : {}),
          [Op.and]: sequelize.where(
            sequelize.literal(`"issueSources"::jsonb @> :projectJson`),
            Op.eq,
            true
          ),
        },
        replacements: {
          projectJson: JSON.stringify([{ id: String(payload.project_id) }]),
        },
        lock: transaction.LOCK.NO_KEY_UPDATE,
        transaction,
      });

      if (!integrations.length) {
        Logger.warn(`GitLab project_destroy event without integration;`);
        return;
      }

      for (const integration of integrations) {
        const sources =
          integration.issueSources?.filter(
            (source) => String(payload.project_id) !== source.id
          ) ?? [];

        integration.issueSources = sources;
        integration.changed("issueSources", true);
        await integration.save({ transaction });
      }
    });
  }

  private async createProject(
    payload: GitLabWebhookPayload,
    teamId: string | null
  ) {
    const createEvent = payload.changes?.some((p: { before: string }) =>
      /^0{40}$/.test(p.before)
    );

    if (!createEvent) {
      return;
    }

    const project = payload.project;
    if (!project || !payload.project_id) {
      return;
    }

    await sequelize.transaction(async (transaction) => {
      const integration = (await Integration.findOne({
        where: {
          service: IntegrationService.GitLab,
          ...(teamId ? { teamId } : {}),
          "settings.gitlab.installation.account.id": payload.user_id,
        },
        lock: transaction.LOCK.NO_KEY_UPDATE,
        transaction,
      })) as Integration<IntegrationType.Embed>;

      if (!integration) {
        Logger.warn(`GitLab project_create event without integration;`);
        return;
      }

      const owner = {
        id: "", // namespace.id is not provided in this webhook payload
        name: project.path_with_namespace.split("/").slice(0, -1).join("/"),
      };
      const sources = integration.issueSources ?? [];
      sources.push({
        id: String(payload.project_id),
        name: project.name,
        service: IntegrationService.GitLab,
        owner,
      });

      integration.issueSources = sources;
      integration.changed("issueSources", true);
      await integration.save({ transaction });
    });
  }

  private async updateProject(
    payload: GitLabWebhookPayload,
    teamId: string | null
  ) {
    if (!payload.name || !payload.path_with_namespace) {
      return;
    }
    const newName = payload.name;
    const pathWithNamespace = payload.path_with_namespace;

    await sequelize.transaction(async (transaction) => {
      const integrations = await Integration.findAll({
        where: {
          service: IntegrationService.GitLab,
          ...(teamId ? { teamId } : {}),
          [Op.and]: sequelize.where(
            sequelize.literal(`"issueSources"::jsonb @> :projectJson`),
            Op.eq,
            true
          ),
        },
        replacements: {
          projectJson: JSON.stringify([{ id: String(payload.project_id) }]),
        },
        lock: transaction.LOCK.NO_KEY_UPDATE,
        transaction,
      });

      if (!integrations.length) {
        Logger.warn(`GitLab project_update event without integration;`);
        return;
      }

      for (const integration of integrations) {
        const source = integration.issueSources?.find(
          (s) => s.id === String(payload.project_id)
        );

        if (source) {
          source.name = newName;
          source.owner.name = pathWithNamespace
            .split("/")
            .slice(0, -1)
            .join("/");
          source.owner.id = String(payload.project_namespace_id);
          integration.changed("issueSources", true);
          await integration.save({ transaction });
        }
      }
    });
  }
}
