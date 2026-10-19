import crypto from "crypto";
import type { InferAttributes, InferCreationAttributes } from "sequelize";
import type { SourceMetadata } from "@shared/types";
import {
  AllowNull,
  BelongsTo,
  Column,
  DataType,
  DefaultScope,
  ForeignKey,
  HasMany,
  Length,
  Table,
} from "sequelize-typescript";
import Document from "./Document";
import ProposalPatch from "./ProposalPatch";
import Team from "./Team";
import User from "./User";
import ParanoidModel from "./base/ParanoidModel";

@DefaultScope(() => ({
  include: [
    {
      model: User,
      as: "author",
      paranoid: false,
    },
  ],
}))
@Table({ tableName: "proposals", modelName: "proposal" })
class Proposal extends ParanoidModel<
  InferAttributes<Proposal>,
  Partial<InferCreationAttributes<Proposal>>
> {
  /**
   * Derives a stable Yjs clientID from a proposal ID. The clientID is used to
   * author all of the proposal's patches so that accepted content remains
   * permanently attributed to the proposal, and two proposals by the same
   * author on the same document never share a clientID.
   *
   * @param proposalId - the proposal ID to derive from.
   * @returns a deterministic 32-bit unsigned integer clientID.
   */
  public static deriveYjsClientId(proposalId: string): number {
    const hash = crypto.createHash("sha256").update(proposalId).digest();
    return hash.readUInt32BE(0);
  }

  /** Caller-supplied identifier grouping edits from a single agent run. */
  @Length({ max: 255, msg: "sessionId must be 255 characters or less" })
  @Column(DataType.STRING)
  sessionId: string;

  /** Short reviewer-facing label describing the proposal. */
  @Length({ max: 255, msg: "title must be 255 characters or less" })
  @Column(DataType.STRING)
  title: string;

  /** Optional explanation of why the change is proposed. */
  @Column(DataType.TEXT)
  rationale: string | null;

  /**
   * Stable Yjs clientID under which the proposal's patches are authored.
   * Coerced to a number on read as BIGINT columns are returned as strings.
   */
  @Column(DataType.BIGINT)
  set yjsClientId(value: number) {
    this.setDataValue("yjsClientId", value);
  }

  get yjsClientId(): number {
    return Number(this.getDataValue("yjsClientId"));
  }

  @Column(DataType.STRING)
  editorVersion: string | null;

  /** Metadata about how the proposal was made, such as the client used. */
  @AllowNull
  @Column(DataType.JSONB)
  sourceMetadata: SourceMetadata | null;

  // associations

  @BelongsTo(() => User, "authorId")
  author: User;

  @ForeignKey(() => User)
  @Column(DataType.UUID)
  authorId: string;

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

  @HasMany(() => ProposalPatch, "proposalId")
  patches: ProposalPatch[];
}

export default Proposal;
