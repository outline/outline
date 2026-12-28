import { randomUUID } from "node:crypto";
import { renderToStaticMarkup } from "react-dom/server";
import { randomString } from "@shared/random";
import { MentionType, TeamPreference } from "@shared/types";
import { createContext } from "@server/context";
import mailer from "@server/emails/mailer";
import { Revision, ShareSubscription } from "@server/models";
import {
  buildDocument,
  buildShare,
  buildTeam,
  buildUser,
} from "@server/test/factories";
import { initI18n } from "@server/utils/i18n";
import ShareDocumentUpdatedEmail from "./ShareDocumentUpdatedEmail";

describe("ShareDocumentUpdatedEmail", () => {
  beforeAll(async () => {
    await initI18n();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("should only include the name of mentioned users", async () => {
    const spy = vi.spyOn(mailer, "sendMail").mockResolvedValue(undefined);
    const team = await buildTeam();
    team.setPreference(TeamPreference.PreviewsInEmails, true);
    await team.save();
    const user = await buildUser({ teamId: team.id });
    const document = await buildDocument({
      teamId: team.id,
      userId: user.id,
      text: "Contact",
    });
    const ctx = createContext({ user });
    await Revision.createFromDocument(ctx, document, [user.id]);

    const modelId = randomUUID();
    document.content = {
      type: "doc",
      content: [
        {
          type: "paragraph",
          content: [
            { type: "text", text: "Contact " },
            {
              type: "mention",
              attrs: {
                id: randomUUID(),
                type: MentionType.User,
                label: "Alan Kay",
                modelId,
                actorId: user.id,
              },
            },
          ],
        },
      ],
    };
    await document.save();
    const revision = await Revision.createFromDocument(ctx, document, [
      user.id,
    ]);

    const share = await buildShare({
      teamId: team.id,
      documentId: document.id,
    });
    const email = "subscriber@example.com";
    const subscription = await ShareSubscription.create({
      shareId: share.id,
      documentId: document.id,
      email,
      emailFingerprint: email,
      secret: randomString(32),
      confirmedAt: new Date(),
    });

    await new ShareDocumentUpdatedEmail({
      to: email,
      shareSubscriptionId: subscription.id,
      documentTitle: document.title,
      shareUrl: `${team.url}/s/${share.id}`,
      revisionId: revision.id,
    }).send();

    expect(spy).toHaveBeenCalledTimes(1);
    const html = renderToStaticMarkup(spy.mock.calls[0][0].component);
    expect(html).toContain("@Alan Kay");
    expect(html).not.toContain(modelId);
    expect(html).not.toContain(user.id);
  });
});
