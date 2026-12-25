import { action, observable } from "mobx";
import type { ResourceAccessGrant } from "@shared/types";
import { client } from "~/utils/ApiClient";
import User from "../User";
import Field from "../decorators/Field";
import Relation from "../decorators/Relation";
import type OAuthClient from "./OAuthClient";
import Model from "../base/Model";

class OAuthAuthentication extends Model {
  static modelName = "OAuthAuthentication";

  constructor(fields: Record<string, unknown>, store: Model["store"]) {
    super(fields, store);
    this.initialize(fields);
  }

  /** A list of scopes that this authentication has access to */
  @Field
  @observable
  scope: string[];

  /** The documents and collections that access is limited to, if any. */
  @observable
  resourceAccess: ResourceAccessGrant | null;

  @Relation(() => User)
  user: User;

  userId: string;

  oauthClient: Pick<OAuthClient, "id" | "name" | "clientId" | "avatarUrl">;

  oauthClientId: string;

  lastActiveAt: string;

  @action
  public async deleteAll() {
    await client.post(`/${this.store.apiEndpoint}.delete`, {
      oauthClientId: this.oauthClientId,
      scope: this.scope,
      resourceAccess: this.resourceAccess ? { ...this.resourceAccess } : null,
    });

    return this.store.remove(this.id);
  }
}

export default OAuthAuthentication;
