/** Review status of a single patch within a proposal. */
export enum ProposalPatchStatus {
  /** The patch is awaiting review. */
  Pending = "pending",
  /** The patch was accepted and applied to the document. */
  Accepted = "accepted",
  /** The patch was rejected by a reviewer or withdrawn by the author. */
  Rejected = "rejected",
  /** The patch depends on a rejected patch and can no longer apply. */
  Stale = "stale",
}
