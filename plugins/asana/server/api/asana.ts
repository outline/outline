import Router from "@koa/router";
import { addSeconds } from "date-fns";
import { IntegrationService, IntegrationType } from "@shared/types";
import { toError } from "@shared/utils/error";
import { ValidationError } from "@server/errors";
import Logger from "@server/logging/Logger";
import apexAuthRedirect from "@server/middlewares/apexAuthRedirect";
import auth from "@server/middlewares/authentication";
import { transaction } from "@server/middlewares/transaction";
import validate from "@server/middlewares/validate";
import { Integration, IntegrationAuthentication } from "@server/models";
import { authorize } from "@server/policies";
import { sequelize } from "@server/storage/database";
import { LockHelper } from "@server/storage/LockHelper";
import type { Context } from "@server/types";
import { verifyOAuthStateNonce } from "@server/utils/oauth";
import { AsanaOAuthNonceCookie, AsanaUtils } from "../../shared/AsanaUtils";
import { Asana } from "../asana";
import * as T from "./schema";

const router = new Router();

router.get(
  "asana.callback",
  auth({
    optional: true,
  }),
  validate(T.AsanaCallbackSchema),
  apexAuthRedirect<T.AsanaCallbackReq>({
    getTeamId: (ctx) => AsanaUtils.parseState(ctx.input.query.state)?.teamId,
    getRedirectPath: (ctx, team) =>
      AsanaUtils.callbackUrl({
        baseUrl: team.url,
        params: ctx.request.querystring,
      }),
    getErrorPath: () => AsanaUtils.errorUrl("unauthenticated"),
  }),
  transaction(),
  async (ctx: Context<T.AsanaCallbackReq>) => {
    const { code, error, state } = ctx.input.query;
    const { user } = ctx.auth;
    const { transaction } = ctx;

    // Check error after any sub-domain redirection. Otherwise, the user will be redirected to the root domain.
    if (error) {
      ctx.redirect(AsanaUtils.errorUrl(error));
      return;
    }

    const parsedState = AsanaUtils.parseState(state);
    if (!parsedState) {
      throw ValidationError("Invalid state");
    }

    verifyOAuthStateNonce(ctx, AsanaOAuthNonceCookie, parsedState.nonce);
    authorize(user, "createIntegration", user.team);

    try {
      // validation middleware ensures that code is non-null at this point.
      const oauth = await Asana.oauthAccess(code!);
      const workspaces = await Asana.getWorkspaces(oauth.access_token);

      const authentication = await IntegrationAuthentication.create(
        {
          service: IntegrationService.Asana,
          userId: user.id,
          teamId: user.teamId,
          token: oauth.access_token,
          refreshToken: oauth.refresh_token,
          expiresAt: addSeconds(Date.now(), oauth.expires_in),
          scopes: AsanaUtils.oauthScopes,
        },
        { transaction }
      );
      const settings = {
        asana: {
          user: { id: oauth.data.gid, name: oauth.data.name },
          workspaces: workspaces.map((workspace) => ({
            id: workspace.gid,
            name: workspace.name,
          })),
        },
      };

      // Connecting the same Asana user again refreshes its list of workspaces.
      await LockHelper.acquire(
        sequelize,
        `asana:${user.teamId}:${oauth.data.gid}`,
        transaction
      );
      const existing = (await Integration.findOne({
        where: {
          service: IntegrationService.Asana,
          teamId: user.teamId,
          settings: { asana: { user: { id: oauth.data.gid } } },
        },
        transaction,
      })) as Integration<IntegrationType.Embed> | null;

      if (existing) {
        const previousAuthenticationId = existing.authenticationId;
        await existing.update(
          { settings, authenticationId: authentication.id },
          { transaction }
        );
        await IntegrationAuthentication.destroy({
          where: { id: previousAuthenticationId },
          transaction,
        });
      } else {
        await Integration.create<Integration<IntegrationType.Embed>>(
          {
            service: IntegrationService.Asana,
            type: IntegrationType.Embed,
            userId: user.id,
            teamId: user.teamId,
            authenticationId: authentication.id,
            settings,
          },
          { transaction }
        );
      }

      ctx.redirect(AsanaUtils.successUrl());
    } catch (err) {
      Logger.error(
        "Encountered error during Asana OAuth callback",
        toError(err)
      );
      ctx.redirect(AsanaUtils.errorUrl("unknown"));
    }
  }
);

export default router;
