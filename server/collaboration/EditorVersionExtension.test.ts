import { EditorUpdateError } from "@shared/collaboration/CloseEvents";
import EDITOR_VERSION from "@shared/editor/version";
import type { withContext } from "./types";
import type { onConnectPayload } from "@hocuspocus/server";
import { EditorVersionExtension } from "./EditorVersionExtension";

describe("EditorVersionExtension", () => {
  const extension = new EditorVersionExtension();
  const connect = (editorVersion?: string) =>
    extension.onConnect({
      requestParameters: new URLSearchParams(
        editorVersion === undefined ? {} : { editorVersion }
      ),
    } as withContext<onConnectPayload>);

  it("allows the current editor version", async () => {
    await expect(connect(EDITOR_VERSION)).resolves.toBeUndefined();
  });

  it("rejects a missing editor version", async () => {
    await expect(connect()).rejects.toEqual(EditorUpdateError);
  });

  it("rejects an invalid editor version", async () => {
    await expect(connect("invalid")).rejects.toEqual(EditorUpdateError);
  });

  it("rejects an outdated major editor version", async () => {
    await expect(connect("0.0.1")).rejects.toEqual(EditorUpdateError);
  });
});
