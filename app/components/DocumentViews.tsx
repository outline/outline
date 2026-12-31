import { compact, sortBy } from "es-toolkit/compat";
import { observer } from "mobx-react";
import { useMemo, useCallback, useEffect } from "react";
import { useTranslation } from "react-i18next";
import { dateLocale, dateToRelative } from "@shared/utils/date";
import { toError } from "@shared/utils/error";
import type Document from "~/models/Document";
import type User from "~/models/User";
import { Avatar, AvatarSize } from "~/components/Avatar";
import ListItem from "~/components/List/Item";
import PaginatedList from "~/components/PaginatedList";
import { useComputed } from "~/hooks/useComputed";
import useCurrentUser from "~/hooks/useCurrentUser";
import useStores from "~/hooks/useStores";
import Logger from "~/utils/Logger";

/** A view is saved 3 seconds after a document opens, wait until it exists. */
const MISSING_VIEWS_DELAY = 5 * 1000;

type Props = {
  document: Document;
};

function DocumentViews({ document }: Props) {
  const { t } = useTranslation();
  const { views, presence } = useStores();
  const user = useCurrentUser();
  const locale = dateLocale(user.language);
  // Use Set for O(1) lookups, computed so the identity is only replaced when
  // the observable presence for the document actually changes.
  const presentIds = useComputed(() => {
    const documentPresence = presence.get(document.id);
    return new Set(
      documentPresence
        ? Array.from(documentPresence.values()).map((p) => p.userId)
        : []
    );
  }, [presence, document.id]);
  const editingIds = useComputed(() => {
    const documentPresence = presence.get(document.id);
    return new Set(
      documentPresence
        ? Array.from(documentPresence.values())
            .filter((p) => p.isEditing)
            .map((p) => p.userId)
        : []
    );
  }, [presence, document.id]);

  // ensure currently present via websocket are always ordered first
  const documentViews = useComputed(
    () => views.inDocument(document.id),
    [views, document.id]
  );
  const sortedViews = useMemo(
    () => sortBy(documentViews, (view) => !presentIds.has(view.userId)),
    [documentViews, presentIds]
  );
  const users = useMemo(
    () => compact(sortedViews.map((v) => v.user)),
    [sortedViews]
  );

  const fetchOptions = useMemo(
    () => ({ documentId: document.id, limit: 100 }),
    [document.id]
  );

  // A string, so that the timer only restarts when these people change.
  const missingUserIds = useMemo(() => {
    const viewerIds = new Set(documentViews.map((view) => view.userId));
    return [...presentIds]
      .filter((userId) => !viewerIds.has(userId))
      .sort()
      .join();
  }, [documentViews, presentIds]);

  useEffect(() => {
    if (!missingUserIds) {
      return;
    }

    // People who join close together share one request.
    const timeout = setTimeout(() => {
      views
        .fetchPage(fetchOptions)
        .catch((err) => Logger.error("Failed to fetch views", toError(err)));
    }, MISSING_VIEWS_DELAY);
    return () => clearTimeout(timeout);
  }, [views, fetchOptions, missingUserIds]);

  // Memoize renderItem for PaginatedList
  const renderItem = useCallback(
    (model: User) => {
      const view = documentViews.find((v) => v.userId === model.id);
      const isPresent = presentIds.has(model.id);
      const isEditing = editingIds.has(model.id);
      const subtitle = isPresent
        ? isEditing
          ? t("Currently editing")
          : t("Currently viewing")
        : t("Viewed {{ timeAgo }}", {
            timeAgo: dateToRelative(
              view ? Date.parse(view.lastViewedAt) : new Date(),
              {
                addSuffix: true,
                locale,
              }
            ),
          });
      return (
        <ListItem
          key={model.id}
          title={model.name}
          subtitle={subtitle}
          image={
            <Avatar key={model.id} model={model} size={AvatarSize.Large} />
          }
          border={false}
          small
        />
      );
    },
    [documentViews, presentIds, editingIds, t, locale]
  );

  return (
    <PaginatedList<User>
      aria-label={t("Viewers")}
      fetch={views.fetchPage}
      options={fetchOptions}
      items={users}
      renderItem={renderItem}
    />
  );
}

export default observer(DocumentViews);
