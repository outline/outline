import { Op, Sequelize, type Utils, type WhereOptions } from "sequelize";
import type {
  ComparisonOperator,
  Filter,
  FilterCondition,
  FilterGroup,
} from "@shared/helpers/FilterHelper";
import {
  createFilterSchema,
  DURATION_BY_DATE_FILTER,
  RANGE_OPERATORS,
  statusToFilter,
} from "@shared/helpers/FilterHelper";
import type { DateFilter, StatusFilter } from "@shared/types";
import { NotificationEventType, UserRole } from "@shared/types";
import { Collection } from "@server/models";
import type User from "@server/models/User";
import { authorize } from "@server/policies";
import isUUID from "validator/lib/isUUID";
import { isISO8601Duration } from "@server/validation";

const operatorMap: Record<
  ComparisonOperator,
  symbol | { op: symbol; transform?: (value: unknown) => unknown }
> = {
  eq: Op.eq,
  neq: Op.ne,
  lt: Op.lt,
  lte: Op.lte,
  gt: Op.gt,
  gte: Op.gte,
  contains: Op.iLike,
  startsWith: Op.iLike,
  endsWith: Op.iLike,
  containsStrict: Op.like,
  startsWithStrict: Op.like,
  endsWithStrict: Op.like,
  in: Op.in,
  notIn: Op.notIn,
  isNull: Op.is,
  isNotNull: Op.not,
};

/** Escape a value for safe use inside a SQL LIKE / iLike pattern. */
function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (c) => `\\${c}`);
}

// Only date fields support ISO 8601 duration values — converting durations on
// other fields (e.g. `title gte "P1D"`) would compare a text column against a
// timestamp and error at the database. Follows the codebase-wide naming
// convention for timestamp columns (`*At`, `*Date`).
const DATE_FIELD_RE = /(At|Date)$/;

/**
 * Convert an ISO 8601 duration into a Sequelize literal expressing
 * `now() ± interval '<duration>'`. A leading `-` flips the sign, allowing
 * relative-past durations (`-P7D` → `now() - 7 days`) and relative-future
 * durations (`P7D` → `now() + 7 days`).
 *
 * @param duration an ISO 8601 duration, optionally signed with a leading `-`.
 * @returns a Sequelize literal that resolves to `now() ± interval '<duration>'`.
 * @throws if the input is not a valid ISO 8601 duration.
 */
export function dateFromDuration(duration: string): Utils.Literal {
  if (!isISO8601Duration(duration)) {
    throw new Error(`Invalid ISO 8601 duration: ${duration}`);
  }
  const negative = duration.startsWith("-");
  const magnitude = negative ? duration.slice(1) : duration;
  const op = negative ? "-" : "+";
  return Sequelize.literal(`now() ${op} interval '${magnitude}'`);
}

function isGroup<F extends string>(
  filter: Filter<F>
): filter is FilterGroup<F> {
  return "filters" in filter;
}

function ownedByWhere(
  userIds: string[],
  teamId: string | undefined
): Record<string, unknown> {
  if (!teamId) {
    throw new Error("`ownerIds` filter requires a teamId");
  }
  if (!userIds.every((id) => isUUID(id))) {
    throw new Error("`ownerIds` values must be UUIDs");
  }
  const ids = userIds.map((id) => `'${id}'`).join(",");

  return {
    [Op.or]: [
      { ownerIds: { [Op.overlap]: userIds } },
      {
        collectionId: {
          [Op.in]: Sequelize.literal(
            `(SELECT "id" FROM "collections" WHERE "teamId" = '${teamId}' AND "ownerIds" && ARRAY[${ids}]::uuid[])`
          ),
        },
      },
    ],
  };
}

