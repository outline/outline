import { subMinutes } from "date-fns";
import type {
  FindOptions,
  InferAttributes,
  InferCreationAttributes,
  NonNullFindOptions,
} from "sequelize";
import { QueryTypes } from "sequelize";
import {
  Column,
  DataType,
  BelongsTo,
  ForeignKey,
  Table,
  IsDate,
  Unique,
} from "sequelize-typescript";
import env from "@server/env";
import User from "@server/models/User";
import ParanoidModel from "@server/models/base/ParanoidModel";
import { SkipChangeset } from "@server/models/decorators/Changeset";
import IsScope from "@server/models/validators/IsScope";
import AuthenticationHelper from "@shared/helpers/AuthenticationHelper";
import type { ResourceAccessGrant } from "@shared/types";
import { ResourceAccess } from "@server/models/helpers/ResourceAccess";
import { hash } from "@server/utils/crypto";
import OAuthClient from "./OAuthClient";

@Table({
  tableName: "oauth_authentications",
  modelName: "oauth_authentication",
})
class OAuthAuthentication extends ParanoidModel<
  InferAttributes<OAuthAuthentication>,
  Partial<InferCreationAttributes<OAuthAuthentication>>
> {
  static eventNamespace = "oauthAuthentications";

  /** The lifetime of an access token in seconds. */
  public static accessTokenLifetime = env.OAUTH_PROVIDER_ACCESS_TOKEN_LIFETIME;

  /** The lifetime of a refresh token in seconds. */
  public static refreshTokenLifetime =
    env.OAUTH_PROVIDER_REFRESH_TOKEN_LIFETIME;

  /** A recognizable prefix for access tokens. */
  public static accessTokenPrefix = "ol_at_";

  /** A recognizable prefix for refresh tokens. */
  public static refreshTokenPrefix = "ol_rt_";

  @Unique
  @Column(DataType.STRING)
  @SkipChangeset
  accessTokenHash: string;

  /** The cached plain text access token. Only available during creation. */
  @Column(DataType.VIRTUAL)
  accessToken: string | null;

  @IsDate
  @Column(DataType.DATE)
  accessTokenExpiresAt: Date;

  @Unique
  @Column(DataType.STRING)
  @SkipChangeset
  refreshTokenHash: string;

  /** The cached plain text refresh token. Only available during creation. */
  @Column(DataType.VIRTUAL)
  refreshToken: string | null;

  @IsDate
  @Column(DataType.DATE)
  refreshTokenExpiresAt: Date;

  /**
   * The ID of the grant that this authentication belongs to. Used for
   * refresh token rotation and revocation of all tokens in a grant.
   */
  @Column(DataType.UUID)
  @SkipChangeset
  grantId: string | null;

  /** A list of scopes that this authentication has access to */
  @IsScope
  @Column(DataType.ARRAY(DataType.STRING))
  scope: string[];

  /**
   * The documents and collections that this authentication is limited to, or
   * null when it can access everything that the user can.
   */
  @Column(DataType.JSONB)
  resourceAccess: ResourceAccessGrant | null;

  @IsDate
  @Column(DataType.DATE)
  @SkipChangeset
  lastActiveAt: Date;

  // associations

  @BelongsTo(() => OAuthClient, "oauthClientId")
  oauthClient: OAuthClient;

  @ForeignKey(() => OAuthClient)
  @Column(DataType.UUID)
  oauthClientId: string;

  @BelongsTo(() => User, "userId")
  user: User;

  @ForeignKey(() => User)
  @Column(DataType.UUID)
  userId: string;

  // methods

  updateActiveAt = async () => {
    const fiveMinutesAgo = subMinutes(new Date(), 5);
    const now = new Date();

    // ensure this is updated only every few minutes otherwise
    // we'll be constantly writing to the DB as API requests happen
    if (!this.lastActiveAt || this.lastActiveAt < fiveMinutesAgo) {
      this.lastActiveAt = now;
    }

    const promises: Promise<unknown>[] = [this.save({ silent: true })];

    // Propagate activity timestamp to the parent OAuth client
    if (
      this.oauthClient &&
      (!this.oauthClient.lastActiveAt ||
        this.oauthClient.lastActiveAt < fiveMinutesAgo)
    ) {
      this.oauthClient.lastActiveAt = now;
      promises.push(this.oauthClient.save({ silent: true }));
    }

    await Promise.all(promises);
  };

  // instance methods

  /**
   * Resolves the resources that this authentication is limited to. Descendants
   * of the granted documents are loaded each time, so that documents nested
   * later are included.
   *
   * @param teamId The team of the user that the authentication belongs to
   * @returns The resolved access, or undefined if access is not limited
   */
  loadResourceAccess = async (teamId: string) => {
    if (!this.resourceAccess) {
      return undefined;
    }

    const { collectionIds, documentIds } = this.resourceAccess;
    if (!documentIds.length) {
      return new ResourceAccess(collectionIds, []);
    }

    // UNION removes duplicates, so nested grants are only walked once.
    const rows = await this.sequelize!.query<{ id: string }>(
      `
      WITH RECURSIVE granted AS (
        SELECT id FROM documents
        WHERE id IN (:documentIds) AND "teamId" = :teamId
        UNION
        SELECT documents.id FROM documents
        INNER JOIN granted ON documents."parentDocumentId" = granted.id
        WHERE documents."teamId" = :teamId
      )
      SELECT id FROM granted
      `,
      {
        replacements: { documentIds, teamId },
        type: QueryTypes.SELECT,
      }
    );

    return new ResourceAccess(
      collectionIds,
      rows.map((row) => row.id)
    );
  };

  /** Checks if the authentication has access to the given path */
  canAccess = (path: string) => {
    // Special case for the revoke endpoint, which is always allowed
    if (path === "/oauth/revoke") {
      return true;
    }

    // MCP endpoint access is allowed if the token has any valid scope.
    // Fine-grained scope enforcement happens at the tool level.
    if (path.startsWith("/mcp")) {
      return this.scope.some((scope) =>
        AuthenticationHelper.isValidScope(scope)
      );
    }

    if (this.resourceAccess && !ResourceAccess.canAccessPath(path)) {
      return false;
    }

    return AuthenticationHelper.canAccess(path, this.scope);
  };

  // static methods

  /**
   * Validates that the input text _could_ be an OAuth token, this does not check
   * that the key actually exists in the database.
   *
   * @param text The text to validate
   * @returns True if likely an OAuth token
   */
  public static match(text: string) {
    return !!text.startsWith(this.accessTokenPrefix);
  }

  /**
   * Validates that the input text _could_ be an OAuth refresh token, this does
   * not check that the key actually exists in the database.
   *
   * @param text The text to validate
   * @returns True if likely an OAuth refresh token
   */
  public static matchRefreshToken(text: string) {
    return !!text.startsWith(this.refreshTokenPrefix);
  }

  /**
   * Finds an OAuthAuthentication by the given access token, including the
   * associated user.
   *
   * @param input The access token to search for
   * @param options The options to pass to the find method
   * @returns The OAuthAuthentication if found
   */
  static findByAccessToken(
    input: string,
    options?:
      | FindOptions<OAuthAuthentication>
      | NonNullFindOptions<OAuthAuthentication>
  ): Promise<OAuthAuthentication | null> {
    return this.findOne({
      where: {
        accessTokenHash: hash(input),
      },
      include: [
        {
          association: "user",
          required: true,
        },
        {
          association: "oauthClient",
          required: true,
        },
      ],
      ...options,
    });
  }

  /**
   * Finds an OAuthAuthentication by the given refresh token, including the
   * associated user.
   *
   * @param input The refresh token to search for
   * @param options The options to pass to the find method
   * @returns The OAuthAuthentication if found
   */
  public static findByRefreshToken(
    input: string,
    options?:
      | FindOptions<OAuthAuthentication>
      | NonNullFindOptions<OAuthAuthentication>
  ) {
    return this.findOne({
      where: {
        refreshTokenHash: hash(input),
      },
      include: [
        {
          association: "user",
          required: true,
        },
        {
          association: "oauthClient",
          required: true,
        },
      ],
      ...options,
    });
  }

  /**
   * Revokes the OAuthAuthentication with the given refresh token. The update is
   * atomic, so concurrent attempts to rotate one refresh token result in a
   * single successful caller.
   *
   * @param input The refresh token to revoke
   * @returns True if this call revoked the authentication
   */
  public static async revokeByRefreshToken(input: string) {
    const count = await this.destroy({
      where: {
        refreshTokenHash: hash(input),
      },
    });

    return count > 0;
  }
}

export default OAuthAuthentication;
