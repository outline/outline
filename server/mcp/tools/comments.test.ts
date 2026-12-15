import { CommentingAccess, Scope, TeamPreference } from "@shared/types";
import type { ProsemirrorData } from "@shared/types";
import { Comment } from "@server/models";
import {
  buildCollection,
  buildComment,
  buildCommentMark,
  buildDocument,
  buildOAuthAuthentication,
  buildResolvedComment,
  buildUser,
} from "@server/test/factories";
import { getTestServer } from "@server/test/support";
import { buildOAuthUser, callMcpTool } from "@server/test/McpHelper";

const server = getTestServer();

/**
 * Builds a user, document and comment in a team that has commenting disabled.
 *
 * @returns the access token, document and comment.
 */
async function buildCommentWithCommentingDisabled() {
  const { user, accessToken } = await buildOAuthUser();
  const collection = await buildCollection({
    teamId: user.teamId,
    userId: user.id,
  });
  const document = await buildDocument({
    teamId: user.teamId,
    userId: user.id,
    collectionId: collection.id,
  });
  const comment = await buildComment({
    userId: user.id,
    documentId: document.id,
  });
  user.team.setPreference(TeamPreference.Commenting, CommentingAccess.None);
  await user.team.save();

  return { accessToken, document, comment };
}

describe("list_comments", () => {
  it("returns comments on a document", async () => {
    const { user, accessToken } = await buildOAuthUser();
    const collection = await buildCollection({
      teamId: user.teamId,
      userId: user.id,
    });
    const document = await buildDocument({
      teamId: user.teamId,
      userId: user.id,
      collectionId: collection.id,
    });
    const comment = await buildComment({
      userId: user.id,
      documentId: document.id,
    });

    const res = await callMcpTool(server, accessToken, "list_comments", {
      documentId: document.id,
    });
    const data = (res?.result?.content ?? []).map((c: { text: string }) =>
      JSON.parse(c.text)
    );

    const ids = data.map((c: { id: string }) => c.id);
    expect(ids).toContain(comment.id);
  });

  it("returns comments in a collection referenced by urlId", async () => {
    const { user, accessToken } = await buildOAuthUser();
    const collection = await buildCollection({
      teamId: user.teamId,
      userId: user.id,
    });
    const document = await buildDocument({
      teamId: user.teamId,
      userId: user.id,
      collectionId: collection.id,
    });
    const comment = await buildComment({
      userId: user.id,
      documentId: document.id,
    });

    const res = await callMcpTool(server, accessToken, "list_comments", {
      collectionId: collection.urlId,
    });

    expect(res?.result?.isError).toBeUndefined();
    const data = (res?.result?.content ?? []).map((c: { text: string }) =>
      JSON.parse(c.text)
    );
    const ids = data.map((c: { id: string }) => c.id);
    expect(ids).toContain(comment.id);
  });

  it("fails for an admin who is not a member of a private collection", async () => {
    const { user, accessToken } = await buildOAuthUser({ role: "admin" });
    const collection = await buildCollection({
      teamId: user.teamId,
      permission: null,
    });
    const document = await buildDocument({
      teamId: user.teamId,
      collectionId: collection.id,
    });
    await buildComment({
      userId: document.createdById,
      documentId: document.id,
    });

    const res = await callMcpTool(server, accessToken, "list_comments", {
      collectionId: collection.id,
    });

    expect(res?.result?.isError).toBe(true);
  });

  it("includes anchorText when comment is anchored", async () => {
    const { user, accessToken } = await buildOAuthUser();
    const collection = await buildCollection({
      teamId: user.teamId,
      userId: user.id,
    });
    const document = await buildDocument({
      teamId: user.teamId,
      userId: user.id,
      collectionId: collection.id,
    });
    const comment = await buildComment({
      userId: user.id,
      documentId: document.id,
    });

    const anchorText = "highlighted text";
    const content = {
      type: "doc",
      content: [
        {
          type: "paragraph",
          content: [
            {
              type: "text",
              text: anchorText,
              marks: [buildCommentMark({ id: comment.id, userId: user.id })],
            },
          ],
        },
      ],
    } as ProsemirrorData;
    await document.update({ content });

    const res = await callMcpTool(server, accessToken, "list_comments", {
      documentId: document.id,
    });
    const data = (res?.result?.content ?? []).map((c: { text: string }) =>
      JSON.parse(c.text)
    );

    const match = data.find((c: { id: string }) => c.id === comment.id) as {
      anchorText: string;
    };
    expect(match).toBeDefined();
    expect(match.anchorText).toEqual(anchorText);
  });

  it("returns undefined anchorText for non-anchored comment", async () => {
    const { user, accessToken } = await buildOAuthUser();
    const collection = await buildCollection({
      teamId: user.teamId,
      userId: user.id,
    });
    const document = await buildDocument({
      teamId: user.teamId,
      userId: user.id,
      collectionId: collection.id,
    });
    await buildComment({
      userId: user.id,
      documentId: document.id,
    });

    const res = await callMcpTool(server, accessToken, "list_comments", {
      documentId: document.id,
    });
    const data = (res?.result?.content ?? []).map((c: { text: string }) =>
      JSON.parse(c.text)
    );

    expect(data.length).toBeGreaterThanOrEqual(1);
    expect(data[0].anchorText).toBeUndefined();
  });
});

