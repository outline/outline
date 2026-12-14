import { isPlainObject } from "es-toolkit";
import { action, makeObservable, observable } from "mobx";
import { Pagination } from "@shared/constants";
import { toError } from "@shared/utils/error";
import { KeyedCoalescedFetch } from "~/models/base/CoalescedFetch";
import type { FetchPageParams } from "./Store";

export enum QueryStatus {
  /** No request of the query has succeeded or failed yet. */
  Loading = "loading",
  /** At least one request succeeded, the result may be refreshing. */
  Loaded = "loaded",
  /** The query failed before any request succeeded. */
  Error = "error",
}

/** The IDs returned by one request of a query. */
export interface QueryPage {
  /** IDs of the returned models, in server order. */
  ids: string[];
  /** The total count reported by the server, if any. */
  total?: number;
}

/**
 * The state of one query, identified by its endpoint and params, shared by
 * every component that reads it.
 */
export class Query {
  @observable
  status = QueryStatus.Loading;

  /** Whether every page was fetched at least once. */
  @observable
  isComplete = false;

  @observable.ref
  error?: Error = undefined;

  /** The number of requests in flight. */
  @observable
  pending = 0;

  /** Whether the last page was seen, set even while other pages are pending. */
  hasEnd = false;

  /** Offsets of pages whose last request failed. */
  failedOffsets = new Set<number>();

  constructor() {
    makeObservable(this);
  }

  /** Whether a request of the query is in flight. */
  get isFetching(): boolean {
    return this.pending > 0;
  }

  /** Whether the query has succeeded or failed at least once. */
  get isSettled(): boolean {
    return this.status !== QueryStatus.Loading;
  }
}

/**
 * Tracks the load state of each request made by a store, keyed
 * by endpoint and params without pagination, and merges concurrent requests
 * for the same key.
 */
export class Queries {
  constructor() {
    makeObservable(this);
  }

  /**
   * Builds the key of a query. Object keys are sorted so equal params give
   * equal keys, and pagination params are left out.
   *
   * @param endpoint the API endpoint.
   * @param params the request parameters.
   * @returns the key.
   */
  static key(endpoint: string, params: FetchPageParams = {}): string {
    const { offset: _offset, limit: _limit, ...rest } = params;
    return Queries.requestKey(endpoint, rest);
  }

  /**
   * Builds a key for one request, including the page offset and size.
   *
   * @param endpoint the API endpoint.
   * @param params the request parameters.
   * @returns the key for requests that can share a response.
   */
  static requestKey(endpoint: string, params: FetchPageParams): string {
    return `${endpoint}:${JSON.stringify(params, (_key, value) =>
      isPlainObject(value)
        ? Object.fromEntries(
            Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1))
          )
        : value
    )}`;
  }

  /**
   * Gets the state of a query. Observers re-render only when this key changes.
   *
   * @param endpoint the API endpoint.
   * @param params the request parameters.
   * @returns the query state, in the loading state if it was never requested.
   */
  get(endpoint: string, params?: FetchPageParams): Query {
    return this.queries.get(Queries.key(endpoint, params)) ?? unrequested;
  }

  /**
   * Runs a request of a query and records its state, or joins the request for
   * the same key and offset that is in flight.
   *
   * @param endpoint the API endpoint.
   * @param params the request parameters.
   * @param fetch the function that performs the request and returns the IDs.
   * @param force whether the result must start after this call.
   * @returns a promise that resolves with the IDs of the request.
   */
  run(
    endpoint: string,
    params: FetchPageParams | undefined,
    fetch: () => Promise<QueryPage>,
    force = false
  ): Promise<QueryPage> {
    const key = `${Queries.key(endpoint, params)}#${params?.offset ?? 0}`;

    return this.requests.run(
      key,
      async () => {
        const query = this.start(endpoint, params);
        try {
          const page = await fetch();
          this.resolve(query, params, page);
          return page;
        } catch (err) {
          this.reject(query, params, toError(err));
          throw err;
        }
      },
      force
    );
  }

  /**
   * Records that a request of a query started.
   *
   * @param endpoint the API endpoint.
   * @param params the request parameters.
   * @returns the query to pass to `resolve` or `reject` when the request ends.
   */
  @action
  start(endpoint: string, params?: FetchPageParams): Query {
    const key = Queries.key(endpoint, params);
    let query = this.queries.get(key);
    if (!query) {
      query = new Query();
      this.queries.set(key, query);
    }
    query.pending++;
    return query;
  }

  /**
   * Records the IDs returned by a request of a query.
   *
   * @param query the query returned by `start`.
   * @param params the request parameters.
   * @param page the returned IDs and total.
   */
  @action
  resolve(
    query: Query,
    params: FetchPageParams | undefined,
    { ids, total }: QueryPage
  ): void {
    const offset = params?.offset ?? 0;
    const limit = params?.limit ?? Pagination.defaultLimit;
    query.pending--;
    query.status = QueryStatus.Loaded;
    query.failedOffsets.delete(offset);
    if (query.failedOffsets.size === 0) {
      query.error = undefined;
    }

    if (
      ids.length < limit ||
      (total !== undefined && offset + ids.length >= total)
    ) {
      query.hasEnd = true;
    }
    if (query.hasEnd && query.pending === 0 && query.failedOffsets.size === 0) {
      query.isComplete = true;
    }
  }

  /**
   * Records a failed request of a query.
   *
   * @param query the query returned by `start`.
   * @param params the request parameters.
   * @param error the error.
   */
  @action
  reject(
    query: Query,
    params: FetchPageParams | undefined,
    error: Error
  ): void {
    query.pending--;
    query.failedOffsets.add(params?.offset ?? 0);
    query.error = error;
    if (query.status === QueryStatus.Loading) {
      query.status = QueryStatus.Error;
    }
  }

  /**
   * Removes the state of a query that has no request in flight, for queries
   * whose result the store already holds.
   *
   * @param endpoint the API endpoint.
   * @param params the request parameters.
   */
  @action
  prune(endpoint: string, params?: FetchPageParams): void {
    const key = Queries.key(endpoint, params);
    if (!this.queries.get(key)?.isFetching) {
      this.queries.delete(key);
    }
  }

  /**
   * Removes the state of every query, for example on logout. Requests in
   * flight are no longer joined, and only update their removed query.
   */
  @action
  clear(): void {
    this.queries.clear();
    this.requests = new KeyedCoalescedFetch<QueryPage>();
  }

  // shortcut: one entry per distinct list params for the session, add LRU eviction if typed queries grow it.
  private queries = observable.map<string, Query>({}, { deep: false });

  private requests = new KeyedCoalescedFetch<QueryPage>();
}

/** The state read for a query that was never requested, never written to. */
const unrequested = new Query();
