import { isPlainObject, uniq } from "es-toolkit";
import { action, computed, makeObservable, observable } from "mobx";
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
 * every component that reads it. A list query has one page per offset, a
 * query for a single model has one page with one ID.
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

  /** Fetched IDs keyed by page offset, so pages that resolve out of order stay ordered. */
  pages = observable.map<number, string[]>({}, { deep: false });

  constructor() {
    makeObservable(this);
  }

  /** Whether a request of the query is in flight. */
  @computed
  get isFetching(): boolean {
    return this.pending > 0;
  }

  /** Whether the query has succeeded or failed at least once. */
  @computed
  get isSettled(): boolean {
    return this.status !== QueryStatus.Loading;
  }

  /** IDs of the fetched models, in the order the server returned them. */
  @computed
  get ids(): string[] {
    return uniq(
      Array.from(this.pages.entries())
        .sort(([a], [b]) => a - b)
        .flatMap(([, ids]) => ids)
    );
  }
}

/**
 * Tracks the load state and result IDs of each request made by a store, keyed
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
    return `${endpoint}:${JSON.stringify(rest, (_key, value) =>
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
   * @returns the query state, or undefined if it was never requested.
   */
  get(endpoint: string, params?: FetchPageParams): Query | undefined {
    return this.queries.get(Queries.key(endpoint, params));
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
        this.start(endpoint, params);
        try {
          const page = await fetch();
          this.resolve(endpoint, params, page);
          return page;
        } catch (err) {
          this.reject(endpoint, params, toError(err));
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
   */
  @action
  start(endpoint: string, params?: FetchPageParams): void {
    const key = Queries.key(endpoint, params);
    let query = this.queries.get(key);
    if (!query) {
      query = new Query();
      this.queries.set(key, query);
    }
    query.pending++;
  }

  /**
   * Records the IDs returned by a request of a query.
   *
   * @param endpoint the API endpoint.
   * @param params the request parameters.
   * @param page the returned IDs and total.
   */
  @action
  resolve(
    endpoint: string,
    params: FetchPageParams | undefined,
    { ids, total }: QueryPage
  ): void {
    const query = this.queries.get(Queries.key(endpoint, params));
    if (!query) {
      return;
    }

    const offset = params?.offset ?? 0;
    const limit = params?.limit ?? Pagination.defaultLimit;
    query.pages.set(offset, ids);
    query.pending--;
    query.status = QueryStatus.Loaded;
    query.error = undefined;

    if (
      ids.length < limit ||
      (total !== undefined && offset + ids.length >= total)
    ) {
      query.hasEnd = true;
    }
    if (query.hasEnd && query.pending === 0) {
      query.isComplete = true;
    }
  }

  /**
   * Records a failed request of a query.
   *
   * @param endpoint the API endpoint.
   * @param params the request parameters.
   * @param error the error.
   */
  @action
  reject(
    endpoint: string,
    params: FetchPageParams | undefined,
    error: Error
  ): void {
    const query = this.queries.get(Queries.key(endpoint, params));
    if (!query) {
      return;
    }

    query.pending--;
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

  /** Removes the state of every query, for example on logout. */
  @action
  clear(): void {
    this.queries.clear();
  }

  // shortcut: one entry per distinct list params for the session, add LRU eviction if typed queries grow it.
  private queries = observable.map<string, Query>({}, { deep: false });

  private requests = new KeyedCoalescedFetch<QueryPage>();
}
