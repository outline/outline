import type { TFunction } from "i18next";
import { AuthenticationType } from "@shared/types";
import { sourceSuffix } from "./utils";

const t = ((key: string, options?: Record<string, string>) =>
  key.replace(
    /{{ (\w+) }}/g,
    (_, name: string) => options?.[name] ?? ""
  )) as TFunction;

describe("sourceSuffix", () => {
  it("prefers the client name", () => {
    expect(
      sourceSuffix(
        { authType: AuthenticationType.MCP, clientName: "Claude" },
        t
      )
    ).toEqual(" via Claude");
  });

  it("uses the canonical client name", () => {
    expect(
      sourceSuffix(
        {
          authType: AuthenticationType.MCP,
          clientName: "Claude Code (outline)",
        },
        t
      )
    ).toEqual(" via Claude Code");
  });

  it("falls back to the authentication type", () => {
    expect(sourceSuffix({ authType: AuthenticationType.MCP }, t)).toEqual(
      " via MCP"
    );
  });

  it("returns an empty string without metadata", () => {
    expect(sourceSuffix(null, t)).toEqual("");
  });
});
