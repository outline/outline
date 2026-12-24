import { Document, Proposal, User } from "@server/models";
import { allow, can } from "./cancan";
import { and, isTeamModel, or } from "./utils";

allow(User, "createProposal", Document, (actor, document) =>
  and(
    //
    can(actor, "comment", document)
  )
);

// Acceptance requires document update permission and is never granted to the
// proposal's author alone — a comment-only user could otherwise propose an
// edit and accept it themselves, escalating their access.
allow(User, ["acceptProposal", "rejectProposal"], Document, (actor, document) =>
  and(
    //
    can(actor, "update", document)
  )
);

allow(User, "listProposals", Document, (actor, document) =>
  and(
    //
    can(actor, "read", document)
  )
);

allow(User, "read", Proposal, (actor, proposal) =>
  isTeamModel(actor, proposal)
);

allow(User, ["update", "withdraw"], Proposal, (actor, proposal) =>
  and(
    isTeamModel(actor, proposal),
    or(
      actor.id === proposal?.authorId,
      // Admins may manage proposals authored by others.
      actor.isAdmin
    )
  )
);
