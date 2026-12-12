import { randomUUID } from "node:crypto";
import type { ProsemirrorDoc } from "@shared/types";
import {
  ImportState,
  ImportTaskPhase,
  ImportTaskState,
  IntegrationService,
  MentionType,
} from "@shared/types";
import { parser } from "@server/editor";
import { Collection, Document, ImportTask } from "@server/models";
import { DocumentHelper } from "@server/models/helpers/DocumentHelper";
import { ProsemirrorHelper } from "@server/models/helpers/ProsemirrorHelper";
import { buildAdmin, buildDocument, buildImport } from "@server/test/factories";
import { generateUrlId } from "@server/utils/url";
import JSONImportsProcessor from "./JSONImportsProcessor";

const emptyDoc: ProsemirrorDoc = {
  type: "doc",
  content: [{ type: "paragraph" }],
};

describe("JSONImportsProcessor", () => {
  it("should error an import with no input", async () => {
    const importModel = await buildImport({
      service: IntegrationService.JSON,
      input: [],
    });

    await new JSONImportsProcessor().perform({
      name: "imports.create",
      modelId: importModel.id,
      teamId: importModel.teamId,
      actorId: importModel.createdById,
      ip: "127.0.0.1",
    });

    await importModel.reload();
    expect(importModel.state).toEqual(ImportState.Errored);
    expect(importModel.error).toEqual("Nothing to import");
    expect(
      await ImportTask.count({ where: { importId: importModel.id } })
    ).toEqual(0);
  });

  it("should convert url mentions of workspace documents and leave external urls intact", async () => {
    const admin = await buildAdmin();
    const target = await buildDocument({
      teamId: admin.teamId,
      userId: admin.id,
      title: "Target",
    });
    const rootId = randomUUID();
    const docId = randomUUID();
    const content = parser
      .parse(
        [
          `@[Target](${admin.team.url}${target.path})`,
          "",
          "@[Example](https://example.com/page)",
        ].join("\n")
      )!
      .toJSON() as ProsemirrorDoc;

    const importModel = await buildImport({
      teamId: admin.teamId,
      createdById: admin.id,
      service: IntegrationService.JSON,
      integrationId: null,
      input: [{ externalId: rootId }],
      scratch: { storageKey: "fixture-key" },
      state: ImportState.Processed,
    });

    await ImportTask.create({
      state: ImportTaskState.Completed,
      phase: ImportTaskPhase.Page,
      importId: importModel.id,
      input: [
        { externalId: rootId },
        { externalId: docId, rootExternalId: rootId },
      ],
      output: [
        { externalId: rootId, title: "Root", content: emptyDoc },
        { externalId: docId, title: "Doc", content },
      ],
    } as Parameters<typeof ImportTask.create>[0]);

    await new JSONImportsProcessor().perform({
      name: "imports.processed",
      modelId: importModel.id,
      teamId: admin.teamId,
      actorId: admin.id,
      ip: "127.0.0.1",
      changes: { attributes: {}, previous: {} },
    });

    const document = await Document.findOne({
      where: { apiImportId: importModel.id, title: "Doc" },
      rejectOnEmpty: true,
    });
    const mentions = DocumentHelper.parseMentions(document);

    expect(
      mentions.find((mention) => mention.label === "Target")
    ).toMatchObject({
      type: MentionType.Document,
      modelId: target.id,
    });
    expect(
      mentions.find((mention) => mention.label === "Target")?.href
    ).toBeUndefined();
    expect(
      mentions.find((mention) => mention.label === "Example")
    ).toMatchObject({
      type: MentionType.URL,
      href: "https://example.com/page",
    });
  });

  it("should convert a url mention that points at a document created earlier in the same import", async () => {
    const admin = await buildAdmin();
    const rootId = randomUUID();
    const parentId = randomUUID();
    const childId = randomUUID();
    const parentUrlId = generateUrlId();
    const parentHref = `${admin.team.url}${Document.getPath({
      title: "Parent",
      urlId: parentUrlId,
    })}`;
    const childContent = parser
      .parse(`@[Parent](${parentHref})`)!
      .toJSON() as ProsemirrorDoc;

    const importModel = await buildImport({
      teamId: admin.teamId,
      createdById: admin.id,
      service: IntegrationService.JSON,
      integrationId: null,
      input: [{ externalId: rootId }],
      scratch: { storageKey: "fixture-key" },
      state: ImportState.Processed,
    });

    await ImportTask.create({
      state: ImportTaskState.Completed,
      phase: ImportTaskPhase.Page,
      importId: importModel.id,
      input: [
        { externalId: rootId },
        { externalId: parentId, rootExternalId: rootId },
        {
          externalId: childId,
          rootExternalId: rootId,
          parentExternalId: parentId,
        },
      ],
      output: [
        { externalId: rootId, title: "Root", content: emptyDoc },
        {
          externalId: parentId,
          title: "Parent",
          urlId: parentUrlId,
          content: emptyDoc,
        },
        { externalId: childId, title: "Child", content: childContent },
      ],
    } as Parameters<typeof ImportTask.create>[0]);

    await new JSONImportsProcessor().perform({
      name: "imports.processed",
      modelId: importModel.id,
      teamId: admin.teamId,
      actorId: admin.id,
      ip: "127.0.0.1",
      changes: { attributes: {}, previous: {} },
    });

    const parent = await Document.findOne({
      where: { apiImportId: importModel.id, title: "Parent" },
      rejectOnEmpty: true,
    });
    const child = await Document.findOne({
      where: { apiImportId: importModel.id, title: "Child" },
      rejectOnEmpty: true,
    });
    const mention = DocumentHelper.parseMentions(child).find(
      (item) => item.label === "Parent"
    );

    expect(mention).toMatchObject({
      type: MentionType.Document,
      modelId: parent.id,
    });
    expect(mention?.href).toBeUndefined();
  });

  it("should convert a url mention that points at a document created later in the same import", async () => {
    const admin = await buildAdmin();
    const rootId = randomUUID();
    const firstId = randomUUID();
    const secondId = randomUUID();
    const secondUrlId = generateUrlId();
    const secondHref = `${admin.team.url}${Document.getPath({
      title: "Second",
      urlId: secondUrlId,
    })}`;
    const firstContent = parser
      .parse(`@[Second](${secondHref})`)!
      .toJSON() as ProsemirrorDoc;

    const importModel = await buildImport({
      teamId: admin.teamId,
      createdById: admin.id,
      service: IntegrationService.JSON,
      integrationId: null,
      input: [{ externalId: rootId }],
      scratch: { storageKey: "fixture-key" },
      state: ImportState.Processed,
    });

    await ImportTask.create({
      state: ImportTaskState.Completed,
      phase: ImportTaskPhase.Page,
      importId: importModel.id,
      input: [
        { externalId: rootId },
        { externalId: firstId, rootExternalId: rootId },
        { externalId: secondId, rootExternalId: rootId },
      ],
      output: [
        { externalId: rootId, title: "Root", content: emptyDoc },
        { externalId: firstId, title: "First", content: firstContent },
        {
          externalId: secondId,
          title: "Second",
          urlId: secondUrlId,
          content: emptyDoc,
        },
      ],
    } as Parameters<typeof ImportTask.create>[0]);

    await new JSONImportsProcessor().perform({
      name: "imports.processed",
      modelId: importModel.id,
      teamId: admin.teamId,
      actorId: admin.id,
      ip: "127.0.0.1",
      changes: { attributes: {}, previous: {} },
    });

    const first = await Document.findOne({
      where: { apiImportId: importModel.id, title: "First" },
      rejectOnEmpty: true,
    });
    const second = await Document.findOne({
      where: { apiImportId: importModel.id, title: "Second" },
      rejectOnEmpty: true,
    });
    const mention = DocumentHelper.parseMentions(first).find(
      (item) => item.label === "Second"
    );

    expect(mention).toMatchObject({
      type: MentionType.Document,
      modelId: second.id,
    });
    expect(mention?.href).toBeUndefined();
  });

  it("should keep an already converted mention while converting a forward reference", async () => {
    const admin = await buildAdmin();
    const existing = await buildDocument({
      teamId: admin.teamId,
      userId: admin.id,
      title: "Existing",
    });
    const rootId = randomUUID();
    const firstId = randomUUID();
    const secondId = randomUUID();
    const secondUrlId = generateUrlId();
    const content = parser
      .parse(
        [
          `@[Existing](${admin.team.url}${existing.path})`,
          "",
          `@[Second](${admin.team.url}${Document.getPath({
            title: "Second",
            urlId: secondUrlId,
          })})`,
        ].join("\n")
      )!
      .toJSON() as ProsemirrorDoc;

    const importModel = await buildImport({
      teamId: admin.teamId,
      createdById: admin.id,
      service: IntegrationService.JSON,
      integrationId: null,
      input: [{ externalId: rootId }],
      scratch: { storageKey: "fixture-key" },
      state: ImportState.Processed,
    });

    await ImportTask.create({
      state: ImportTaskState.Completed,
      phase: ImportTaskPhase.Page,
      importId: importModel.id,
      input: [
        { externalId: rootId },
        { externalId: firstId, rootExternalId: rootId },
        { externalId: secondId, rootExternalId: rootId },
      ],
      output: [
        { externalId: rootId, title: "Root", content: emptyDoc },
        { externalId: firstId, title: "First", content },
        {
          externalId: secondId,
          title: "Second",
          urlId: secondUrlId,
          content: emptyDoc,
        },
      ],
    } as Parameters<typeof ImportTask.create>[0]);

    await new JSONImportsProcessor().perform({
      name: "imports.processed",
      modelId: importModel.id,
      teamId: admin.teamId,
      actorId: admin.id,
      ip: "127.0.0.1",
      changes: { attributes: {}, previous: {} },
    });

    const first = await Document.findOne({
      where: { apiImportId: importModel.id, title: "First" },
      rejectOnEmpty: true,
    });
    const second = await Document.findOne({
      where: { apiImportId: importModel.id, title: "Second" },
      rejectOnEmpty: true,
    });
    const mentions = DocumentHelper.parseMentions(first);

    expect(mentions.find((item) => item.label === "Existing")).toMatchObject({
      type: MentionType.Document,
      modelId: existing.id,
    });
    expect(mentions.find((item) => item.label === "Second")).toMatchObject({
      type: MentionType.Document,
      modelId: second.id,
    });
  });

  it("should convert a forward reference in a collection overview", async () => {
    const admin = await buildAdmin();
    const rootId = randomUUID();
    const childId = randomUUID();
    const childUrlId = generateUrlId();
    const childHref = `${admin.team.url}${Document.getPath({
      title: "Child",
      urlId: childUrlId,
    })}`;
    const rootContent = parser
      .parse(`@[Child](${childHref})`)!
      .toJSON() as ProsemirrorDoc;

    const importModel = await buildImport({
      teamId: admin.teamId,
      createdById: admin.id,
      service: IntegrationService.JSON,
      integrationId: null,
      input: [{ externalId: rootId }],
      scratch: { storageKey: "fixture-key" },
      state: ImportState.Processed,
    });

    await ImportTask.create({
      state: ImportTaskState.Completed,
      phase: ImportTaskPhase.Page,
      importId: importModel.id,
      input: [
        { externalId: rootId },
        { externalId: childId, rootExternalId: rootId },
      ],
      output: [
        { externalId: rootId, title: "Root", content: rootContent },
        {
          externalId: childId,
          title: "Child",
          urlId: childUrlId,
          content: emptyDoc,
        },
      ],
    } as Parameters<typeof ImportTask.create>[0]);

    await new JSONImportsProcessor().perform({
      name: "imports.processed",
      modelId: importModel.id,
      teamId: admin.teamId,
      actorId: admin.id,
      ip: "127.0.0.1",
      changes: { attributes: {}, previous: {} },
    });

    const collection = await Collection.findOne({
      where: { apiImportId: importModel.id, name: "Root" },
      rejectOnEmpty: true,
    });
    const child = await Document.findOne({
      where: { apiImportId: importModel.id, title: "Child" },
      rejectOnEmpty: true,
    });
    const mention = ProsemirrorHelper.parseMentions(
      DocumentHelper.toProsemirror(collection)
    ).find((item) => item.label === "Child");

    expect(mention).toMatchObject({
      type: MentionType.Document,
      modelId: child.id,
    });
    expect(mention?.href).toBeUndefined();
  });
});
