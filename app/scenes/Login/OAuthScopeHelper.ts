import type { TFunction } from "i18next";
import { capitalize, uniq } from "es-toolkit/compat";
import { Scope } from "@shared/types";

export class OAuthScopeHelper {
  /**
   * Describes OAuth scopes as readable actions.
   *
   * @param scopes The scopes to describe.
   * @param t The translation function.
   * @param options.isLimited Whether access is limited to specific documents
   * and collections, in which case "all data" would be misleading.
   * @returns the unique descriptions.
   */
  public static normalizeScopes(
    scopes: string[],
    t: TFunction,
    { isLimited = false }: { isLimited?: boolean } = {}
  ): string[] {
    const methodToReadable = {
      list: t("read"),
      info: t("read"),
      read: t("read"),
      write: t("write"),
      create: t("create"),
      update: t("write"),
      delete: t("write"),
      "*": t("read and write"),
    };

    const translatedNamespaces = {
      apiKeys: t("API keys"),
      attachments: t("attachments"),
      collections: t("collections"),
      comments: t("comments"),
      documents: t("documents"),
      events: t("events"),
      groups: t("groups"),
      integrations: t("integrations"),
      notifications: t("notifications"),
      reactions: t("reactions"),
      pins: t("pins"),
      shares: t("shares"),
      users: t("users"),
      teams: t("teams"),
      "*": t("workspace"),
    };

    const normalizedScopes = scopes.map((scope) => {
      if (scope === "*" || scope === "/api/*.*") {
        return t("Full access");
      }
      if (scope === Scope.Read) {
        return isLimited ? t("Read data") : t("Read all data");
      }
      if (scope === Scope.Write) {
        return isLimited ? t("Write data") : t("Write all data");
      }
      if (scope === Scope.Create) {
        return isLimited ? t("Create data") : t("Create all data");
      }

      const [namespace, method] = scope.replace("/api/", "").split(/[:.]/g);
      const readableMethod =
        methodToReadable[method as keyof typeof methodToReadable] ?? method;
      if (!readableMethod) {
        return scope;
      }

      const translatedNamespace =
        translatedNamespaces[namespace as keyof typeof translatedNamespaces] ??
        namespace;
      return capitalize(`${readableMethod} ${translatedNamespace}`);
    });

    return uniq(normalizedScopes);
  }
}
