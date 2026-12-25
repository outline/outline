import type { Model } from "sequelize-typescript";
import {
  Collection,
  Document,
  Notification,
  Share,
  Team,
  User,
} from "@server/models";
import { setGuard } from "./cancan";

/** Team abilities that do not reach outside of the granted resources. */
const teamActions = new Set([
  "read",
  "readEmail",
  "readTemplate",
  "audit",
  "share",
  "createAttachment",
  "createComment",
  "createShare",
  "listAllEvents",
  "listComments",
  "listGroups",
  "listShares",
  "listUsers",
]);

// Credentials limited to specific documents and collections are checked here
// rather than in each policy, so that no ability can be missed.
setGuard({
  applies: (performer: Model) =>
    performer instanceof User && !!performer.resourceAccess,

  allows: (performer: Model, action: string, target: Model | null) => {
    const access =
      performer instanceof User ? performer.resourceAccess : undefined;
    if (!access || !target) {
      return true;
    }
    if (target instanceof Document) {
      return access.includesDocument(target);
    }
    if (target instanceof Collection) {
      return access.includesCollection(target.id);
    }
    if (target instanceof Team) {
      return teamActions.has(action);
    }
    if (target instanceof Share) {
      return access.includesItem(target);
    }
    if (target instanceof Notification) {
      return (
        (!target.documentId && !target.collectionId) ||
        access.includesItem(target)
      );
    }
    return true;
  },

  // Document policies consult the collection of the document, which does not
  // have to be granted itself.
  covers: (target: Model | null) => target instanceof Document,
});
