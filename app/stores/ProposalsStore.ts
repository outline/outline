import { action } from "mobx";
import type { ProsemirrorDoc } from "@shared/types";
import Proposal from "~/models/Proposal";
import { client } from "~/utils/ApiClient";
import type RootStore from "./RootStore";
import Store, { RPCAction } from "./base/Store";

/**
 * The diff between the live document and a proposal's proposed revision, as
 * ProseMirror JSON, along with the changed range of each pending patch.
 */
export interface ProposalDiff {
  liveDoc: ProsemirrorDoc;
  proposedDoc: ProsemirrorDoc;
  perPatchRanges: {
    patchId: string;
    sequence: number;
    from: number | null;
    to: number | null;
  }[];
}

export default class ProposalsStore extends Store<Proposal> {
  actions = [RPCAction.Info, RPCAction.List];

  constructor(rootStore: RootStore) {
    super(rootStore, Proposal);
  }

  /**
   * Returns the proposals for a given document ID.
   *
   * @param documentId - The ID of the document to retrieve proposals for.
   * @returns An array of proposals for the given document ID.
   */
  getByDocumentId = (documentId: string): Proposal[] =>
    this.orderedData.filter((proposal) => proposal.documentId === documentId);

  /**
   * Fetches the diff between the live document and the proposal's proposed
   * revision.
   *
   * @param id - The ID of the proposal.
   * @returns A promise that resolves to the proposal diff.
   */
  fetchDiff = async (id: string): Promise<ProposalDiff> => {
    const res = await client.post("/proposals.diff", { id });
    return res.data;
  };

  /**
   * Accepts a proposal's pending patches, applying them to the document.
   *
   * @param id - The ID of the proposal.
   * @param patchIds - Optional subset of patches to accept.
   */
  @action
  accept = async (id: string, patchIds?: string[]) => {
    await client.post("/proposals.accept", { id, patchIds });
    await this.refresh(id);
  };

  /**
   * Rejects a proposal's pending patches, or withdraws them when the caller
   * is the author.
   *
   * @param id - The ID of the proposal.
   * @param patchIds - Optional subset of patches to reject.
   */
  @action
  reject = async (id: string, patchIds?: string[]) => {
    await client.post("/proposals.reject", { id, patchIds });
    await this.refresh(id);
  };

  /**
   * Re-fetches a proposal after resolution, removing it locally when it no
   * longer exists because every patch was resolved.
   */
  @action
  private refresh = async (id: string) => {
    try {
      await this.fetch(id, { force: true });
    } catch {
      this.remove(id);
    }
  };
}
