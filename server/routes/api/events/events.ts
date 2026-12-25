import Router from "@koa/router";
import { intersection } from "es-toolkit/compat";
import type { WhereOptions } from "sequelize";
import { Op } from "sequelize";
import { EventHelper } from "@shared/utils/EventHelper";
import { AuthorizationError } from "@server/errors";
import auth from "@server/middlewares/authentication";
import validate from "@server/middlewares/validate";
import { Event, User, Collection, Document } from "@server/models";
import { authorize } from "@server/policies";
import { presentEvent } from "@server/presenters";
import { sequelize } from "@server/storage/database";
import type { Context } from "@server/types";
import pagination, { stableOrder } from "../middlewares/pagination";
import * as T from "./schema";

const router = new Router();

router.post(
  "events.list",
  auth(),
  pagination(),
  validate(T.EventsListSchema),
  async (ctx: Context<T.EventsListReq>) => {
    const { user } = ctx.auth;
    const {
      name,
      events,
      auditLog,
      actorId,
      documentId,
      collectionId,
      sort,
      direction,
    } = ctx.input.body;

    let where: WhereOptions<Event> = {
      teamId: user.teamId,
      actorId: { [Op.ne]: null },
    };

    if (auditLog) {
      authorize(user, "audit", user.team);
      where.name = events
        ? intersection(EventHelper.AUDIT_EVENTS, events)
        : EventHelper.AUDIT_EVENTS;
    } else {
      where.name = events
        ? intersection(EventHelper.ACTIVITY_EVENTS, events)
        : EventHelper.ACTIVITY_EVENTS;
    }

    if (name && (where.name as string[]).includes(name)) {
      where.name = name;
    }

    if (actorId) {
      const actor = await User.findByPk(actorId);
      authorize(user, "readDetails", actor);
      where = { ...where, actorId };
    }

    // Non-admins must specify documentId
    if (!user.isAdmin && !documentId) {
      authorize(user, "listAllEvents", user.team);
    }

    if (user.resourceAccess && !documentId && !collectionId) {
      throw AuthorizationError(
        "Access token does not have access to all events"
      );
    }

    if (documentId) {
      const document = await Document.findByPkWithCtx(ctx, documentId, {
        includeContent: false,
      });
      authorize(user, "read", document);
      where = { ...where, documentId };
    }

    if (collectionId) {
      const collection = await Collection.findByPkWithCtx(ctx, collectionId);
      authorize(user, "read", collection);
      where = { ...where, collectionId };
    }

    const loadedEvents = await sequelize.transaction((transaction) =>
      Event.findAll({
        transaction,
        where,
        order: stableOrder(sort, direction),
        include: [
          {
            model: User,
            as: "actor",
            paranoid: false,
          },
        ],
        offset: ctx.state.pagination.offset,
        limit: ctx.state.pagination.limit,
      })
    );

    ctx.body = {
      pagination: ctx.state.pagination,
      data: loadedEvents.map((event) => presentEvent(event, auditLog)),
    };
  }
);

export default router;
