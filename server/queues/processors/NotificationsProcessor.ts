import type {
  Context,
  AccessRequestEvent,
  CollectionEvent,
  CollectionUserEvent,
  CollectionOwnerEvent,
  CommentEvent,
  DocumentOwnerEvent,
  CommentReactionEvent,
  DocumentEvent,
  DocumentGroupEvent,
  DocumentUserEvent,
  Event,
  GroupUserEvent,
  RevisionEvent,
} from "@server/types";
import CollectionAddOwnerNotificationsTask from "../tasks/CollectionAddOwnerNotificationsTask";
import CollectionAddUserNotificationsTask from "../tasks/CollectionAddUserNotificationsTask";
import CollectionCreatedNotificationsTask from "../tasks/CollectionCreatedNotificationsTask";
import CommentCreatedNotificationsTask from "../tasks/CommentCreatedNotificationsTask";
import CommentUpdatedNotificationsTask from "../tasks/CommentUpdatedNotificationsTask";
import ReactionCreatedNotificationsTask from "../tasks/ReactionCreatedNotificationsTask";
import ReactionRemovedNotificationsTask from "../tasks/ReactionRemovedNotificationsTask";
import DocumentAccessRequestNotificationsTask from "../tasks/DocumentAccessRequestNotificationsTask";
import DocumentAddGroupNotificationsTask from "../tasks/DocumentAddGroupNotificationsTask";
import DocumentAddOwnerNotificationsTask from "../tasks/DocumentAddOwnerNotificationsTask";
import DocumentAddUserNotificationsTask from "../tasks/DocumentAddUserNotificationsTask";
import DocumentPublishedNotificationsTask from "../tasks/DocumentPublishedNotificationsTask";
import GroupUserNotificationsTask from "../tasks/GroupUserNotificationsTask";
import RevisionCreatedNotificationsTask from "../tasks/RevisionCreatedNotificationsTask";
import ShareSubscriptionNotificationsTask from "../tasks/ShareSubscriptionNotificationsTask";
import BaseProcessor from "./BaseProcessor";

export default class NotificationsProcessor extends BaseProcessor {
  static applicableEvents: Event["name"][] = [
    "documents.publish",
    "documents.add_user",
    "documents.add_owner",
    "documents.add_group",
    "access_requests.create",
    "revisions.create",
    "collections.create",
    "collections.add_user",
    "collections.add_owner",
    "groups.add_user",
    "groups.remove_user",
    "comments.create",
    "comments.update",
    "comments.add_reaction",
    "comments.remove_reaction",
  ];

  async perform(ctx: Context, event: Event) {
    switch (event.name) {
      case "documents.publish":
        return this.documentPublished(ctx, event);
      case "documents.add_user":
        return this.documentAddUser(ctx, event);
      case "documents.add_owner":
        return this.documentAddOwner(ctx, event);
      case "documents.add_group":
        return this.documentAddGroup(ctx, event);
      case "access_requests.create":
        return this.documentAccessRequest(ctx, event);
      case "revisions.create":
        return this.revisionCreated(ctx, event);
      case "collections.create":
        return this.collectionCreated(ctx, event);
      case "collections.add_user":
        return this.collectionAddUser(ctx, event);
      case "collections.add_owner":
        return this.collectionAddOwner(ctx, event);
      case "groups.add_user":
      case "groups.remove_user":
        return this.groupUserChanged(ctx, event);
      case "comments.create":
        return this.commentCreated(ctx, event);
      case "comments.update":
        return this.commentUpdated(ctx, event);
      case "comments.add_reaction":
        return this.reactionCreated(ctx, event);
      case "comments.remove_reaction":
        return this.reactionRemoved(ctx, event);
      default:
    }
  }

  async documentPublished(ctx: Context, event: DocumentEvent) {
    // never send notifications when batch importing
    if (event.name === "documents.publish" && event.data?.source === "import") {
      return;
    }

    await new DocumentPublishedNotificationsTask().schedule(ctx, event);
  }

  async documentAddUser(ctx: Context, event: DocumentUserEvent) {
    if (!event.data?.isNew || event.userId === event.actorId) {
      return;
    }
    await new DocumentAddUserNotificationsTask().schedule(ctx, event);
  }

  async documentAddOwner(ctx: Context, event: DocumentOwnerEvent) {
    if (event.userId === event.actorId) {
      return;
    }
    await new DocumentAddOwnerNotificationsTask().schedule(ctx, event);
  }

  async documentAddGroup(ctx: Context, event: DocumentGroupEvent) {
    if (!event.data.isNew) {
      return;
    }
    await new DocumentAddGroupNotificationsTask().schedule(ctx, event);
  }

  async documentAccessRequest(ctx: Context, event: AccessRequestEvent) {
    await new DocumentAccessRequestNotificationsTask().schedule(ctx, event);
  }

  async revisionCreated(ctx: Context, event: RevisionEvent) {
    await Promise.all([
      new RevisionCreatedNotificationsTask().schedule(ctx, event),
      new ShareSubscriptionNotificationsTask().schedule(ctx, event),
    ]);
  }

  async collectionCreated(ctx: Context, event: CollectionEvent) {
    // never send notifications when batch importing
    if (event.changes?.attributes.apiImportId) {
      return;
    }

    await new CollectionCreatedNotificationsTask().schedule(ctx, event);
  }

  async collectionAddUser(ctx: Context, event: CollectionUserEvent) {
    if (!event.data?.isNew || event.userId === event.actorId) {
      return;
    }

    await new CollectionAddUserNotificationsTask().schedule(ctx, event);
  }

  async collectionAddOwner(ctx: Context, event: CollectionOwnerEvent) {
    if (event.userId === event.actorId) {
      return;
    }

    await new CollectionAddOwnerNotificationsTask().schedule(ctx, event);
  }

  async groupUserChanged(ctx: Context, event: GroupUserEvent) {
    if (event.userId === event.actorId) {
      return;
    }

    await new GroupUserNotificationsTask().schedule(ctx, event);
  }

  async commentCreated(ctx: Context, event: CommentEvent) {
    // never send notifications for comments copied with a duplicated document
    if (
      event.name === "comments.create" &&
      event.data?.source === "duplicate"
    ) {
      return;
    }

    await new CommentCreatedNotificationsTask().schedule(ctx, event);
  }

  async commentUpdated(ctx: Context, event: CommentEvent) {
    await new CommentUpdatedNotificationsTask().schedule(ctx, event);
  }

  async reactionCreated(ctx: Context, event: CommentReactionEvent) {
    await new ReactionCreatedNotificationsTask().schedule(ctx, event);
  }

  async reactionRemoved(ctx: Context, event: CommentReactionEvent) {
    await new ReactionRemovedNotificationsTask().schedule(ctx, event);
  }
}
