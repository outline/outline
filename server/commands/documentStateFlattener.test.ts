import { Node } from "prosemirror-model";
import { prosemirrorToYDoc, yDocToProsemirrorJSON } from "y-prosemirror";
import * as Y from "yjs";
import { withTrailingNode } from "@shared/editor/lib/trailingNode";
import type { ProsemirrorData } from "@shared/types";
import { APIUpdateExtension } from "@server/collaboration/APIUpdateExtension";
import { collaborationSessionKey } from "@server/collaboration/sessions";
import { schema } from "@server/editor";
import { Document } from "@server/models";
import { LockHelper } from "@server/storage/LockHelper";
import RedisAdapter from "@server/storage/redis";
import { buildDocument } from "@server/test/factories";
import documentStateFlattener from "./documentStateFlattener";

describe("documentStateFlattener", () => {
  afterEach(() => vi.restoreAllMocks());

  /**
   * Build state with the given content and length of deleted history. Without
   * garbage collection, deleted text stays in the state.
   */
  const buildState = (content: ProsemirrorData, history: number) => {
    const ydoc = new Y.Doc({ gc: false });
    const doc = Node.fromJSON(schema, content);
    Y.applyUpdate(
      ydoc,
      Y.encodeStateAsUpdate(prosemirrorToYDoc(doc, "default"))
    );
    const paragraph = ydoc.get("default", Y.XmlFragment).get(0) as Y.XmlElement;
    const text = paragraph.get(0) as Y.XmlText;
    text.insert(text.length, "x".repeat(history));
    text.delete(text.length - history, history);
    const state = Buffer.from(Y.encodeStateAsUpdate(ydoc));
    ydoc.destroy();
    return state;
  };

  const textContent = (value: string): ProsemirrorData => ({
    type: "doc",
    content: [{ type: "paragraph", content: [{ type: "text", text: value }] }],
  });

  const richContent = (value: string): ProsemirrorData => ({
    type: "doc",
    content: [
      {
        type: "paragraph",
        content: [
          {
            type: "text",
            text: value,
            marks: [{ type: "strong" }],
          },
          {
            type: "text",
            text: " link",
            marks: [
              {
                type: "link",
                attrs: { href: "https://example.com/reference" },
              },
            ],
          },
        ],
      },
      {
        type: "heading",
        attrs: { level: 2 },
        content: [{ type: "text", text: "Details" }],
      },
      {
        type: "bullet_list",
        content: [
          {
            type: "list_item",
            content: [
              {
                type: "paragraph",
                content: [{ type: "text", text: "First item" }],
              },
            ],
          },
        ],
      },
      {
        type: "code_block",
        attrs: { language: "ts" },
        content: [{ type: "text", text: "const answer = 42;" }],
      },
    ],
  });

  const setState = async (document: Document, state: Buffer) => {
    await Document.unscoped().update(
      { state },
      { where: { id: document.id }, hooks: false, silent: true }
    );
  };

  const reload = (document: Document) =>
    Document.unscoped().findByPk(document.id, {
      attributes: ["state", "stateGeneration"],
      rejectOnEmpty: true,
    });

  it("preserves rich content and notifies after commit", async () => {
    const content = richContent("Overview");
    const expectedContent = withTrailingNode(
      Node.fromJSON(schema, content)
    ).toJSON();
    const document = await buildDocument();
    await setState(document, buildState(content, 1_100_000));
    let observed: Document | undefined;
    const notify = vi
      .spyOn(APIUpdateExtension, "notifyUpdate")
      .mockImplementation(async () => {
        observed = await reload(document);
      });

    const result = await documentStateFlattener({
      documentId: document.id,
      actorId: document.createdById,
      since: new Date(),
    });

    expect(result).toBe(true);
    expect(observed?.stateGeneration).toBe(1);
    expect(observed?.state).not.toBeNull();
    const reloaded = await reload(document);
    expect(reloaded.stateGeneration).toBe(1);
    expect(reloaded.state?.length).toBeLessThan(1000);
    expect(observed?.state).toEqual(reloaded.state);

    const ydoc = new Y.Doc();
    Y.applyUpdate(ydoc, reloaded.state ?? new Uint8Array());
    expect(
      Node.fromJSON(schema, yDocToProsemirrorJSON(ydoc, "default")).toJSON()
    ).toEqual(expectedContent);
    ydoc.destroy();
    expect(notify).toHaveBeenCalledWith(document.id, document.createdById);
  });

  it("does not replace state of a document updated after the given time", async () => {
    const notify = vi.spyOn(APIUpdateExtension, "notifyUpdate");
    const document = await buildDocument();
    const state = buildState(textContent("Hello"), 1_100_000);
    await setState(document, state);

    const result = await documentStateFlattener({
      documentId: document.id,
      actorId: document.createdById,
      since: new Date(document.updatedAt.getTime() - 1000),
    });

    expect(result).toBe(false);
    const reloaded = await reload(document);
    expect(reloaded.stateGeneration).toBe(0);
    expect(reloaded.state).toEqual(state);
    expect(notify).not.toHaveBeenCalled();
  });

  it("does not replace state while a collaboration session is open", async () => {
    const notify = vi.spyOn(APIUpdateExtension, "notifyUpdate");
    const document = await buildDocument();
    const state = buildState(textContent("Hello"), 1_100_000);
    await setState(document, state);
    await RedisAdapter.collaborationClient.zadd(
      collaborationSessionKey(document.id),
      Date.now() + 60_000,
      "instance"
    );

    const result = await documentStateFlattener({
      documentId: document.id,
      actorId: document.createdById,
      since: new Date(),
    });

    expect(result).toBe(false);
    const reloaded = await reload(document);
    expect(reloaded.stateGeneration).toBe(0);
    expect(reloaded.state).toEqual(state);
    expect(notify).not.toHaveBeenCalled();
  });

  it("replaces state when the only session record has expired", async () => {
    const notify = vi
      .spyOn(APIUpdateExtension, "notifyUpdate")
      .mockResolvedValue();
    const document = await buildDocument();
    await setState(document, buildState(textContent("Hello"), 1_100_000));
    await RedisAdapter.collaborationClient.zadd(
      collaborationSessionKey(document.id),
      Date.now() - 1000,
      "instance"
    );

    const result = await documentStateFlattener({
      documentId: document.id,
      actorId: document.createdById,
      since: new Date(),
    });

    expect(result).toBe(true);
    const reloaded = await reload(document);
    expect(reloaded.stateGeneration).toBe(1);
    expect(reloaded.state?.length).toBeLessThan(1000);
    expect(notify).toHaveBeenCalledWith(document.id, document.createdById);
  });

  it("does not replace rich content that saves too little space", async () => {
    const notify = vi.spyOn(APIUpdateExtension, "notifyUpdate");
    const document = await buildDocument();
    const state = buildState(richContent("y".repeat(1_100_000)), 0);
    await setState(document, state);

    const result = await documentStateFlattener({
      documentId: document.id,
      actorId: document.createdById,
      since: new Date(),
    });

    expect(result).toBe(false);
    const reloaded = await reload(document);
    expect(reloaded.stateGeneration).toBe(0);
    expect(reloaded.state).toEqual(state);
    expect(notify).not.toHaveBeenCalled();
  });

  it("does not replace small state", async () => {
    const notify = vi.spyOn(APIUpdateExtension, "notifyUpdate");
    const acquireLock = vi.spyOn(LockHelper, "acquire");
    const document = await buildDocument();
    const state = buildState(textContent("Hello"), 10);
    await setState(document, state);

    const result = await documentStateFlattener({
      documentId: document.id,
      actorId: document.createdById,
      since: new Date(),
    });

    expect(result).toBe(false);
    const reloaded = await reload(document);
    expect(reloaded.stateGeneration).toBe(0);
    expect(reloaded.state).toEqual(state);
    expect(notify).not.toHaveBeenCalled();
    expect(acquireLock).not.toHaveBeenCalled();
  });

  it("does not acquire admission without collaborative state", async () => {
    const notify = vi.spyOn(APIUpdateExtension, "notifyUpdate");
    const acquireLock = vi.spyOn(LockHelper, "acquire");
    const document = await buildDocument();

    const result = await documentStateFlattener({
      documentId: document.id,
      actorId: document.createdById,
      since: new Date(),
    });

    expect(result).toBe(false);
    expect(notify).not.toHaveBeenCalled();
    expect(acquireLock).not.toHaveBeenCalled();
  });

  it("rolls back a conversion failure without notification", async () => {
    const notify = vi.spyOn(APIUpdateExtension, "notifyUpdate");
    const document = await buildDocument();
    const state = Buffer.alloc(300_000, 0xff);
    await setState(document, state);

    await expect(
      documentStateFlattener({
        documentId: document.id,
        actorId: document.createdById,
        since: new Date(),
      })
    ).rejects.toThrow();

    const reloaded = await reload(document);
    expect(reloaded.stateGeneration).toBe(0);
    expect(reloaded.state).toEqual(state);
    expect(notify).not.toHaveBeenCalled();
  });

  it("keeps a committed replacement when notification fails", async () => {
    vi.spyOn(APIUpdateExtension, "notifyUpdate").mockRejectedValue(
      new Error("collaboration unavailable")
    );
    const document = await buildDocument();
    await setState(document, buildState(richContent("Hello"), 1_100_000));

    const result = await documentStateFlattener({
      documentId: document.id,
      actorId: document.createdById,
      since: new Date(),
    });

    expect(result).toBe(true);
    const reloaded = await reload(document);
    expect(reloaded.stateGeneration).toBe(1);
    expect(reloaded.state?.length).toBeLessThan(1000);
  });
});