function leafToWhere(
  condition: FilterCondition,
  teamId?: string
): Record<string, unknown> {
  const { field, operator, value } = condition;

  // `userId` is the public-API name for the denormalized collaboratorIds array
  // column on Document. Semantics: "documents this user collaborated on".
  if (field === "userId") {
    if (operator === "eq" && value !== undefined) {
      return { collaboratorIds: { [Op.contains]: [String(value)] } };
    }
    if (operator === "in" && Array.isArray(value)) {
      // `in` means "any of" — a document matches if it shares any collaborator
      // with the list, so use array overlap (&&) rather than contains (@>),
      // which would require every listed user to be a collaborator.
      return { collaboratorIds: { [Op.overlap]: value.map(String) } };
    }
    throw new Error("`userId` only supports `eq` or `in` operators");
  }

  // `ownerIds` matches documents owned by any of the given users, directly or
  // through the collection that contains them.
  if (field === "ownerIds") {
    if (operator === "eq" && value !== undefined) {
      return ownedByWhere([String(value)], teamId);
    }
    if (operator === "in" && Array.isArray(value)) {
      return ownedByWhere(value.map(String), teamId);
    }
    throw new Error("`ownerIds` only supports `eq` or `in` operators");
  }

  switch (operator) {
    case "isNull":
      return { [field]: { [Op.is]: null } };
    case "isNotNull":
      return { [field]: { [Op.not]: null } };
    case "contains":
      return { [field]: { [Op.iLike]: `%${escapeLike(String(value))}%` } };
    case "startsWith":
      return { [field]: { [Op.iLike]: `${escapeLike(String(value))}%` } };
    case "endsWith":
      return { [field]: { [Op.iLike]: `%${escapeLike(String(value))}` } };
    case "containsStrict":
      return { [field]: { [Op.like]: `%${escapeLike(String(value))}%` } };
    case "startsWithStrict":
      return { [field]: { [Op.like]: `${escapeLike(String(value))}%` } };
    case "endsWithStrict":
      return { [field]: { [Op.like]: `%${escapeLike(String(value))}` } };
    default: {
      const op = operatorMap[operator];
      if (typeof op !== "symbol") {
        throw new Error(`Unhandled filter operator: ${operator}`);
      }
      const resolved =
        DATE_FIELD_RE.test(field) &&
        RANGE_OPERATORS.has(operator) &&
        typeof value === "string" &&
        isISO8601Duration(value)
          ? dateFromDuration(value)
          : value;
      return { [field]: { [op]: resolved } };
    }
  }
}

/**
 * Combine a list of filter expressions into a single tree, ANDing top-level entries.
 *
 * The wire-level API accepts `filters: Filter[]` with an implicit AND between
 * entries; internal helpers operate on a single Filter tree. This bridges the two.
 *
 * @param filters the list of filter expressions, or undefined.
 * @returns the equivalent single filter, or undefined if the list is empty/missing.
 */
export function combineFilters(
  filters: Filter[] | undefined
): Filter | undefined {
  if (!filters || filters.length === 0) {
    return undefined;
  }
  if (filters.length === 1) {
    return filters[0];
  }
  return { operator: "AND", filters };
}

/**
 * Convert a filter DSL expression into a Sequelize WhereOptions clause.
 *
 * @param filter the filter expression to convert.
 * @param teamId the team that the query is scoped to, required for `ownerIds`.
 * @returns a Sequelize-compatible where clause.
 */
export function buildWhere<M extends object = object>(
  filter: Filter,
  teamId?: string
): WhereOptions<M> {
  if (isGroup(filter)) {
    const subWheres = filter.filters.map((f) => buildWhere<M>(f, teamId));
    const op = filter.operator === "AND" ? Op.and : Op.or;
    return { [op]: subWheres } as WhereOptions<M>;
  }
  return leafToWhere(filter, teamId) as WhereOptions<M>;
}

/**
 * Recursively check whether a filter references a particular field anywhere in its tree.
 *
 * @param filter the filter to inspect.
 * @param field the field name to look for.
 * @returns true if the field appears in any leaf condition.
 */
export function hasFieldInFilter(filter: Filter, field: string): boolean {
  if (isGroup(filter)) {
    return filter.filters.some((f) => hasFieldInFilter(f, field));
  }
  return filter.field === field;
}

/**
 * Collect all values referenced by `eq` and `in` leaves for a given field.
 *
 * @param filter the filter to inspect.
 * @param field the field name to extract values for.
 * @returns the union of values across matching leaves; empty if none.
 */
