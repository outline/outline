import env from "@shared/env";

/** The OAuth scopes requested for each kind of Discord install. */
export const DiscordScopes = {
  linkedAccount: ["identify"],
  command: ["identify", "applications.commands", "bot"],
  post: ["identify", "webhook.incoming"],
};

export class DiscordUtils {
  private static authBaseUrl = "https://discord.com/oauth2/authorize";

  /**
   * Returns the Discord OAuth authorization URL for a chat install.
   *
   * @param state the OAuth state.
   * @param scopes the scopes to request.
   * @param redirectUri the URL that Discord redirects to.
   * @returns the authorization URL.
   */
  static authUrl(state: string, scopes: string[], redirectUri: string): string {
    const params = new URLSearchParams({
      client_id: env.DISCORD_CLIENT_ID,
      response_type: "code",
      scope: scopes.join(" "),
      redirect_uri: redirectUri,
      state,
    });

    // The bot is added to the server without permissions.
    if (scopes.includes("bot")) {
      params.set("permissions", "0");
      params.set("integration_type", "0");
    }

    return `${DiscordUtils.authBaseUrl}?${params.toString()}`;
  }
}
