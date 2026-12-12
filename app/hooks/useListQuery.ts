import { reaction } from "mobx";
import { useCallback, useSyncExternalStore } from "react";
import type { FetchPage, FetchPageParams } from "~/stores/base/Store";

/** The load state of a store list query. */
export interface ListQueryState {
  /** Whether the query has succeeded or failed at least once. */
  isSettled: boolean;
  /** Whether a request of the query is in flight. */
  isFetching: boolean;
  /** Whether every page was fetched at least once. */
  isComplete: boolean;
  /** The error of the last failed request, if any. */
  error?: Error;
}

/**
 * Reads the load state of the query that a store fetch function makes for the
 * given params, and re-renders when it changes. Works in components that are
 * not observers. Pagination params are ignored.
 *
 * @param fetch a store fetch function, such as `documents.fetchPopular`.
 * @param params the request parameters.
 * @returns the query state, every flag is false if the query is not tracked.
 */
export function useListQuery(
  fetch: Pick<FetchPage<unknown>, "query"> | undefined,
  params?: FetchPageParams
): ListQueryState {
  const paramsKey = JSON.stringify(params ?? {});

  // Params are compared by value, as callers often pass a new object.
  // oxlint-disable-next-line react-hooks/exhaustive-deps
  const read = useCallback(() => fetch?.query?.(params), [fetch, paramsKey]);

  const snapshot = useCallback(() => {
    const query = read();
    return query
      ? `${query.status}|${query.pending}|${query.isComplete}|${query.error?.message}`
      : "";
  }, [read]);

  const subscribe = useCallback(
    (onChange: () => void) => reaction(snapshot, onChange),
    [snapshot]
  );

  useSyncExternalStore(subscribe, snapshot);

  const query = read();
  return {
    isSettled: !!query?.isSettled,
    isFetching: !!query?.isFetching,
    isComplete: !!query?.isComplete,
    error: query?.error,
  };
}
