import { IsOptional } from "class-validator";
import { Environment } from "@server/env";
import { Public } from "@server/utils/decorators/Public";
import environment from "@server/utils/environment";
import { CannotUseWithout } from "@server/utils/validators";

class DiscordPluginEnvironment extends Environment {
  /**
   * Discord OAuth2 client credentials. To enable authentication with Discord.
   */
  @Public
  @IsOptional()
  @CannotUseWithout("DISCORD_CLIENT_ID")
  public DISCORD_CLIENT_ID = this.toOptionalString(
    environment.DISCORD_CLIENT_ID
  );

  @IsOptional()
  @CannotUseWithout("DISCORD_CLIENT_SECRET")
  public DISCORD_CLIENT_SECRET = this.toOptionalString(
    environment.DISCORD_CLIENT_SECRET
  );

  @IsOptional()
  @CannotUseWithout("DISCORD_CLIENT_SECRET")
  public DISCORD_SERVER_ID = this.toOptionalString(
    environment.DISCORD_SERVER_ID
  );

  @CannotUseWithout("DISCORD_SERVER_ID")
  @IsOptional()
  public DISCORD_SERVER_ROLES = this.toOptionalCommaList(
    environment.DISCORD_SERVER_ROLES
  );

  /**
   * The public key of the Discord application, used to verify interactions.
   * Enables the /outline command and channel notifications.
   */
  @Public
  @IsOptional()
  @CannotUseWithout("DISCORD_CLIENT_SECRET")
  public DISCORD_PUBLIC_KEY = this.toOptionalString(
    environment.DISCORD_PUBLIC_KEY
  );

  /**
   * The bot token of the Discord application, used to read the names of
   * channels that notifications are posted to.
   */
  @IsOptional()
  @CannotUseWithout("DISCORD_PUBLIC_KEY")
  public DISCORD_BOT_TOKEN = this.toOptionalString(
    environment.DISCORD_BOT_TOKEN
  );
}

export default new DiscordPluginEnvironment();
