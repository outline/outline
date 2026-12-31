import { doc, p, schema } from "@shared/test/editor";
import { shouldAutoDeleteDraftOnUnmount } from "./useDocumentSave";

describe("shouldAutoDeleteDraftOnUnmount", () => {
  const baseOptions = {
    doc: doc(p("")),
    isSynced: true,
    title: "",
    createdById: "user-1",
    currentUserId: "user-1",
    isDraft: true,
    isActive: true,
    hasEmptyTitle: true,
    isPersistedOnce: true,
  };

  it("auto deletes drafts that are still empty and untitled", () => {
    expect(shouldAutoDeleteDraftOnUnmount(baseOptions)).toBe(true);
  });

  it.each([
    ["text", doc(p("text"))],
    [
      "only an image",
      doc(
        schema.node("paragraph", null, schema.node("image", { src: "/a.png" }))
      ),
    ],
    ["only a divider", doc(schema.node("hr"))],
  ])("does not auto delete drafts with %s", (_name, content) => {
    expect(
      shouldAutoDeleteDraftOnUnmount({ ...baseOptions, doc: content })
    ).toBe(false);
  });

  it("does not auto delete drafts when the content is not known", () => {
    expect(
      shouldAutoDeleteDraftOnUnmount({ ...baseOptions, doc: undefined })
    ).toBe(false);
    expect(
      shouldAutoDeleteDraftOnUnmount({ ...baseOptions, isSynced: false })
    ).toBe(false);
  });
});
