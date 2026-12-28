// @vitest-isolate true
import { subDays } from "date-fns";
import { randomString } from "@shared/random";
import { UnfurlResourceType } from "@shared/types";
import { createContext } from "@server/context";
import env from "@server/env";
import type { User } from "@server/models";
import { View } from "@server/models";
import {
  buildAttachment,
  buildCollection,
  buildDocument,
  buildShare,
  buildTeam,
  buildUser,
} from "@server/test/factories";
import { getTestServer } from "@server/test/support";

const resolveCname = vi.hoisted(
  () =>
    (
      input: string,
      callback: (err: Error | null, addresses: string[]) => void
    ) => {
      if (input.includes("valid.custom.domain")) {
        callback(null, ["secure.outline.dev"]);
        return;
      }

      callback(null, []);
    }
);

vi.mock("node:dns", () => ({
  default: {
    resolveCname,
  },
  resolveCname,
}));

vi.mock("dns", () => ({
  default: {
    resolveCname,
  },
  resolveCname,
}));

const server = getTestServer();

describe("#urls.unfurl", () => {
  let user: User;
  beforeEach(async () => {
    user = await buildUser();
  });

  it("should fail with status 400 bad request when url is invalid", async () => {
    const res = await server.post("/api/urls.unfurl", user, {
      body: {
        url: "/doc/foo-bar",
      },
    });

    const body = await res.json();
    expect(res.status).toEqual(400);
    expect(body.message).toEqual("url: Invalid URL");
  });

  it("should fail with status 400 bad request when mention url is invalid", async () => {
    const res = await server.post("/api/urls.unfurl", user, {
      body: {
        url: "mention://1/foo/1",
      },
    });

    const body = await res.json();
    expect(res.status).toEqual(400);
    expect(body.message).toEqual("url: Must be a valid url");
  });

  it("should fail with status 400 bad request when mention url is supplied without documentId", async () => {
    const res = await server.post("/api/urls.unfurl", user, {
      body: {
        url: "mention://2767ba0e-ac5c-4533-b9cf-4f5fc456600e/user/34095ac1-c808-45c0-8c6e-6c554497de64",
      },
    });

    const body = await res.json();
    expect(res.status).toEqual(400);
    expect(body.message).toEqual("body: documentId required");
  });

  it("should fail with status 404 not found when mention user does not exist", async () => {
    const res = await server.post("/api/urls.unfurl", user, {
      body: {
        url: "mention://2767ba0e-ac5c-4533-b9cf-4f5fc456600e/user/34095ac1-c808-45c0-8c6e-6c554497de64",
        documentId: "2767ba0e-ac5c-4533-b9cf-4f5fc456600e",
      },
    });

    const body = await res.json();
    expect(res.status).toEqual(404);
    expect(body.message).toEqual("Mentioned user does not exist");
  });

  it("should fail with status 404 not found when document does not exist", async () => {
    const mentionedUser = await buildUser({
      teamId: user.teamId,
    });

    const res = await server.post("/api/urls.unfurl", user, {
      body: {
        url: `mention://2767ba0e-ac5c-4533-b9cf-4f5fc456600e/user/${mentionedUser.id}`,
        documentId: "2767ba0e-ac5c-4533-b9cf-4f5fc456600e",
      },
    });

    const body = await res.json();
    expect(res.status).toEqual(404);
    expect(body.message).toEqual("Document does not exist");
  });

  it("should fail with status 403 forbidden when user is not authorized to read mentioned user info", async () => {
    const mentionedUser = await buildUser();
    const document = await buildDocument({
      teamId: user.teamId,
    });

    const res = await server.post("/api/urls.unfurl", user, {
      body: {
        url: `mention://2767ba0e-ac5c-4533-b9cf-4f5fc456600e/user/${mentionedUser.id}`,
        documentId: document.id,
      },
    });
    const body = await res.json();
    expect(res.status).toEqual(403);
    expect(body.message).toEqual("Authorization error");
  });

  it("should succeed with status 200 ok when valid mention url is supplied", async () => {
    const mentionedUser = await buildUser({ teamId: user.teamId });
    const document = await buildDocument({
      teamId: user.teamId,
    });

    const res = await server.post("/api/urls.unfurl", user, {
      body: {
        url: `mention://2767ba0e-ac5c-4533-b9cf-4f5fc456600e/user/${mentionedUser.id}`,
        documentId: document.id,
      },
    });
    const body = await res.json();
    expect(res.status).toEqual(200);
    expect(body.type).toEqual(UnfurlResourceType.Mention);
    expect(body.name).toEqual(mentionedUser.name);
  });

  it("should include the mentioned user's viewing activity when insights are enabled", async () => {
    const mentionedUser = await buildUser({ teamId: user.teamId });
    const document = await buildDocument({
      teamId: user.teamId,
      insightsEnabled: true,
    });
    await View.incrementOrCreate(createContext({ user: mentionedUser }), {
      documentId: document.id,
      userId: mentionedUser.id,
    });

    const res = await server.post("/api/urls.unfurl", user, {
      body: {
        url: `mention://2767ba0e-ac5c-4533-b9cf-4f5fc456600e/user/${mentionedUser.id}`,
        documentId: document.id,
      },
    });
    const body = await res.json();
    expect(res.status).toEqual(200);
    expect(body.lastActive).toContain("Viewed");
  });

  it("should not include the mentioned user's viewing activity when insights are disabled", async () => {
    const mentionedUser = await buildUser({ teamId: user.teamId });
    const document = await buildDocument({
      teamId: user.teamId,
      insightsEnabled: false,
    });
    await View.incrementOrCreate(createContext({ user: mentionedUser }), {
      documentId: document.id,
      userId: mentionedUser.id,
    });

    const res = await server.post("/api/urls.unfurl", user, {
      body: {
        url: `mention://2767ba0e-ac5c-4533-b9cf-4f5fc456600e/user/${mentionedUser.id}`,
        documentId: document.id,
      },
    });
    const body = await res.json();
    expect(res.status).toEqual(200);
    expect(body.lastActive).not.toContain("Viewed");
    expect(body.lastActive).not.toContain("Never viewed");
  });

  it("should present the mentioned user's activity in the language of the viewer", async () => {
    const viewer = await buildUser({ language: "en_US" });
    const mentionedUser = await buildUser({
      teamId: viewer.teamId,
      language: "de_DE",
      lastActiveAt: subDays(new Date(), 3),
    });
    const document = await buildDocument({
      teamId: viewer.teamId,
      insightsEnabled: true,
    });
    await View.incrementOrCreate(createContext({ user: viewer }), {
      documentId: document.id,
      userId: viewer.id,
    });

    const res = await server.post("/api/urls.unfurl", viewer, {
      body: {
        url: `mention://2767ba0e-ac5c-4533-b9cf-4f5fc456600e/user/${mentionedUser.id}`,
        documentId: document.id,
      },
    });
    const body = await res.json();
    expect(res.status).toEqual(200);
    expect(body.lastActive).toEqual("Online 3 days ago • Never viewed");
  });

  it("should return 204 when internal document url points to non-existent document", async () => {
    const res = await server.post("/api/urls.unfurl", user, {
      body: {
        url: `${env.URL}/doc/non-existent-doc-abc123`,
      },
    });
    expect(res.status).toEqual(204);
  });

  it("should succeed with status 200 ok when valid document url is supplied", async () => {
    const document = await buildDocument({
      teamId: user.teamId,
    });

    const res = await server.post("/api/urls.unfurl", user, {
      body: {
        url: `${env.URL}/${document.url}`,
        documentId: document.id,
      },
    });
    const body = await res.json();
    expect(res.status).toEqual(200);
    expect(body.type).toEqual(UnfurlResourceType.Document);
    expect(body.title).toEqual(document.displayTitle);
    expect(body.id).toEqual(document.id);
  });

  it("should return the section content when document url targets a heading", async () => {
    const document = await buildDocument({
      teamId: user.teamId,
      text: `Intro paragraph.

## Installation

Install instructions here.

## Usage

Usage instructions here.`,
    });

    const res = await server.post("/api/urls.unfurl", user, {
      body: {
        url: `${env.URL}/${document.url}#h-installation`,
        documentId: document.id,
      },
    });
    const body = await res.json();
    expect(res.status).toEqual(200);
    expect(body.type).toEqual(UnfurlResourceType.Document);
    expect(body.url).toEqual(`${document.url}#h-installation`);
    expect(body.summary).toEqual(
      `## Installation

Install instructions here.`
    );
  });

  it("should succeed when document url is on the team custom domain", async () => {
    const team = await buildTeam({
      domain: `${randomString(10)}.example.com`,
    });
    const teamUser = await buildUser({ teamId: team.id });
    const document = await buildDocument({
      teamId: team.id,
      userId: teamUser.id,
      text: `Intro paragraph.

## Installation

Install instructions here.`,
    });

    const res = await server.post("/api/urls.unfurl", teamUser, {
      body: {
        url: `${team.url}/${document.url}#h-installation`,
      },
    });
    const body = await res.json();
    expect(res.status).toEqual(200);
    expect(body.type).toEqual(UnfurlResourceType.Document);
    expect(body.id).toEqual(document.id);
    expect(body.summary).toEqual(
      `## Installation

Install instructions here.`
    );
  });

  it("should succeed when document url is on the team subdomain", async () => {
    vi.spyOn(env, "isCloudHosted", "get").mockReturnValue(true);

    const team = await buildTeam({
      subdomain: randomString({
        length: 10,
        charset: "alphabetic",
        capitalization: "lowercase",
      }),
    });
    const teamUser = await buildUser({ teamId: team.id });
    const document = await buildDocument({
      teamId: team.id,
      userId: teamUser.id,
      text: `Intro paragraph.

## Installation

Install instructions here.`,
    });

    const res = await server.post("/api/urls.unfurl", teamUser, {
      body: {
        url: `${team.url}/${document.url}#h-installation`,
      },
    });
    const body = await res.json();
    expect(res.status).toEqual(200);
    expect(body.type).toEqual(UnfurlResourceType.Document);
    expect(body.id).toEqual(document.id);
    expect(body.summary).toEqual(
      `## Installation

Install instructions here.`
    );
  });

  it("should succeed with status 200 ok when valid share url is supplied", async () => {
    const document = await buildDocument({
      teamId: user.teamId,
    });
    const share = await buildShare({
      teamId: user.teamId,
      userId: user.id,
      documentId: document.id,
      published: true,
    });

    const res = await server.post("/api/urls.unfurl", user, {
      body: {
        url: `${env.URL}/s/${share.id}/doc/${document.urlId}`,
      },
    });
    const body = await res.json();
    expect(res.status).toEqual(200);
    expect(body.type).toEqual(UnfurlResourceType.Document);
    expect(body.title).toEqual(document.displayTitle);
    expect(body.id).toEqual(document.id);
  });

  it("should succeed with status 200 ok when share url of another team is supplied", async () => {
    const document = await buildDocument();
    const share = await buildShare({
      teamId: document.teamId,
      documentId: document.id,
      published: true,
    });

    const res = await server.post("/api/urls.unfurl", user, {
      body: {
        url: `${env.URL}/s/${share.id}/doc/${document.urlId}`,
      },
    });
    const body = await res.json();
    expect(res.status).toEqual(200);
    expect(body.id).toEqual(document.id);
  });

  it("should succeed with status 200 ok when share url with urlId is supplied", async () => {
    const document = await buildDocument({
      teamId: user.teamId,
    });
    const share = await buildShare({
      teamId: user.teamId,
      userId: user.id,
      documentId: document.id,
      urlId: "test-share",
      published: true,
    });

    const res = await server.post("/api/urls.unfurl", user, {
      body: {
        url: `${env.URL}/s/${share.urlId}/doc/${document.urlId}`,
      },
    });
    const body = await res.json();
    expect(res.status).toEqual(200);
    expect(body.type).toEqual(UnfurlResourceType.Document);
    expect(body.title).toEqual(document.displayTitle);
    expect(body.id).toEqual(document.id);
  });

  it("should succeed with status 200 ok for share url without authentication", async () => {
    const document = await buildDocument({
      teamId: user.teamId,
    });
    const share = await buildShare({
      teamId: user.teamId,
      userId: user.id,
      documentId: document.id,
      published: true,
    });

    const res = await server.post("/api/urls.unfurl", {
      body: {
        url: `${env.URL}/s/${share.id}/doc/${document.urlId}`,
      },
    });
    const body = await res.json();
    expect(res.status).toEqual(200);
    expect(body.type).toEqual(UnfurlResourceType.Document);
    expect(body.title).toEqual(document.displayTitle);
    expect(body.id).toEqual(document.id);
  });

  it("should not include last activity for a share url the user can read", async () => {
    const author = await buildUser({ teamId: user.teamId });
    const document = await buildDocument({
      teamId: user.teamId,
      userId: author.id,
    });
    const share = await buildShare({
      teamId: user.teamId,
      userId: author.id,
      documentId: document.id,
      published: true,
    });

    const res = await server.post("/api/urls.unfurl", user, {
      body: {
        url: `${env.URL}/s/${share.id}/doc/${document.urlId}`,
      },
    });
    const body = await res.json();
    expect(res.status).toEqual(200);
    expect(body.id).toEqual(document.id);
    expect(body.lastActivityByViewer).toBeUndefined();
  });

  it("should only include the name of mentioned users in the section of a share url", async () => {
    const mention = `mention://2767ba0e-ac5c-4533-b9cf-4f5fc456600e/user/${user.id}`;
    const document = await buildDocument({
      teamId: user.teamId,
      text: `Intro paragraph.

## Contact

@[Alan Kay](${mention})`,
    });
    const share = await buildShare({
      teamId: user.teamId,
      userId: user.id,
      documentId: document.id,
      published: true,
    });

    const shared = await server.post("/api/urls.unfurl", {
      body: {
        url: `${env.URL}/s/${share.id}/doc/${document.urlId}#h-contact`,
      },
    });
    const sharedBody = await shared.json();
    expect(shared.status).toEqual(200);
    expect(sharedBody.summary).toEqual("## Contact\n\n@Alan Kay");

    const internal = await server.post("/api/urls.unfurl", user, {
      body: { url: `${env.URL}${document.url}#h-contact` },
    });
    const internalBody = await internal.json();
    expect(internal.status).toEqual(200);
    expect(internalBody.summary).toEqual(
      `## Contact\n\n@[Alan Kay](${mention})`
    );
  });

  describe("preview image", () => {
    const buildDocumentWithImage = async (src: string) =>
      buildDocument({
        teamId: user.teamId,
        content: {
          type: "doc",
          content: [
            {
              type: "paragraph",
              content: [
                {
                  type: "image",
                  attrs: { src, alt: "", width: 400, height: 300 },
                },
              ],
            },
          ],
        },
      });

    it("should return the redirect url for a team member", async () => {
      const attachment = await buildAttachment({
        teamId: user.teamId,
        userId: user.id,
      });
      const document = await buildDocumentWithImage(attachment.redirectUrl);

      const res = await server.post("/api/urls.unfurl", user, {
        body: { url: `${env.URL}/doc/${document.urlId}` },
      });
      const body = await res.json();
      expect(res.status).toEqual(200);
      expect(body.thumbnailUrl).toEqual(attachment.redirectUrl);
    });

    it("should return a signed url for a public share", async () => {
      const attachment = await buildAttachment({
        teamId: user.teamId,
        userId: user.id,
      });
      const document = await buildDocumentWithImage(attachment.redirectUrl);
      const share = await buildShare({
        teamId: user.teamId,
        userId: user.id,
        documentId: document.id,
        published: true,
      });

      const res = await server.post("/api/urls.unfurl", {
        body: { url: `${env.URL}/s/${share.id}/doc/${document.urlId}` },
      });
      const body = await res.json();
      expect(res.status).toEqual(200);
      expect(body.thumbnailUrl).toBeTruthy();
      expect(body.thumbnailUrl).not.toContain("attachments.redirect");
    });

    it("should not sign an attachment from another team for a public share", async () => {
      const attachment = await buildAttachment();
      const document = await buildDocumentWithImage(attachment.redirectUrl);
      const share = await buildShare({
        teamId: user.teamId,
        userId: user.id,
        documentId: document.id,
        published: true,
      });

      const res = await server.post("/api/urls.unfurl", {
        body: { url: `${env.URL}/s/${share.id}/doc/${document.urlId}` },
      });
      const body = await res.json();
      expect(res.status).toEqual(200);
      expect(body.thumbnailUrl).toEqual(attachment.redirectUrl);
    });
  });

  it("should return share-scoped url in unfurl response", async () => {
    const document = await buildDocument({
      teamId: user.teamId,
    });
    const share = await buildShare({
      teamId: user.teamId,
      userId: user.id,
      documentId: document.id,
      published: true,
    });

    const res = await server.post("/api/urls.unfurl", user, {
      body: {
        url: `${env.URL}/s/${share.id}/doc/${document.urlId}`,
      },
    });
    const body = await res.json();
    expect(res.status).toEqual(200);
    expect(body.url).toContain(`/s/${share.id}/doc/`);
  });

  it("should return 404 for share url with an invalid document slug", async () => {
    const document = await buildDocument({
      teamId: user.teamId,
    });
    const share = await buildShare({
      teamId: user.teamId,
      userId: user.id,
      documentId: document.id,
      includeChildDocuments: true,
      published: true,
    });

    const res = await server.post("/api/urls.unfurl", user, {
      body: {
        url: `${env.URL}/s/${share.id}/doc/invalid`,
      },
    });
    expect(res.status).toEqual(404);
  });

  it("should return 204 for collection share url without document", async () => {
    const collection = await buildCollection({
      teamId: user.teamId,
    });
    const share = await buildShare({
      teamId: user.teamId,
      userId: user.id,
      collectionId: collection.id,
      published: true,
    });

    const res = await server.post("/api/urls.unfurl", user, {
      body: {
        url: `${env.URL}/s/${share.id}`,
      },
    });
    expect(res.status).toEqual(204);
  });
});