describe("commenting disabled", () => {
  it("fails to list comments", async () => {
    const { accessToken, document } =
      await buildCommentWithCommentingDisabled();

    const res = await callMcpTool(server, accessToken, "list_comments", {
      documentId: document.id,
    });

    expect(res?.result?.isError).toBe(true);
  });

  it("fails to resolve a comment", async () => {
    const { accessToken, comment } = await buildCommentWithCommentingDisabled();

    const res = await callMcpTool(server, accessToken, "update_comment", {
      id: comment.id,
      status: "resolved",
    });

    expect(res?.result?.isError).toBe(true);
    await comment.reload();
    expect(comment.resolvedAt).toBeNull();
  });

  it("fails to delete a comment", async () => {
    const { accessToken, comment } = await buildCommentWithCommentingDisabled();

    const res = await callMcpTool(server, accessToken, "delete_comment", {
      id: comment.id,
    });

    expect(res?.result?.isError).toBe(true);
    expect(await Comment.findByPk(comment.id)).not.toBeNull();
  });
});

describe("create_comment", () => {
  it("creates a comment on a document", async () => {
    const { user, accessToken } = await buildOAuthUser();
    const collection = await buildCollection({
      teamId: user.teamId,
      userId: user.id,
    });
    const document = await buildDocument({
      teamId: user.teamId,
      userId: user.id,
      collectionId: collection.id,
    });

    const res = await callMcpTool(server, accessToken, "create_comment", {
      documentId: document.id,
      text: "This is a **test** comment",
    });
    const data = JSON.parse(res?.result?.content?.[0]?.text ?? "{}");

    expect(data.success).toBe(true);
    expect(data.id).toBeDefined();
    expect(data.documentId).toEqual(document.id);

    const comment = await Comment.findByPk(data.id, { rejectOnEmpty: true });
    expect(comment.toMarkdown()).toContain("This is a **test** comment");
  });

  it("creates an anchored comment on a document referenced by urlId", async () => {
    const { user, accessToken } = await buildOAuthUser();
    const collection = await buildCollection({
      teamId: user.teamId,
      userId: user.id,
    });
    const document = await buildDocument({
      teamId: user.teamId,
      userId: user.id,
      collectionId: collection.id,
      text: "Some highlighted text",
    });

    const res = await callMcpTool(server, accessToken, "create_comment", {
      documentId: document.urlId,
      text: "An inline comment",
      anchorText: "highlighted",
    });

    expect(res?.result?.isError).toBeUndefined();
    const data = JSON.parse(res?.result?.content?.[0]?.text ?? "{}");
    expect(data.documentId).toEqual(document.id);

    const comment = await Comment.findByPk(data.id, { rejectOnEmpty: true });
    expect(comment.documentId).toEqual(document.id);
  });

  it("creates a reply to an existing comment", async () => {
    const { user, accessToken } = await buildOAuthUser();
    const collection = await buildCollection({
      teamId: user.teamId,
      userId: user.id,
    });
    const document = await buildDocument({
      teamId: user.teamId,
      userId: user.id,
      collectionId: collection.id,
    });
    const parentComment = await buildComment({
      userId: user.id,
      documentId: document.id,
    });

    const res = await callMcpTool(server, accessToken, "create_comment", {
      documentId: document.id,
      text: "This is a reply",
      parentCommentId: parentComment.id,
    });
    const data = JSON.parse(res?.result?.content?.[0]?.text ?? "{}");

    expect(data.success).toBe(true);
    expect(data.id).toBeDefined();

    const comment = await Comment.findByPk(data.id, { rejectOnEmpty: true });
    expect(comment.parentCommentId).toEqual(parentComment.id);
  });
});

