import i18n from "i18next";
import stores from "~/stores";
import { revisionCollaboratorText } from "./utils";

describe("revisionCollaboratorText", () => {
  const revisionBy = (...names: string[]) =>
    stores.revisions.add({
      id: names.join(),
      collaboratorIds: names.map(
        (name) => stores.users.add({ id: name, name }).id
      ),
    });

  it("should join two names in the given language", () => {
    const revision = revisionBy("Anna Rossi", "Marco Bianchi");

    expect(revisionCollaboratorText(revision, i18n.t, "en-US")).toBe(
      "Anna Rossi and Marco Bianchi"
    );
    expect(revisionCollaboratorText(revision, i18n.t, "it-IT")).toBe(
      "Anna Rossi e Marco Bianchi"
    );
    expect(revisionCollaboratorText(revision, i18n.t, "de-DE")).toBe(
      "Anna Rossi und Marco Bianchi"
    );
  });

  it("should not escape special characters in names", () => {
    const revision = revisionBy("Zoe O'Neil & Co", "Bob <b>Bold</b>");

    expect(revisionCollaboratorText(revision, i18n.t, "en-US")).toBe(
      "Zoe O'Neil & Co and Bob <b>Bold</b>"
    );
  });
});
