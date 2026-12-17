import { FetchError } from "node-fetch";
import {
  http,
  HttpResponse,
  type DefaultBodyType,
  type StrictRequest,
} from "msw";
import { server } from "@server/test/msw";
import { Document, Revision, WebhookDelivery } from "@server/models";
import { can } from "@server/policies";
import {
  buildAdmin,
  buildAttachment,
  buildCollection,
  buildComment,
  buildDocument,
  buildDraftDocument,
  buildPersonalCollection,
  buildUser,
  buildWebhookDelivery,
  buildWebhookSubscription,
} from "@server/test/factories";
import type {
  AttachmentEvent,
  CommentEvent,
  DocumentEvent,
  RevisionEvent,
  UserEvent,
} from "@server/types";
import DeliverWebhookTask, {
  isExpectedNetworkError,
} from "./DeliverWebhookTask";

const ip = "127.0.0.1";

type CapturedRequest = {
  request: StrictRequest<DefaultBodyType>;
  body: string;
};

const captureWebhook = (
  url: string,
  response: () => Response = () => new HttpResponse(null, { status: 200 })
) => {
  const captured: CapturedRequest[] = [];
  server.use(
    http.post(url, async ({ request }) => {
      const cloned = request.clone();
      captured.push({ request, body: await cloned.text() });
      return response();
    })
  );
  return captured;
};

