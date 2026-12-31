import querystring from "node:querystring";
import type { Next } from "koa";
import type { OrderItem } from "sequelize";
import { Pagination } from "@shared/constants";
import { InvalidRequestError } from "@server/errors";
import type { AppContext, Pagination as PaginationType } from "@server/types";
import { RequestHelper } from "@server/utils/RequestHelper";

/**
 * Execute a paginated query, skipping the COUNT query for client requests by
 * fetching one extra row to determine if a next page exists.
 *
 * For client requests (identified by x-client-version header), the find
 * function receives `limit + 1` so it can detect the presence of a next page
 * without a separate COUNT query. For non-client requests, find and count run
 * in parallel and the exact total is returned.
 *
 * Omit the count function where counting is too expensive. All requests then
 * fetch the extra row, and the total only indicates if a next page exists.
 *
 * @param ctx - the Koa application context.
 * @param find - function that fetches rows given offset and limit.
 * @param count - function that returns the total count. Only called for non-client requests,
 * omit to never count.
 * @returns the rows for the current page and pagination metadata with total.
 */
export async function paginateQuery<T>(
  ctx: AppContext,
  find: (opts: { offset: number; limit: number }) => Promise<T[]>,
  count?: () => Promise<number>
): Promise<{
  results: T[];
  pagination: PaginationType & { total: number };
}> {
  const { offset, limit } = ctx.state.pagination;

  const isClientRequest = !!ctx.headers["x-client-version"];

  if (isClientRequest || !count) {
    const results = await find({ offset, limit: limit + 1 });
    const hasNextPage = results.length > limit;

    if (hasNextPage) {
      results.pop();
    }

    return {
      results,
      pagination: {
        ...ctx.state.pagination,
        total: hasNextPage ? offset + limit + 1 : offset + results.length,
      },
    };
  }

  const [results, total] = await Promise.all([
    find({ offset, limit }),
    count(),
  ]);

  return {
    results,
    pagination: { ...ctx.state.pagination, total },
  };
}

/**
 * Build an order clause for offset pagination that sorts by the given
 * attribute, then by primary key, so that rows which tie keep a stable order
 * across pages.
 *
 * @param sort - the attribute to sort by.
 * @param direction - the sort direction.
 * @returns the order clause.
 */
export function stableOrder(sort: string, direction: string): OrderItem[] {
  return [
    [sort, direction],
    ["id", direction],
  ];
}

/**
 * Middleware that parses and validates the limit and offset parameters of a
 * request and stores them in ctx.state.pagination.
 *
 * @param options - optional settings for the middleware.
 * @param options.defaultLimit - limit to use when the request does not set one.
 * @returns the Koa middleware.
 */
export default function pagination({
  defaultLimit = Pagination.defaultLimit,
}: { defaultLimit?: number } = {}) {
  return async function paginationMiddleware(ctx: AppContext, next: Next) {
    const opts = {
      defaultLimit,
      defaultOffset: Pagination.defaultOffset,
      maxLimit: Pagination.maxLimit,
    };
    const query = ctx.request.query;
    const body = RequestHelper.getBodyObject(ctx.request);
    const rawLimit = query.limit || body.limit;
    const rawOffset = query.offset || body.offset;

    if (rawLimit && isNaN(Number(rawLimit))) {
      throw InvalidRequestError(`Pagination limit must be a valid number`);
    }

    if (rawOffset && isNaN(Number(rawOffset))) {
      throw InvalidRequestError(`Pagination offset must be a valid number`);
    }

    const limit = rawLimit ? parseInteger(rawLimit) : opts.defaultLimit;
    const offset = rawOffset ? parseInteger(rawOffset) : opts.defaultOffset;

    if (isNaN(limit)) {
      throw InvalidRequestError(`Pagination limit must be a valid number`);
    }

    if (isNaN(offset)) {
      throw InvalidRequestError(`Pagination offset must be a valid number`);
    }

    if (limit > opts.maxLimit) {
      throw InvalidRequestError(
        `Pagination limit is too large (max ${opts.maxLimit})`
      );
    }

    if (limit <= 0) {
      throw InvalidRequestError(`Pagination limit must be greater than 0`);
    }

    if (offset < 0) {
      throw InvalidRequestError(
        `Pagination offset must be greater than or equal to 0`
      );
    }

    query.limit = String(limit);
    query.offset = String(limit + offset);

    ctx.state.pagination = {
      limit,
      offset,
      nextPath: `/api${ctx.request.path}?${querystring.stringify(query)}`,
    };

    return next();
  };
}

const parseInteger = (value: unknown) =>
  typeof value === "string" || typeof value === "number"
    ? parseInt(String(value), 10)
    : NaN;
