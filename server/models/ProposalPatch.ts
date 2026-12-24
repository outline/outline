import type { InferAttributes, InferCreationAttributes } from "sequelize";
import {
  BelongsTo,
  Column,
  DataType,
  Default,
  ForeignKey,
  Table,
} from "sequelize-typescript";
import { ProposalPatchStatus } from "@shared/types";
import Document from "./Document";
import Proposal from "./Proposal";
import Team from "./Team";
import User from "./User";
import ParanoidModel from "./base/ParanoidModel";

@Table({ tableName: "proposal_patches", modelName: "proposal_patch" })
class ProposalPatch extends ParanoidModel<
  InferAttributes<ProposalPatch>,
  Partial<InferCreationAttributes<ProposalPatch>>
> {
  /** Position of this patch within the proposal's ordered patch list. */
  @Column(DataType.INTEGER)
  sequence: number;

  /** The Yjs update bytes representing this patch's changes. */
  @Column(DataType.BLOB)
  updateData: Buffer;

  /** The review status of the patch. */
  @Default(ProposalPatchStatus.Pending)
  @Column(DataType.ENUM(...Object.values(ProposalPatchStatus)))
  status: ProposalPatchStatus;

  @Column(DataType.DATE)
  resolvedAt: Date | null;

  // associations

  @BelongsTo(() => User, "resolvedById")
  resolvedBy: User | null;

  @ForeignKey(() => User)
  @Column(DataType.UUID)
  resolvedById: string | null;

  @BelongsTo(() => User, "userId")
  user: User;

  @ForeignKey(() => User)
  @Column(DataType.UUID)
  userId: string;

  @BelongsTo(() => Proposal, "proposalId")
  proposal: Proposal;

  @ForeignKey(() => Proposal)
  @Column(DataType.UUID)
  proposalId: string;

  @BelongsTo(() => Document, "documentId")
  document: Document;

  @ForeignKey(() => Document)
  @Column(DataType.UUID)
  documentId: string;

  @BelongsTo(() => Team, "teamId")
  team: Team;

  @ForeignKey(() => Team)
  @Column(DataType.UUID)
  teamId: string;

  /**
   * Marks the patch as resolved with the given status. Note this does not save
   * the patch to the database.
   *
   * @param status The resolution status to apply
   * @param resolvedBy The user who resolved the patch
   */
  public resolve(status: ProposalPatchStatus, resolvedBy: User) {
    this.status = status;
    this.resolvedById = resolvedBy.id;
    this.resolvedBy = resolvedBy;
    this.resolvedAt = new Date();
  }
}

export default ProposalPatch;
