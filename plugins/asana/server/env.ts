import { IsOptional } from "class-validator";
import { Environment } from "@server/env";
import { Public } from "@server/utils/decorators/Public";
import environment from "@server/utils/environment";
import { CannotUseWithout } from "@server/utils/validators";

class AsanaPluginEnvironment extends Environment {
  /**
   * Asana OAuth2 app client id. To enable integration with Asana.
   */
  @Public
  @IsOptional()
  public ASANA_CLIENT_ID = this.toOptionalString(environment.ASANA_CLIENT_ID);

  /**
   * Asana OAuth2 app client secret. To enable integration with Asana.
   */
  @IsOptional()
  @CannotUseWithout("ASANA_CLIENT_ID")
  public ASANA_CLIENT_SECRET = this.toOptionalString(
    environment.ASANA_CLIENT_SECRET
  );
}

export default new AsanaPluginEnvironment();
