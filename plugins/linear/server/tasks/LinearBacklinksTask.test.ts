import type { LinearClient } from "@linear/sdk";
import {
  IntegrationService,
  IntegrationType,
  MentionType,
} from "@shared/types";
import { createContext } from "@server/context";
import type { Document } from "@server/models";
import { IntegrationAuthentication, Revision, Team } from "@server/models";
import {
  buildDocument,
  buildIntegration,
  buildTeam,
  buildUser,
} from "@server/test/factories";
import { Linear } from "../linear";
import LinearBacklinksTask from "./LinearBacklinksTask";

const mention = (href: string) => ({
  type: "mention",
  attrs: {
    id: href,
    type: href.includes("/project/") ? MentionType.Project : MentionType.Issue,
    modelId: href,
    label: href,
    href,
  },
});

const contentWithMentions = (hrefs: string[]) => ({
  type: "doc",
  content: [{ type: "paragraph", content: hrefs.map(mention) }],
});

describe("LinearBacklinksTask", () => {
  let createAttachment: ReturnType<typeof vi.fn>;
  let deleteAttachment: ReturnType<typeof vi.fn>;
  let createEntityExternalLink: ReturnType<typeof vi.fn>;
  let updateEntityExternalLink: ReturnType<typeof vi.fn>;
  let deleteEntityExternalLink: ReturnType<typeof vi.fn>;
  let attachments: {
    id: string;
    url?: string;
    metadata: Record<string, string>;
    issue?: Promise<{ identifier: string }>;
  }[];
  let projectLinks: {
    id: string;
    url: string;
    label: string;
    creatorId: string;
  }[];

  const documentUrl = async (document: Document, slug?: string) => {
    const team = await Team.findByPk(document.teamId, { rejectOnEmpty: true });
    return slug
      ? `${team.url}/doc/${slug}-${document.urlId}`
      : `${team.url}${document.path}`;
  };

  const setup = async (hrefs: string[], scopes = ["read", "write"]) => {
    const team = await buildTeam();
    const user = await buildUser({ teamId: team.id });
    const authentication = await IntegrationAuthentication.create({
      service: IntegrationService.Linear,
      userId: user.id,
      teamId: team.id,
      token: "token",
      scopes,
    });
    await buildIntegration({
      authenticationId: authentication.id,
      teamId: team.id,
      service: IntegrationService.Linear,
      type: IntegrationType.Embed,
      events: [],
      settings: {
        linear: { workspace: { id: "1", name: "Acme", key: "acme" } },
      },
    });
    const document = await buildDocument({
      teamId: team.id,
      content: contentWithMentions(hrefs),
    });
    return { team, document };
  };

  beforeEach(() => {
    createAttachment = vi.fn(async ({ issueId }: { issueId: string }) => ({
      attachmentId: `attachment-${issueId}`,
    }));
    deleteAttachment = vi.fn(async () => ({ success: true }));
    createEntityExternalLink = vi.fn(async () => ({ success: true }));
    updateEntityExternalLink = vi.fn(async () => ({ success: true }));
    deleteEntityExternalLink = vi.fn(async () => ({ success: true }));
    attachments = [];
    projectLinks = [];
    vi.spyOn(Linear, "clientForIntegration").mockResolvedValue({
      createAttachment,
      deleteAttachment,
      createEntityExternalLink,
      updateEntityExternalLink,
      deleteEntityExternalLink,
      paginate: async () => attachments,
      viewer: Promise.resolve({ id: "app-user" }),
      project: async (id: string) => ({
        id: `uuid-${id}`,
        paginate: async () => projectLinks,
      }),
    } as unknown as LinearClient);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("should link mentioned issues and remove stale links", async () => {
    const { document } = await setup([
      "https://linear.app/acme/issue/ACM-1/title",
      "https://linear.app/other/issue/OTH-1/title",
    ]);
    const metadata = { documentId: document.id };
    attachments = [
      { id: "attachment-ACM-1", metadata },
      { id: "stale", metadata },
      { id: "added-by-hand", metadata: {} },
    ];

    await new LinearBacklinksTask().perform({
      documentId: document.id,
    });

    expect(createAttachment).toHaveBeenCalledTimes(1);
    expect(createAttachment).toHaveBeenCalledWith({
      issueId: "ACM-1",
      url: await documentUrl(document),
      title: document.title,
      iconUrl: expect.stringMatching(/\/images\/icon-192\.png$/),
      metadata,
    });
    expect(deleteAttachment).toHaveBeenCalledTimes(1);
    expect(deleteAttachment).toHaveBeenCalledWith("stale");
  });

  it("should remove all links when the document is deleted", async () => {
    const { document } = await setup([
      "https://linear.app/acme/issue/ACM-1/title",
    ]);
    attachments = [
      { id: "attachment-ACM-1", metadata: { documentId: document.id } },
    ];
    await document.destroy();

    await new LinearBacklinksTask().perform({
      documentId: document.id,
    });

    expect(createAttachment).not.toHaveBeenCalled();
    expect(deleteAttachment).toHaveBeenCalledWith("attachment-ACM-1");
  });

  it("should skip issues that cannot be linked", async () => {
    const { document } = await setup([
      "https://linear.app/acme/issue/ACM-1/title",
      "https://linear.app/acme/issue/ACM-2/title",
    ]);
    createAttachment.mockImplementationOnce(async () => {
      throw Object.assign(new Error("Entity not found"), {
        type: "InvalidInput",
      });
    });

    await new LinearBacklinksTask().perform({
      documentId: document.id,
    });

    expect(createAttachment).toHaveBeenCalledTimes(2);
  });

  it("should add a link to mentioned projects", async () => {
    const { document } = await setup([
      "https://linear.app/acme/project/roadmap-abc123/overview",
    ]);

    await new LinearBacklinksTask().perform({ documentId: document.id });

    expect(createEntityExternalLink).toHaveBeenCalledWith({
      projectId: "uuid-roadmap-abc123",
      label: document.title,
      url: await documentUrl(document),
    });
  });

  it("should update a project link after the title changes", async () => {
    const { document } = await setup([
      "https://linear.app/acme/project/roadmap-abc123/overview",
    ]);
    projectLinks = [
      {
        id: "link",
        url: await documentUrl(document, "old-title"),
        label: "Old title",
        creatorId: "app-user",
      },
    ];

    await new LinearBacklinksTask().perform({ documentId: document.id });

    expect(createEntityExternalLink).not.toHaveBeenCalled();
    expect(updateEntityExternalLink).toHaveBeenCalledWith("link", {
      label: document.title,
      url: await documentUrl(document),
    });
  });

  it("should remove the project link when the document is deleted", async () => {
    const { document } = await setup([
      "https://linear.app/acme/project/roadmap-abc123/overview",
    ]);
    const url = await documentUrl(document);
    projectLinks = [
      {
        id: "other",
        url: "https://example.com",
        label: "Other",
        creatorId: "app-user",
      },
      {
        id: "added-by-hand",
        url,
        label: document.title,
        creatorId: "someone",
      },
      { id: "link", url, label: document.title, creatorId: "app-user" },
    ];
    await document.destroy();

    await new LinearBacklinksTask().perform({ documentId: document.id });

    expect(createEntityExternalLink).not.toHaveBeenCalled();
    expect(deleteEntityExternalLink).toHaveBeenCalledTimes(1);
    expect(deleteEntityExternalLink).toHaveBeenCalledWith("link");
  });

  it("should not take over an attachment that was added by hand", async () => {
    const { document } = await setup([
      "https://linear.app/acme/issue/ACM-1/title",
    ]);
    attachments = [
      {
        id: "added-by-hand",
        url: await documentUrl(document),
        metadata: {},
        issue: Promise.resolve({ identifier: "ACM-1" }),
      },
    ];

    await new LinearBacklinksTask().perform({ documentId: document.id });

    expect(createAttachment).not.toHaveBeenCalled();
    expect(deleteAttachment).not.toHaveBeenCalled();
  });

  it("should remove project links that a restored revision no longer mentions", async () => {
    const { document } = await setup([
      "https://linear.app/acme/project/roadmap-abc123/overview",
    ]);
    const user = await buildUser({ teamId: document.teamId });
    await Revision.createFromDocument(createContext({ user }), document);
    document.content = contentWithMentions([]);
    await document.save();
    projectLinks = [
      {
        id: "link",
        url: await documentUrl(document),
        label: document.title,
        creatorId: "app-user",
      },
    ];

    await new LinearBacklinksTask().perform({ documentId: document.id });

    expect(deleteEntityExternalLink).toHaveBeenCalledWith("link");
  });

  it("should skip integrations without the write scope", async () => {
    const { document } = await setup(
      ["https://linear.app/acme/issue/ACM-1/title"],
      ["read", "issues:create"]
    );

    await new LinearBacklinksTask().perform({ documentId: document.id });

    expect(Linear.clientForIntegration).not.toHaveBeenCalled();
  });

  it("should not call Linear when a revision has no mention changes", async () => {
    const { document } = await setup([]);
    const user = await buildUser({ teamId: document.teamId });
    const revision = await Revision.createFromDocument(
      createContext({ user }),
      document
    );

    await new LinearBacklinksTask().perform({
      documentId: document.id,
      revisionId: revision.id,
    });

    expect(Linear.clientForIntegration).not.toHaveBeenCalled();
  });
});
