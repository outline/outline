import crypto from "node:crypto";
import { DocumentValidation } from "@shared/validations";
import { buildUser } from "@server/test/factories";
import { Granola } from "./granola";

const secret = `whsec_${Buffer.from("secret-key").toString("base64")}`;

function sign(id: string, timestamp: string, body: string) {
  return crypto
    .createHmac("sha256", Buffer.from("secret-key"))
    .update(`${id}.${timestamp}.${body}`)
    .digest("base64");
}

describe("Granola.verifySignature", () => {
  const now = 1_700_000_000_000;
  const timestamp = String(now / 1000);
  const body = JSON.stringify({ note_id: "not_1" });

  it("accepts a valid signature", () => {
    expect(
      Granola.verifySignature({
        secret,
        id: "msg_1",
        timestamp,
        signature: `v1,${sign("msg_1", timestamp, body)}`,
        body,
        now,
      })
    ).toBe(true);
  });

  it("accepts one valid signature in a list", () => {
    expect(
      Granola.verifySignature({
        secret,
        id: "msg_1",
        timestamp,
        signature: `v1,invalid v1,${sign("msg_1", timestamp, body)}`,
        body,
        now,
      })
    ).toBe(true);
  });

  it("rejects a changed body", () => {
    expect(
      Granola.verifySignature({
        secret,
        id: "msg_1",
        timestamp,
        signature: `v1,${sign("msg_1", timestamp, body)}`,
        body: JSON.stringify({ note_id: "not_2" }),
        now,
      })
    ).toBe(false);
  });

  it("rejects an old timestamp", () => {
    expect(
      Granola.verifySignature({
        secret,
        id: "msg_1",
        timestamp,
        signature: `v1,${sign("msg_1", timestamp, body)}`,
        body,
        now: now + 10 * 60 * 1000,
      })
    ).toBe(false);
  });
});

describe("Granola.findRule", () => {
  const folderRule = { folderId: "fol_1", collectionId: "a" };
  const otherRule = { folderId: null, collectionId: "b" };

  it("prefers a folder rule", () => {
    expect(Granola.findRule([otherRule, folderRule], ["fol_1"])).toBe(
      folderRule
    );
  });

  it("falls back to the rule for other notes", () => {
    expect(Granola.findRule([folderRule, otherRule], ["fol_2"])).toBe(
      otherRule
    );
  });

  it("returns undefined when no rule matches", () => {
    expect(Granola.findRule([folderRule], [])).toBeUndefined();
  });
});

describe("Granola.toDocument", () => {
  it("includes the metadata and summary", async () => {
    const user = await buildUser({ timezone: "America/New_York" });
    const { title, text, externalUrl } = Granola.toDocument(
      {
        id: "not_1",
        title: null,
        web_url: "https://notes.granola.ai/d/1",
        created_at: "2026-01-27T15:30:00Z",
        calendar_event: {
          event_title: "Weekly sync",
          scheduled_start_time: "2026-01-27T15:00:00Z",
        },
        attendees: [
          { name: "Ada", email: "ada@example.com" },
          { email: "b@example.com" },
        ],
        summary_markdown:
          "## Decisions\n\n- Ship it\n\n---\n\nChat with meeting transcript: <https://notes.granola.ai/t/1>",
      },
      user
    );

    expect(title).toEqual("Weekly sync");
    expect(text).toContain("(mention://date/2026-01-27T10:00)");
    expect(text).toContain("Ada, b@example.com");
    expect(text).not.toContain("notes.granola.ai");
    expect(externalUrl).toEqual("https://notes.granola.ai/d/1");
    expect(text.endsWith("- Ship it")).toBe(true);
  });

  it("truncates a long title", async () => {
    const user = await buildUser();
    const { title } = Granola.toDocument(
      {
        id: "not_1",
        title: "a".repeat(200),
        created_at: "2026-01-27T15:30:00Z",
      },
      user
    );

    expect(title).toHaveLength(DocumentValidation.maxTitleLength);
  });
});
