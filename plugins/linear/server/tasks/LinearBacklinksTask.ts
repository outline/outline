import type { LinearClient } from "@linear/sdk";
import { isEqual, uniq } from "es-toolkit";
import type { IntegrationType } from "@shared/types";
import {
  IntegrationService,
  MentionType,
  UnfurlResourceType,
} from "@shared/types";
import Logger from "@server/logging/Logger";
import { Document, Integration, Revision, Team } from "@server/models";
import { DocumentHelper } from "@server/models/helpers/DocumentHelper";
import { BaseTask } from "@server/queues/tasks/base/BaseTask";
import { Linear } from "../linear";

interface Props {
  /** The document to sync links for. */
  documentId: string;
  /** The revision that triggered the sync, if any. */
  revisionId?: string;
}

type LinearResource = NonNullable<ReturnType<typeof Linear.parseUrl>>;

interface DocumentLink {
  /** The ID of the document. */
  documentId: string;
  /** The current URL of the document. */
  url: string;
  /** The title of the link. */
  title: string;
  /** The URL of the icon shown next to the link. */
  iconUrl: string;
  /** The start of every URL to the document, whatever its slug. */
  prefix: string;
  /** The end of every URL to the document, whatever its slug. */
  suffix: string;
}

/**
 * Adds a link to the document on every Linear issue and project that the
 * document mentions, and removes the link where it no longer mentions them.
 */
export default class LinearBacklinksTask extends BaseTask<Props> {
  public async perform({ documentId, revisionId }: Props) {
    const document = await Document.findByPk(documentId, { paranoid: false });
    if (!document) {
      return;
    }

    let previousUrls: string[] = [];

    if (revisionId) {
      if (!document.publishedAt) {
        return;
      }

      const revision = await Revision.findByPk(revisionId);
      if (!revision) {
        return;
      }

      // Only call Linear when the mentioned resources or the title change.
      const before = await revision.before();
      const currentUrls = linearUrls(revision);
      previousUrls = before ? linearUrls(before) : [];
      if (
        isEqual(currentUrls, previousUrls) &&
        (!currentUrls.length || before?.title === revision.title)
      ) {
        return;
      }
    } else {
      // Restoring an old revision creates no revision, so check what was mentioned before.
      const latest = await Revision.findLatest(documentId);
      previousUrls = latest ? linearUrls(latest) : [];
    }

    const [team, integrations] = await Promise.all([
      Team.findByPk(document.teamId, { rejectOnEmpty: true }),
      Integration.scope("withAuthentication").findAll({
        where: {
          teamId: document.teamId,
          service: IntegrationService.Linear,
        },
      }) as Promise<Integration<IntegrationType.Embed>[]>,
    ]);

    const prefix = `${team.url}/doc/`;
    const suffix = `-${document.urlId}`;
    const link: DocumentLink = {
      documentId: document.id,
      url: `${team.url}${document.path}`,
      title: document.displayTitle,
      iconUrl: `${team.url}/images/icon-192.png`,
      prefix,
      suffix,
    };
    const documentUrls = linearUrls(document);
    const linked =
      document.publishedAt && !document.deletedAt
        ? parseUrls(documentUrls)
        : [];

    // Projects have no lookup by URL, so check every project that was mentioned.
    const mentioned = parseUrls([...previousUrls, ...documentUrls]);

    for (const integration of integrations.filter(Linear.canWrite)) {
      const workspaceKey = integration.settings.linear?.workspace.key;
      const ids = (resources: LinearResource[], type: UnfurlResourceType) =>
        uniq(
          resources
            .filter((r) => r.workspaceKey === workspaceKey && r.type === type)
            .map((r) => r.id)
        );

      const client = await Linear.clientForIntegration(integration);
      await this.syncIssues(
        client,
        ids(linked, UnfurlResourceType.Issue),
        link
      );
      await this.syncProjects(
        client,
        ids(mentioned, UnfurlResourceType.Project),
        new Set(ids(linked, UnfurlResourceType.Project)),
        link
      );
    }
  }