describe("DeliverWebhookTask", () => {
  it("should not deliver events in a personal collection", async () => {
    const owner = await buildUser();
    const subscription = await buildWebhookSubscription({
      teamId: owner.teamId,
      createdById: owner.id,
      url: "http://example.com",
      events: ["*"],
    });
    const previous = await buildCollection({
      teamId: owner.teamId,
      userId: owner.id,
    });
    const personal = await buildPersonalCollection(owner);
    const document = await buildDocument({
      teamId: owner.teamId,
      userId: owner.id,
      collectionId: personal.id,
    });
    const captured = captureWebhook("http://example.com");

    // The event was queued before the document moved to the personal collection.
    const event: DocumentEvent = {
      name: "documents.update",
      documentId: document.id,
      collectionId: previous.id,
      teamId: owner.teamId,
      actorId: owner.id,
      ip,
      createdAt: new Date().toISOString(),
      data: { done: true },
    };
    await new DeliverWebhookTask().run(
      {},
      {
        subscriptionId: subscription.id,
        event,
      }
    );

    expect(captured.length).toBe(0);
    expect(
      await WebhookDelivery.count({
        where: { webhookSubscriptionId: subscription.id },
      })
    ).toBe(0);
  });

  it("should not deliver events for a draft document", async () => {
    const author = await buildUser();
    const admin = await buildAdmin({ teamId: author.teamId });
    const subscription = await buildWebhookSubscription({
      teamId: author.teamId,
      createdById: admin.id,
      url: "http://example.com",
      events: ["*"],
    });
    const collection = await buildCollection({
      teamId: author.teamId,
      userId: author.id,
    });
    const draft = await buildDraftDocument({
      teamId: author.teamId,
      userId: author.id,
      collectionId: collection.id,
      text: "secret draft text",
    });
    const document = await Document.findByPk(draft.id, { userId: admin.id });
    expect(can(admin, "read", document)).toBe(false);

    const comment = await buildComment({
      userId: author.id,
      documentId: draft.id,
    });
    const revision = await Revision.buildFromDocument(draft).save();
    const attachment = await buildAttachment({
      teamId: author.teamId,
      userId: author.id,
      documentId: draft.id,
    });
    const captured = captureWebhook("http://example.com");

    const base = { teamId: author.teamId, actorId: author.id, ip };
    const events: (
      | DocumentEvent
      | CommentEvent
      | RevisionEvent
      | AttachmentEvent
    )[] = [
      {
        ...base,
        name: "documents.create",
        documentId: draft.id,
        collectionId: collection.id,
      },
      {
        ...base,
        name: "documents.update",
        documentId: draft.id,
        collectionId: collection.id,
        createdAt: new Date().toISOString(),
        data: { done: true },
      },
      {
        ...base,
        name: "comments.create",
        modelId: comment.id,
        documentId: draft.id,
      },
      {
        ...base,
        name: "revisions.create",
        modelId: revision.id,
        documentId: draft.id,
      },
      {
        ...base,
        name: "attachments.create",
        modelId: attachment.id,
        data: { name: attachment.name },
      },
    ];
    for (const event of events) {
      await new DeliverWebhookTask().perform({
        subscriptionId: subscription.id,
        event,
      });
    }

    expect(captured.length).toBe(0);
  });

  it("should deliver documents.publish once the draft is published", async () => {
    const user = await buildUser();
    const subscription = await buildWebhookSubscription({
      teamId: user.teamId,
      createdById: user.id,
      url: "http://example.com",
      events: ["*"],
    });
    const collection = await buildCollection({
      teamId: user.teamId,
      userId: user.id,
    });
    const document = await buildDraftDocument({
      teamId: user.teamId,
      userId: user.id,
      collectionId: collection.id,
    });
    await document.update({ publishedAt: new Date() });
    const captured = captureWebhook("http://example.com");

    const event: DocumentEvent = {
      name: "documents.publish",
      documentId: document.id,
      collectionId: collection.id,
      teamId: user.teamId,
      actorId: user.id,
      ip,
    };
    await new DeliverWebhookTask().perform({
      subscriptionId: subscription.id,
      event,
    });

    expect(captured.length).toBe(1);
    expect(JSON.parse(captured[0].body).payload.id).toBe(document.id);
  });

  it("should hit the subscription url and record a delivery", async () => {
    const subscription = await buildWebhookSubscription({
      url: "http://example.com",
      events: ["*"],
    });
    const signedInUser = await buildUser({ teamId: subscription.teamId });
    const processor = new DeliverWebhookTask();

    const captured = captureWebhook(
      "http://example.com",
      () => new HttpResponse("SUCCESS", { status: 200 })
    );

    const event: UserEvent = {
      name: "users.signin",
      userId: signedInUser.id,
      teamId: subscription.teamId,
      actorId: signedInUser.id,
      ip,
    };
    await processor.run(
      {},
      {
        subscriptionId: subscription.id,
        event,
      }
    );

    expect(captured.length).toBe(1);
    expect(captured[0].request.url).toBe("http://example.com/");
    const parsedBody = JSON.parse(captured[0].body);
    expect(parsedBody.webhookSubscriptionId).toBe(subscription.id);
    expect(parsedBody.event).toBe("users.signin");
    expect(parsedBody.payload.id).toBe(signedInUser.id);
    expect(parsedBody.payload.model).toBeDefined();

    const deliveries = await WebhookDelivery.findAll({
      where: { webhookSubscriptionId: subscription.id },
    });
    expect(deliveries.length).toBe(1);

    const delivery = deliveries[0];
    expect(delivery.status).toBe("success");
    expect(delivery.statusCode).toBe(200);
    expect(delivery.responseBody).toEqual("SUCCESS");
  });

  it("should truncate stored response bodies", async () => {
    const subscription = await buildWebhookSubscription({
      url: "http://example.com",
      events: ["*"],
    });
    const signedInUser = await buildUser({ teamId: subscription.teamId });
    captureWebhook(
      "http://example.com",
      () => new HttpResponse("a".repeat(5000), { status: 200 })
    );

    await new DeliverWebhookTask().run(
      {},
      {
        subscriptionId: subscription.id,
        event: {
          name: "users.signin",
          userId: signedInUser.id,
          teamId: subscription.teamId,
          actorId: signedInUser.id,
          ip,
        },
      }
    );

    const delivery = await WebhookDelivery.findOne({
      where: { webhookSubscriptionId: subscription.id },
      rejectOnEmpty: true,
    });
    expect(delivery.status).toBe("success");
    expect(delivery.responseBody).toEqual("a".repeat(1024));
  });

  it("should not read response bodies over the size limit", async () => {
    const subscription = await buildWebhookSubscription({
      url: "http://example.com",
      events: ["*"],
    });
    const signedInUser = await buildUser({ teamId: subscription.teamId });
    captureWebhook(
      "http://example.com",
      () => new HttpResponse("a".repeat(128 * 1024), { status: 200 })
    );

    await new DeliverWebhookTask().run(
      {},
      {
        subscriptionId: subscription.id,
        event: {
          name: "users.signin",
          userId: signedInUser.id,
          teamId: subscription.teamId,
          actorId: signedInUser.id,
          ip,
        },
      }
    );

    const delivery = await WebhookDelivery.findOne({
      where: { webhookSubscriptionId: subscription.id },
      rejectOnEmpty: true,
    });
    expect(delivery.status).toBe("success");
    expect(delivery.statusCode).toBe(200);
    expect(delivery.responseBody).toEqual("");
  });

  it("should hit the subscription url with signature header", async () => {
    const subscription = await buildWebhookSubscription({
      url: "http://example.com",
      events: ["*"],
      secret: "secret",
    });
    const signedInUser = await buildUser({ teamId: subscription.teamId });
    const processor = new DeliverWebhookTask();

    const captured = captureWebhook("http://example.com");

    const event: UserEvent = {
      name: "users.signin",
      userId: signedInUser.id,
      teamId: subscription.teamId,
      actorId: signedInUser.id,
      ip,
    };
    await processor.run(
      {},
      {
        subscriptionId: subscription.id,
        event,
      }
    );

    expect(captured.length).toBe(1);
    expect(captured[0].request.headers.get("Outline-Signature")).toMatch(
      /^t=[0-9]+,s=[a-z0-9]+$/
    );
  });

  it("should include the document collectionId in comment events", async () => {
    const user = await buildUser();
    const subscription = await buildWebhookSubscription({
      teamId: user.teamId,
      createdById: user.id,
      url: "http://example.com",
      events: ["*"],
    });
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
    const captured = captureWebhook("http://example.com");

    const event: CommentEvent = {
      name: "comments.create",
      modelId: comment.id,
      documentId: document.id,
      teamId: user.teamId,
      actorId: user.id,
      ip,
    };
    await new DeliverWebhookTask().run(
      {},
      {
        subscriptionId: subscription.id,
        event,
      }
    );

    expect(captured.length).toBe(1);
    const parsedBody = JSON.parse(captured[0].body);
    expect(parsedBody.payload.id).toBe(comment.id);
    expect(parsedBody.payload.model.collectionId).toBe(collection.id);
    expect(parsedBody.payload.model.documentId).toBe(document.id);
  });

  it("should include the document collectionId in revision events", async () => {
    const user = await buildUser();
    const subscription = await buildWebhookSubscription({
      teamId: user.teamId,
      createdById: user.id,
      url: "http://example.com",
      events: ["*"],
    });
    const collection = await buildCollection({
      teamId: user.teamId,
      userId: user.id,
    });
    const document = await buildDocument({
      teamId: user.teamId,
      userId: user.id,
      collectionId: collection.id,
    });
    const revision = await Revision.buildFromDocument(document).save();
    const captured = captureWebhook("http://example.com");

    const event: RevisionEvent = {
      name: "revisions.create",
      modelId: revision.id,
      documentId: document.id,
      teamId: user.teamId,
      actorId: user.id,
      ip,
    };
    await new DeliverWebhookTask().run(
      {},
      {
        subscriptionId: subscription.id,
        event,
      }
    );

    expect(captured.length).toBe(1);
    const parsedBody = JSON.parse(captured[0].body);
    expect(parsedBody.payload.id).toBe(revision.id);
    expect(parsedBody.payload.model.collectionId).toBe(collection.id);
    expect(parsedBody.payload.model.documentId).toBe(document.id);
  });

  it("should hit the subscription url when the eventing model doesn't exist", async () => {
    const subscription = await buildWebhookSubscription({
      url: "http://example.com",
      events: ["*"],
    });
    const deletedUserId = crypto.randomUUID();
    const signedInUser = await buildUser({ teamId: subscription.teamId });

    const task = new DeliverWebhookTask();
    const event: UserEvent = {
      name: "users.delete",
      userId: deletedUserId,
      teamId: subscription.teamId,
      actorId: signedInUser.id,
      ip,
    };

    const captured = captureWebhook("http://example.com");

    await task.run(
      {},
      {
        event,
        subscriptionId: subscription.id,
      }
    );

    expect(captured.length).toBe(1);
    expect(captured[0].request.url).toBe("http://example.com/");
    const parsedBody = JSON.parse(captured[0].body);
    expect(parsedBody.webhookSubscriptionId).toBe(subscription.id);
    expect(parsedBody.event).toBe("users.delete");
    expect(parsedBody.payload.id).toBe(deletedUserId);

    const deliveries = await WebhookDelivery.findAll({
      where: { webhookSubscriptionId: subscription.id },
    });
    expect(deliveries.length).toBe(1);

    const delivery = deliveries[0];
    expect(delivery.status).toBe("success");
    expect(delivery.statusCode).toBe(200);
    expect(delivery.responseBody).toBeDefined();
  });

  it("should mark delivery as failed if post fails", async () => {
    const subscription = await buildWebhookSubscription({
      url: "http://example.com",
      events: ["*"],
    });

    captureWebhook(
      "http://example.com",
      () => new HttpResponse("FAILED", { status: 500 })
    );

    const signedInUser = await buildUser({ teamId: subscription.teamId });
    const task = new DeliverWebhookTask();

    const event: UserEvent = {
      name: "users.signin",
      userId: signedInUser.id,
      teamId: subscription.teamId,
      actorId: signedInUser.id,
      ip,
    };

    await task.run(
      {},
      {
        event,
        subscriptionId: subscription.id,
      }
    );

    await subscription.reload();

    expect(subscription.enabled).toBe(true);

    const deliveries = await WebhookDelivery.findAll({
      where: { webhookSubscriptionId: subscription.id },
    });
    expect(deliveries.length).toBe(1);

    const delivery = deliveries[0];
    expect(delivery.status).toBe("failed");
    expect(delivery.statusCode).toBe(500);
    expect(delivery.responseBody).toBeDefined();
    expect(delivery.responseBody).toEqual("FAILED");
  });

  it("should disable the subscription if past deliveries failed", async () => {
    const subscription = await buildWebhookSubscription({
      url: "http://example.com",
      events: ["*"],
    });
    for (let i = 0; i < 25; i++) {
      await buildWebhookDelivery({
        webhookSubscriptionId: subscription.id,
        status: "failed",
      });
    }

    captureWebhook("http://example.com", () =>
      HttpResponse.json({ message: "Failure" }, { status: 500 })
    );

    const signedInUser = await buildUser({ teamId: subscription.teamId });
    const task = new DeliverWebhookTask();

    const event: UserEvent = {
      name: "users.signin",
      userId: signedInUser.id,
      teamId: subscription.teamId,
      actorId: signedInUser.id,
      ip,
    };

    await task.run(
      {},
      {
        event,
        subscriptionId: subscription.id,
      }
    );

    await subscription.reload();

    expect(subscription.enabled).toBe(false);

    const deliveries = await WebhookDelivery.findAll({
      where: { webhookSubscriptionId: subscription.id },
      order: [["createdAt", "DESC"]],
    });
    expect(deliveries.length).toBe(26);

    const delivery = deliveries[0];
    expect(delivery.status).toBe("failed");
    expect(delivery.statusCode).toBe(500);
    expect(delivery.responseBody).toEqual('{"message":"Failure"}');
  });
});