describe("#urls.checkEmbed", () => {
  let user: User;
  beforeEach(async () => {
    user = await buildUser();
  });

  it("should fail with status 400 bad request when url is missing", async () => {
    const res = await server.post("/api/urls.checkEmbed", user);

    expect(res.status).toEqual(400);
  });

  it("should fail with status 400 bad request when url is not a valid URL", async () => {
    const res = await server.post("/api/urls.checkEmbed", user, {
      body: {
        url: "not-a-url",
      },
    });

    expect(res.status).toEqual(400);
  });

  it("should return a result for valid URLs", async () => {
    // Use a YouTube URL which matches a known embed pattern
    const res = await server.post("/api/urls.checkEmbed", user, {
      body: {
        url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
      },
    });

    const body = await res.json();
    expect(res.status).toEqual(200);
    // Result depends on actual HTTP response from YouTube (or network error)
    expect(body).toHaveProperty("embeddable");
  });
});

describe("#urls.validateCustomDomain", () => {
  it("should succeed with custom domain pointing at server", async () => {
    const user = await buildUser();
    const res = await server.post("/api/urls.validateCustomDomain", user, {
      body: {
        hostname: "valid.custom.domain",
      },
    });
    expect(res.status).toEqual(200);
  });

  it("should fail with another domain", async () => {
    const user = await buildUser();
    const res = await server.post("/api/urls.validateCustomDomain", user, {
      body: {
        hostname: "google.com",
      },
    });
    expect(res.status).toEqual(400);
  });
});