export function collectEqValues(filter: Filter, field: string): string[] {
  const out: string[] = [];
  const walk = (f: Filter) => {
    if (isGroup(f)) {
      f.filters.forEach(walk);
      return;
    }
    if (f.field !== field) {
      return;
    }
    if (f.operator === "eq" && f.value !== undefined) {
      out.push(String(f.value));
    } else if (f.operator === "in" && Array.isArray(f.value)) {
      out.push(...f.value.map(String));
    }
  };
  walk(filter);
  return out;
}

/**
 * Extract a single top-level eq value for a given field, if present.
 *
 * Only matches when the filter root is either a leaf condition or an AND group
 * containing exactly one matching leaf — used for handling parameters whose
 * semantics only make sense as a single value (e.g. parentDocumentId membership
 * escape, sort=index special case).
 *
 * @param filter the filter to inspect.
 * @param field the field name to extract.
 * @returns the single eq value, or undefined if not unambiguously present.
 */
export function extractTopLevelEqValue(
  filter: Filter,
  field: string
): string | undefined {
  const leaves: FilterCondition[] = isGroup(filter)
    ? filter.operator === "AND"
      ? filter.filters.filter(
          (f): f is FilterCondition => !isGroup(f) && f.field === field
        )
      : []
    : filter.field === field
      ? [filter]
      : [];

  if (leaves.length !== 1) {
    return undefined;
  }
  const leaf = leaves[0];
  if (leaf.operator !== "eq" || leaf.value === undefined) {
    return undefined;
  }
  return String(leaf.value);
}

/**
 * Rename leaf field names according to a mapping.
 *
 * Used to bridge the public API field naming (e.g. `userId`) to the underlying
 * Sequelize column name (e.g. `createdById`) without exposing the column name
 * in the API.
 *
 * @param filter the filter to transform.
 * @param mapping map of source field name to target column name.
 * @returns a new filter with mapped field names; structure preserved.
 */
export function mapFilterFields(
  filter: Filter,
  mapping: Record<string, string>
): Filter {
  if (isGroup(filter)) {
    return {
      operator: filter.operator,
      filters: filter.filters.map((f) => mapFilterFields(f, mapping)),
    };
  }
  const mapped = mapping[filter.field];
  return mapped ? { ...filter, field: mapped } : filter;
}

function searchLeafToWhere(
  condition: FilterCondition,
  teamId?: string
): Record<string, unknown> {
  // documentId must be expanded to descendant ids by the route handler
  // before reaching here — the expansion is async and authorization-
  // sensitive.
  if (condition.field === "documentId") {
    throw new Error(
      "documentId leaves must be expanded to `id` leaves before buildSearchWhere"
    );
  }
  return leafToWhere(condition, teamId);
}

/**
 * Convert a filter expression into a Sequelize WHERE clause for full-text
 * search. Mirrors `buildWhere` apart from one field-specific guard:
 *
 *   - `documentId` leaves must be expanded to `id` leaves by the route
 *     handler before reaching this function — `expandDocumentIdInFilter`
 *     handles that.
 *
 * @param filter the filter expression.
 * @param teamId the team that the query is scoped to, required for `ownerIds`.
 * @returns a Sequelize WHERE clause.
 * @throws if the filter references documentId (unexpanded).
 */
export function buildSearchWhere<M extends object = object>(
  filter: Filter,
  teamId?: string
): WhereOptions<M> {
  if (isGroup(filter)) {
    const subWheres = filter.filters.map((f) => buildSearchWhere<M>(f, teamId));
    const op = filter.operator === "AND" ? Op.and : Op.or;
    return { [op]: subWheres } as WhereOptions<M>;
  }
  return searchLeafToWhere(filter, teamId) as WhereOptions<M>;
}

interface LegacyParams {
  userId?: string;
  collectionId?: string;
  parentDocumentId?: string | null;
  documentId?: string;
  dateFilter?: DateFilter;
  statusFilter?: StatusFilter[];
}

/**
 * Translate deprecated top-level params into an equivalent filter expression.
 * Callers pass only the subset of params their route accepts; each one becomes
 * a leaf (or sub-tree, for `statusFilter`), and all entries are ANDed together.
 *
 * Notable shapes:
 *   - `parentDocumentId === null` → `isNull` leaf (matches root-level docs).
 *   - `dateFilter` → `updatedAt gte` with an ISO 8601 duration literal.
 *   - `statusFilter` with multiple entries → OR of status shapes.
 *
 * @param legacy the deprecated top-level params.
 * @returns the equivalent filter, or undefined if none were set.
 */