describe("isExpectedNetworkError", () => {
  it("treats node-fetch FetchError as expected", () => {
    expect(
      isExpectedNetworkError(
        new FetchError("request to https://example.com failed", "system")
      )
    ).toBe(true);
  });

  it("treats raw socket errors as expected", () => {
    expect(isExpectedNetworkError(new Error("socket hang up"))).toBe(true);
    expect(
      isExpectedNetworkError(
        Object.assign(new Error("read ECONNRESET"), { code: "ECONNRESET" })
      )
    ).toBe(true);
  });

  it("treats connection error codes as expected", () => {
    for (const code of [
      "ECONNREFUSED",
      "ETIMEDOUT",
      "EHOSTUNREACH",
      "ENOTFOUND",
      "EAI_AGAIN",
    ]) {
      expect(
        isExpectedNetworkError(Object.assign(new Error("boom"), { code }))
      ).toBe(true);
    }
  });

  it("treats invalid certificate errors as expected", () => {
    expect(
      isExpectedNetworkError(
        Object.assign(new Error("self signed certificate"), {
          code: "DEPTH_ZERO_SELF_SIGNED_CERT",
        })
      )
    ).toBe(true);
  });

  it("treats the request timeout thrown by the fetch wrapper as expected", () => {
    expect(
      isExpectedNetworkError(new Error("Request timeout after 5000ms"))
    ).toBe(true);
  });

  it("does not treat unrelated errors as expected", () => {
    expect(
      isExpectedNetworkError(new TypeError("undefined is not a function"))
    ).toBe(false);
    expect(
      isExpectedNetworkError(new Error("Cannot read property foo of undefined"))
    ).toBe(false);
    expect(isExpectedNetworkError("socket hang up")).toBe(false);
    expect(isExpectedNetworkError(undefined)).toBe(false);
  });
});
