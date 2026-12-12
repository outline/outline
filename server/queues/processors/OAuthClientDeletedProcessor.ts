import { OAuthAuthentication } from "@server/models";
import type { Context, Event as TEvent, OAuthClientEvent } from "@server/types";
import BaseProcessor from "./BaseProcessor";

export default class OAuthClientDeletedProcessor extends BaseProcessor {
  static applicableEvents: TEvent["name"][] = ["oauthClients.delete"];

  async perform(ctx: Context, event: OAuthClientEvent) {
    await OAuthAuthentication.destroy({
      where: {
        oauthClientId: event.modelId,
      },
    });
  }
}
