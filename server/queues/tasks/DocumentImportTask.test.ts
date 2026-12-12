import { Document } from "@server/models";
import { buildUser } from "@server/test/factories";
import DocumentImportTask from "./DocumentImportTask";

describe("DocumentImportTask", () => {
  it("should import as the user of a job queued before tasks carried a context", async () => {
    const user = await buildUser();
    const props = {
      userId: user.id,
      content: "# Legacy",
      sourceMetadata: { fileName: "legacy.md", mimeType: "text/markdown" },
      publish: false,
    };

    const result = await new DocumentImportTask().run({}, props);

    expect(result).toEqual({ documentId: expect.any(String) });
    const document = await Document.unscoped().findOne({
      where: { createdById: user.id },
    });
    expect(document?.title).toEqual("Legacy");
  });
});