export function legacyParamsToFilter(legacy: LegacyParams): Filter | undefined {
  const leaves: Filter[] = [];

  if (legacy.userId) {
    leaves.push({ field: "userId", operator: "eq", value: legacy.userId });
  }
  if (legacy.collectionId) {
    leaves.push({
      field: "collectionId",
      operator: "eq",
      value: legacy.collectionId,
    });
  }
  if (legacy.parentDocumentId === null) {
    leaves.push({ field: "parentDocumentId", operator: "isNull" });
  } else if (legacy.parentDocumentId) {
    leaves.push({
      field: "parentDocumentId",
      operator: "eq",
      value: legacy.parentDocumentId,
    });
  }
  if (legacy.documentId) {
    leaves.push({
      field: "documentId",
      operator: "eq",
      value: legacy.documentId,
    });
  }
  if (legacy.dateFilter) {
    leaves.push({
      field: "updatedAt",
      operator: "gte",
      value: DURATION_BY_DATE_FILTER[legacy.dateFilter],
    });
  }
  if (legacy.statusFilter && legacy.statusFilter.length > 0) {
    const statusShapes = legacy.statusFilter.map(statusToFilter);
    leaves.push(
      statusShapes.length === 1
        ? statusShapes[0]
        : { operator: "OR", filters: statusShapes }
    );
  }

  return combineFilters(leaves);
}

/**
 * Replace `documentId` leaves in a filter with `id in [...]` leaves using ids
 * pre-resolved by the route handler (typically each document plus its
 * descendant ids). `eq` leaves map to their document's expansion; `in` leaves
 * map to the union of their documents' expansions. A document missing from the
 * map falls back to its own id, which matches at most the document itself.
 *
 * @param filter the filter to transform.
 * @param expandedIds map of documentId to its resolved id list.
 * @returns a new filter with the substitution applied.
 */
export function expandDocumentIdInFilter(
  filter: Filter,
  expandedIds: Map<string, string[]>
): Filter {
  if (isGroup(filter)) {
    return {
      operator: filter.operator,
      filters: filter.filters.map((f) =>
        expandDocumentIdInFilter(f, expandedIds)
      ),
    };
  }
  if (filter.field !== "documentId") {
    return filter;
  }
  // `eq` is the single-id case of `in`; both map to the deduped union of each
  // document's pre-resolved expansion (falling back to the raw id).
  let ids: string[] | undefined;
  if (filter.operator === "eq" && filter.value !== undefined) {
    ids = [String(filter.value)];
  } else if (filter.operator === "in" && Array.isArray(filter.value)) {
    ids = filter.value.map(String);
  }
  if (!ids) {
    return filter;
  }
  return {
    field: "id",
    operator: "in",
    value: Array.from(
      new Set(ids.flatMap((id) => expandedIds.get(id) ?? [id]))
    ),
  };
}

/**
 * Re-run authorization for any auth-bearing fields referenced inside a filter.
 *
 * Currently authorizes each `collectionId` value referenced via `eq` or `in`,
 * mirroring the authorize() call the legacy top-level `collectionId` param would
 * have triggered. Throws if any referenced collection is not readable.
 *
 * @param user the current user.
 * @param filter the filter to authorize.
 * @param options collections already loaded for the user, used instead of
 * fetching them again.
 * @throws if the user lacks read access to any referenced collection.
 */
export async function authorizeFilterFields(
  user: User,
  filter: Filter,
  options: { collections?: Collection[] } = {}
): Promise<void> {
  const collectionIds = collectEqValues(filter, "collectionId");
  if (collectionIds.length === 0) {
    return;
  }

  const loaded = options.collections ?? [];
  const loadedIds = new Set(loaded.map((collection) => collection.id));
  const fetched = await Promise.all(
    Array.from(new Set(collectionIds))
      .filter((id) => !loadedIds.has(id))
      .map((id) => Collection.findByPk(id, { userId: user.id }))
  );

  for (const collection of [...loaded, ...fetched]) {
    authorize(user, "readDocument", collection);
  }
}

/**
 * Columns of User that a filter expression may reference. `role` is an enum
 * column, so both its operators and its values are constrained – a pattern
 * match or an unknown role would error at the database.
 */