  /**
   * Attaches the link to the given issues and removes it from all other issues.
   *
   * @param client the Linear client.
   * @param issueIds the identifiers of the issues to link.
   * @param link the link to the document.
   */
  private async syncIssues(
    client: LinearClient,
    issueIds: string[],
    link: DocumentLink
  ) {
    const attachments = await client.paginate(
      (args) => client.attachments(args),
      {
        filter: {
          and: [
            { url: { startsWith: link.prefix } },
            { url: { endsWith: link.suffix } },
          ],
        },
      }
    );

    // Links that users added by hand have no metadata, leave them alone.
    const existing = attachments.filter(
      (attachment) => attachment.metadata.documentId === link.documentId
    );
    const linkedIds = new Set<string>();

    // An upsert would take over an attachment that someone added by hand.
    const manualIssues = await Promise.all(
      attachments
        .filter(
          (attachment) =>
            attachment.url === link.url &&
            attachment.metadata.documentId !== link.documentId
        )
        .map(async (attachment) => attachment.issue)
    );
    const manualIssueIds = new Set(
      manualIssues.map((issue) => issue?.identifier)
    );

    for (const issueId of issueIds.filter((id) => !manualIssueIds.has(id))) {
      await ignorePermanentErrors(async () => {
        // Linear updates the attachment if the issue already has one with this URL.
        const payload = await client.createAttachment({
          issueId,
          url: link.url,
          title: link.title,
          iconUrl: link.iconUrl,
          metadata: { documentId: link.documentId },
        });
        if (payload.attachmentId) {
          linkedIds.add(payload.attachmentId);
        }
      }, issueId);
    }

    await Promise.all(
      existing
        .filter((attachment) => !linkedIds.has(attachment.id))
        .map((attachment) => client.deleteAttachment(attachment.id))
    );
  }

  /**
   * Adds, updates or removes the link on each of the given projects.
   *
   * @param client the Linear client.
   * @param projectIds the IDs of the projects to check.
   * @param linkedIds the IDs of the projects that should have the link.
   * @param link the link to the document.
   */
  private async syncProjects(
    client: LinearClient,
    projectIds: string[],
    linkedIds: Set<string>,
    link: DocumentLink
  ) {
    if (!projectIds.length) {
      return;
    }

    // Links that users added by hand have another creator, leave them alone.
    const viewer = await client.viewer;

    for (const projectId of projectIds) {
      await ignorePermanentErrors(async () => {
        const project = await client.project(projectId);
        const links = await project.paginate(
          (args) => project.externalLinks(args),
          {}
        );
        const existing = links.find(
          (l) =>
            l.creatorId === viewer.id &&
            l.url.startsWith(link.prefix) &&
            l.url.endsWith(link.suffix)
        );

        if (!linkedIds.has(projectId)) {
          if (existing) {
            await client.deleteEntityExternalLink(existing.id);
          }
          return;
        }

        if (!existing) {
          await client.createEntityExternalLink({
            projectId: project.id,
            label: link.title,
            url: link.url,
          });
        } else if (existing.label !== link.title || existing.url !== link.url) {
          await client.updateEntityExternalLink(existing.id, {
            label: link.title,
            url: link.url,
          });
        }
      }, projectId);
    }
  }
}

/**
 * Returns the sorted, unique URLs of the Linear issues and projects mentioned
 * in a document.
 *
 * @param document the document or revision to parse.
 * @returns the URLs.
 */
function linearUrls(document: Document | Revision) {
  return uniq(
    DocumentHelper.parseMentions(document)
      .filter(
        (mention) =>
          mention.type === MentionType.Issue ||
          mention.type === MentionType.Project
      )
      .map((mention) => mention.href)
      .filter((href): href is string => !!href && !!Linear.parseUrl(href))
  ).sort();
}

/**
 * Parses Linear URLs into resource identifiers.
 *
 * @param urls the URLs to parse.
 * @returns the parsed resources.
 */
function parseUrls(urls: string[]) {
  return urls.flatMap((url) => Linear.parseUrl(url) ?? []);
}

/**
 * Runs a Linear API call and ignores errors that would occur again on retry,
 * for example because the resource was deleted or is not visible to the
 * integration.
 *
 * @param fn the function to run.
 * @param resourceId the Linear resource, for logging.
 */
async function ignorePermanentErrors(
  fn: () => Promise<void>,
  resourceId: string
) {
  try {
    await fn();
  } catch (err) {
    if (
      !(err instanceof Error) ||
      !("type" in err) ||
      (err.type !== "InvalidInput" && err.type !== "Forbidden")
    ) {
      throw err;
    }
    Logger.info("task", "Could not link document in Linear", {
      resourceId,
      error: err.message,
    });
  }
}
