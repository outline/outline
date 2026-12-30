import { createMemoryHistory } from "history";
import { takeRestoreRequest } from "./useRestoreRevision";

type LocationState =
  | { restore?: number; revisionId?: string; sidebarContext?: string }
  | undefined;

describe("takeRestoreRequest", () => {
  const request = {
    pathname: "/doc/one",
    search: "?split=%2Fdoc%2Ftwo",
    state: {
      restore: performance.timeOrigin,
      revisionId: "rev-1",
      sidebarContext: "starred",
    },
  };

  it("returns a new request once and keeps the rest of the location", () => {
    const history = createMemoryHistory<LocationState>({
      initialEntries: ["/doc/one"],
    });
    history.push(request);

    expect(takeRestoreRequest(history)).toBe("rev-1");
    expect(history.location).toMatchObject({
      pathname: request.pathname,
      search: request.search,
      state: { sidebarContext: "starred" },
    });
    expect(history.location.state).not.toHaveProperty("restore");
    expect(takeRestoreRequest(history)).toBeUndefined();
  });

  it("ignores and removes a request in an entry that is returned to", () => {
    const history = createMemoryHistory<LocationState>({
      initialEntries: ["/doc/one"],
    });
    history.push(request);
    history.push("/home");
    history.goBack();

    expect(takeRestoreRequest(history)).toBeUndefined();
    expect(history.location.state).toEqual({ sidebarContext: "starred" });
  });

  it("ignores a request from an earlier page load", () => {
    const history = createMemoryHistory<LocationState>();
    history.replace({
      ...request,
      state: { ...request.state, restore: performance.timeOrigin - 1 },
    });

    expect(takeRestoreRequest(history)).toBeUndefined();
    expect(history.location.state).toEqual({ sidebarContext: "starred" });
  });
});