export const UserFilterFields = {
  id: { kind: "uuid", operators: ["eq", "neq", "in", "notIn"] },
  name: "string",
  email: "string",
  role: {
    kind: "string",
    operators: ["eq", "neq", "in", "notIn"],
    values: Object.values(UserRole),
  },
  createdAt: "date",
  updatedAt: "date",
  lastActiveAt: "date",
  suspendedAt: "date",
} as const;

/** Wire-level schema for the `filters` parameter of the user listing surfaces. */
export const UsersFilterListSchema =
  createFilterSchema(UserFilterFields).FilterListSchema;

/** Fields that notification listing surfaces accept in their filter DSL. */
export const NotificationFilterFields = {
  event: {
    kind: "string",
    operators: ["eq", "neq", "in", "notIn"],
    values: Object.values(NotificationEventType),
  },
  actorId: { kind: "uuid", operators: ["eq", "neq", "in", "notIn"] },
  documentId: { kind: "uuid", operators: ["eq", "neq", "in", "notIn"] },
  collectionId: { kind: "uuid", operators: ["eq", "neq", "in", "notIn"] },
  createdAt: "date",
  viewedAt: "date",
  archivedAt: "date",
} as const;

/** Wire-level schema for the `filters` parameter of notification listings. */
export const NotificationsFilterListSchema = createFilterSchema(
  NotificationFilterFields
).FilterListSchema;

/** Deprecated `filter` values accepted by users.list. */
export const UserStatusFilters = [
  "invited",
  "viewers",
  "admins",
  "members",
  "active",
  "all",
  "suspended",
] as const;

export type UserStatusFilter = (typeof UserStatusFilters)[number];

/** Statuses that are shorthand for a role, superseded by the `role` param. */
const ROLE_BY_USER_STATUS: Partial<Record<UserStatusFilter, UserRole>> = {
  viewers: UserRole.Viewer,
  admins: UserRole.Admin,
  members: UserRole.Member,
};

interface LegacyUserParams {
  ids?: string[];
  emails?: string[];
  role?: UserRole;
  status?: UserStatusFilter;
  /** Whether the actor is allowed to see suspended users at all. */
  isAdmin: boolean;
}

function userStatusToFilter(
  status: UserStatusFilter,
  isAdmin: boolean
): Filter | undefined {
  const role = ROLE_BY_USER_STATUS[status];
  if (role) {
    return { field: "role", operator: "eq", value: role };
  }

  switch (status) {
    case "invited":
      return { field: "lastActiveAt", operator: "isNull" };
    case "active":
      return {
        operator: "AND",
        filters: [
          { field: "lastActiveAt", operator: "isNotNull" },
          { field: "suspendedAt", operator: "isNull" },
        ],
      };
    case "suspended":
      // Suspended users are invisible to everyone but admins, for whom the
      // status is a no-op rather than an empty result.
      return isAdmin
        ? { field: "suspendedAt", operator: "isNotNull" }
        : undefined;
    default:
      // "all" applies no constraint of its own.
      return undefined;
  }
}

/**
 * Translate the deprecated top-level params of users.list into an equivalent
 * filter expression, ANDing each one together.
 *
 * @param legacy the deprecated top-level params, plus whether the actor is an admin.
 * @returns the equivalent filter, or undefined if none were set.
 */
export function legacyUserParamsToFilter(
  legacy: LegacyUserParams
): Filter | undefined {
  const leaves: Filter[] = [];

  if (legacy.ids?.length) {
    leaves.push({ field: "id", operator: "in", value: legacy.ids });
  }
  if (legacy.emails?.length) {
    leaves.push({ field: "email", operator: "in", value: legacy.emails });
  }
  if (legacy.role) {
    leaves.push({ field: "role", operator: "eq", value: legacy.role });
  }

  // An explicit `role` supersedes the role-style statuses, matching the
  // precedence these params have always had.
  const status =
    legacy.status && !(legacy.role && ROLE_BY_USER_STATUS[legacy.status])
      ? userStatusToFilter(legacy.status, legacy.isAdmin)
      : undefined;
  if (status) {
    leaves.push(status);
  }

  return combineFilters(leaves);
}
