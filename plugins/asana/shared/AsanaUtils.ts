import queryString from "query-string";
import env from "@shared/env";
import { MentionType, UnfurlResourceType } from "@shared/types";
import { integrationSettingsPath } from "@shared/utils/routeHelpers";

export const AsanaOAuthNonceCookie = "asanaOAuthNonce";

export type OAuthState = {
  teamId: string;
  nonce: string;
};

export interface AsanaResource {
  /** The type of resource the URL points to. */
  type: UnfurlResourceType.Issue | UnfurlResourceType.Project;
  /** The Asana gid of the resource. */
  id: string;
  /** The Asana gid of the workspace, not present in the older URL format. */
  workspaceId?: string;
}

export class AsanaUtils {
  public static oauthScopes = [
    "custom_fields:read",
    "project_status_updates:read",
    "projects:read",
    "tags:read",
    "tasks:read",
    "users:read",
    "workspaces:read",
  ];

  public static apiUrl = "https://app.asana.com/api/1.0";
  public static tokenUrl = "https://app.asana.com/-/oauth_token";
  public static revokeUrl = "https://app.asana.com/-/oauth_revoke";
  private static authBaseUrl = "https://app.asana.com/-/oauth_authorize";

  private static settingsUrl = integrationSettingsPath("asana");

  /**
   * Parses the state parameter of the OAuth flow.
   *
   * @param state the serialized state.
   * @returns the parsed state, or undefined if it is invalid.
   */
  public static parseState(state: string): OAuthState | undefined {
    try {
      return JSON.parse(state);
    } catch {
      return undefined;
    }
  }

  /**
   * Parses an Asana task or project URL, in either of these formats:
   *
   * - /1/:workspace/project/:project/task/:task
   * - /0/:project/:task
   *
   * @param url the URL to parse.
   * @returns the resource, or undefined if the URL is not a task or project.
   */
  public static parseUrl(url: URL): AsanaResource | undefined {
    if (url.hostname !== "app.asana.com") {
      return undefined;
    }

    const { pathname } = url;
    const task =
      /^\/1\/(?<workspaceId>\d+)\/(?:.+\/)?task\/(?<id>\d+)(?:\/|$)/.exec(
        pathname
      ) ?? /^\/0\/(?<projectId>\d+)\/(?<id>\d+)(?:\/|$)/.exec(pathname);

    // Older links to a project repeat its gid in place of the task.
    if (task?.groups && task.groups.id !== task.groups.projectId) {
      return {
        type: UnfurlResourceType.Issue,
        id: task.groups.id,
        workspaceId: task.groups.workspaceId,
      };
    }

    const project =
      /^\/1\/(?<workspaceId>\d+)\/project\/(?<id>\d+)(?:\/|$)/.exec(pathname) ??
      /^\/0\/(?<id>[1-9]\d*)(?:\/|$)/.exec(pathname);

    if (project?.groups) {
      return {
        type: UnfurlResourceType.Project,
        id: project.groups.id,
        workspaceId: project.groups.workspaceId,
      };
    }

    return undefined;
  }

  /**
   * Determines the type of mention an Asana URL represents.
   *
   * @param url the URL to evaluate.
   * @returns the mention type, or undefined if this is not an Asana URL for a
   * resource that can be mentioned.
   */
  public static mentionType(url: URL): MentionType | undefined {
    switch (AsanaUtils.parseUrl(url)?.type) {
      case UnfurlResourceType.Issue:
        return MentionType.Issue;
      case UnfurlResourceType.Project:
        return MentionType.Project;
      default:
        return undefined;
    }
  }

  /**
   * Returns the hex value that Asana displays for a color name in its API.
   *
   * @param name the color name, such as "dark-pink".
   * @returns the hex color, gray when there is no color.
   */
  public static getColor(name: string | null | undefined): string {
    switch (name) {
      case "dark-red":
        return "#fd767b";
      case "dark-orange":
        return "#f88f4f";
      case "light-orange":
        return "#ecac22";
      case "dark-brown":
      case "light-brown":
      case "light-yellow":
        return "#e7c42b";
      case "light-green":
        return "#aed268";
      case "dark-green":
        return "#85d7a2";
      case "light-teal":
        return "#5ec5dc";
      case "dark-teal":
        return "#74d7ca";
      case "dark-blue":
      case "light-blue":
        return "#6b9ff6";
      case "dark-purple":
        return "#ad9eff";
      case "light-purple":
        return "#d98eea";
      case "light-pink":
        return "#f597e1";
      case "dark-pink":
        return "#fb83bf";
      case "light-red":
        return "#ff99b1";
      default:
        return "#a0a0a0";
    }
  }

  /**
   * Returns the color that Asana displays for the status of a task or project.
   *
   * @param status the task state, or the status type of the project.
   * @returns the hex color, gray when there is no status.
   */
  public static getStatusColor(status: string | undefined): string {
    switch (status) {
      case "completed":
      case "approved":
      case "complete":
      case "on_track":
        return "#5da283";
      case "changes_requested":
      case "at_risk":
        return "#f1bd6c";
      case "rejected":
      case "off_track":
        return "#f06a6a";
      case "on_hold":
        return "#4573d2";
      default:
        return "#a0a0a0";
    }
  }

  /**
   * @returns the path to redirect to once connected.
   */
  public static successUrl() {
    return this.settingsUrl;
  }

  /**
   * @param error the error code to display.
   * @returns the path to redirect to when connecting failed.
   */
  public static errorUrl(error: string) {
    return `${this.settingsUrl}?error=${encodeURIComponent(error)}`;
  }

  /**
   * @param options the base URL and query string of the callback.
   * @returns the OAuth callback URL.
   */
  public static callbackUrl(
    { baseUrl, params }: { baseUrl: string; params?: string } = {
      baseUrl: env.URL,
      params: undefined,
    }
  ) {
    return params
      ? `${baseUrl}/api/asana.callback?${params}`
      : `${baseUrl}/api/asana.callback`;
  }

  /**
   * @param options the state to send through the OAuth flow.
   * @returns the URL where the user authorizes the connection.
   */
  public static authUrl({ state }: { state: OAuthState }) {
    const params = {
      client_id: env.ASANA_CLIENT_ID,
      redirect_uri: this.callbackUrl(),
      state: JSON.stringify(state),
      scope: this.oauthScopes.join(" "),
      response_type: "code",
    };
    return `${this.authBaseUrl}?${queryString.stringify(params)}`;
  }
}