describe("update_comment", () => {
  it.each([
    ["resolved", "/api/comments.resolve"],
    ["unresolved", "/api/comments.unresolve"],
  ] as const)(
    "requires a separate scope to set status %s",
    async (status, scope) => {
      const user = await buildUser();
      const document = await buildDocument({
        teamId: user.teamId,
        userId: user.id,
      });
      const comment =
        status === "resolved"
          ? await buildComment({ userId: user.id, documentId: document.id })
          : await buildResolvedComment(user, {
              userId: user.id,
              documentId: document.id,
            });
      const resolvedAt = comment.resolvedAt;
      const denied = await buildOAuthAuthentication({
        user,
        scope: ["/api/comments.update"],
      });

      const res = await callMcpTool(
        server,
        denied.accessToken!,
        "update_comment",
        { id: comment.id, status }
      );

      expect(res?.result?.isError).toBe(true);
      expect(res?.result?.content?.[0]?.text).toContain(
        "Access token does not have access to this resource"
      );
      await comment.reload();
      expect(comment.resolvedAt).toEqual(resolvedAt);

      const allowed = await buildOAuthAuthentication({
        user,
        scope: ["/api/comments.update", scope],
      });
      const ok = await callMcpTool(
        server,
        allowed.accessToken!,
        "update_comment",
        { id: comment.id, status }
      );

      expect(ok?.result?.isError).toBeFalsy();
      await comment.reload();
      expect(!!comment.resolvedAt).toBe(status === "resolved");
    }
  );

  it("updates text", async () => {
    const { user, accessToken } = await buildOAuthUser();
    const collection = await buildCollection({
      teamId: user.teamId,
      userId: user.id,
    });
    const document = await buildDocument({
      teamId: user.teamId,
      userId: user.id,
      collectionId: collection.id,
    });
    const comment = await buildComment({
      userId: user.id,
      documentId: document.id,
    });

    const res = await callMcpTool(server, accessToken, "update_comment", {
      id: comment.id,
      text: "Updated comment text",
    });
    const data = JSON.parse(res?.result?.content?.[0]?.text ?? "{}");

    expect(data.success).toBe(true);
    expect(data.id).toEqual(comment.id);

    await comment.reload();
    expect(comment.toMarkdown()).toContain("Updated comment text");
  });

  it("errors when no fields are provided to update", async () => {
    const { user, accessToken } = await buildOAuthUser();
    const collection = await buildCollection({
      teamId: user.teamId,
      userId: user.id,
    });
    const document = await buildDocument({
      teamId: user.teamId,
      userId: user.id,
      collectionId: collection.id,
    });
    const comment = await buildComment({
      userId: user.id,
      documentId: document.id,
    });

    const res = await callMcpTool(server, accessToken, "update_comment", {
      id: comment.id,
    });

    expect(res?.result?.isError).toBe(true);
    expect(res?.result?.content?.[0]?.text).toContain(
      "The update resulted in no changes to the comment"
    );
  });

  it("errors when text is identical to the current comment", async () => {
    const { user, accessToken } = await buildOAuthUser();
    const collection = await buildCollection({
      teamId: user.teamId,
      userId: user.id,
    });
    const document = await buildDocument({
      teamId: user.teamId,
      userId: user.id,
      collectionId: collection.id,
    });
    const comment = await buildComment({
      userId: user.id,
      documentId: document.id,
    });

    const first = await callMcpTool(server, accessToken, "update_comment", {
      id: comment.id,
      text: "Same text",
    });
    expect(first?.result?.isError).toBeUndefined();

    const second = await callMcpTool(server, accessToken, "update_comment", {
      id: comment.id,
      text: "Same text",
    });

    expect(second?.result?.isError).toBe(true);
    expect(second?.result?.content?.[0]?.text).toContain(
      "The update resulted in no changes to the comment"
    );
  });
});

describe("delete_comment", () => {
  it("deletes own comment", async () => {
    const { user, accessToken } = await buildOAuthUser();
    const collection = await buildCollection({
      teamId: user.teamId,
      userId: user.id,
    });
    const document = await buildDocument({
      teamId: user.teamId,
      userId: user.id,
      collectionId: collection.id,
    });
    const comment = await buildComment({
      userId: user.id,
      documentId: document.id,
    });

    const res = await callMcpTool(server, accessToken, "delete_comment", {
      id: comment.id,
    });
    const data = JSON.parse(res?.result?.content?.[0]?.text ?? "{}");

    expect(data.success).toBe(true);
  });

  it("fails for non-author non-admin", async () => {
    const { user } = await buildOAuthUser();
    const collection = await buildCollection({
      teamId: user.teamId,
      userId: user.id,
    });
    const document = await buildDocument({
      teamId: user.teamId,
      userId: user.id,
      collectionId: collection.id,
    });
    const comment = await buildComment({
      userId: user.id,
      documentId: document.id,
    });

    const otherUser = await buildUser({ teamId: user.teamId });
    const otherAuth = await buildOAuthAuthentication({
      user: otherUser,
      scope: [Scope.Read, Scope.Write, Scope.Create],
    });

    const res = await callMcpTool(
      server,
      otherAuth.accessToken!,
      "delete_comment",
      { id: comment.id }
    );

    expect(res?.result?.isError).toBe(true);
  });
});
