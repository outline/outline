import { computed, observable } from "mobx";
import { ProposalPatchStatus, type SourceMetadata } from "@shared/types";
import User from "~/models/User";
import type ProposalsStore from "~/stores/ProposalsStore";
import Document from "./Document";
import Model from "./base/Model";
import Relation from "./decorators/Relation";

/**
 * A single patch within a proposal as returned by the API.
 */
export interface ProposalPatchItem {
  id: string;
  proposalId: string;
  documentId: string;
  userId: string;
  sequence: number;
  status: ProposalPatchStatus;
  resolvedById: string | null;
  resolvedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

/**
 * A proposal is a set of pending edits to a document, submitted by an agent
 * or user, that a reviewer accepts or rejects before they become canonical.
 */
class Proposal extends Model {
  static modelName = "Proposal";

  constructor(fields: Record<string, unknown>, store: ProposalsStore) {
    super(fields, store);
    this.initialize(fields);
  }

  /**
   * Identifier grouping the edits of a single agent run.
   */
  sessionId: string;

  /**
   * Reviewer-facing label describing the proposal.
   */
  @observable
  title: string;

  /**
   * Optional explanation of why the change is proposed.
   */
  @observable
  rationale: string | null;

  /**
   * Metadata about how the proposal was made, such as the client used.
   */
  sourceMetadata: Pick<SourceMetadata, "authType" | "clientName"> | null;

  /**
   * The document ID the proposal targets.
   */
  documentId: string;

  /**
   * The document the proposal targets.
   */
  @Relation(() => Document, { onDelete: "cascade" })
  document: Document;

  /**
   * The user who authored the proposal.
   */
  @Relation(() => User)
  author: User;

  /**
   * The ID of the user who authored the proposal.
   */
  authorId: string;

  /**
   * The patches contained in the proposal, ordered by sequence.
   */
  @observable
  patches: ProposalPatchItem[] | undefined;

  /**
   * The patches that are still awaiting review.
   */
  @computed
  get pendingPatches(): ProposalPatchItem[] {
    return (this.patches ?? []).filter(
      (patch) => patch.status === ProposalPatchStatus.Pending
    );
  }
}

export default Proposal;
