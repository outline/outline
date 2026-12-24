import fractionalIndex from "fractional-index";
import * as React from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { PersonalCollectionId } from "@shared/constants";
import { errToString } from "@shared/utils/error";
import Icon from "@shared/components/Icon";
import {
  type NavigationNode,
  type SidebarSection,
  UserPreference,
} from "@shared/types";
import type Collection from "~/models/Collection";
import type CollectionsStore from "~/stores/CollectionsStore";
import type Document from "~/models/Document";
import type GroupMembership from "~/models/GroupMembership";
import type Star from "~/models/Star";
import UserMembership from "~/models/UserMembership";
import ConfirmMoveDialog from "~/components/ConfirmMoveDialog";
import { useDragRef, useDropRef } from "~/components/DragAndDrop";
import useCurrentUser from "~/hooks/useCurrentUser";
import usePolicy from "~/hooks/usePolicy";
import useStores from "~/hooks/useStores";
import { AuthorizationError } from "~/utils/errors";
import { useSidebarLabelAndIcon } from "./useSidebarLabelAndIcon";

export type DragObject = NavigationNode & {
  depth: number;
  collectionId: string;
  /** Id of the parent document, set for dragged links. */
  parentId?: string;
};

/** Drag type of a link to an external location in a collection. */
const LinkDragType = "link";

/**
 * Returns functions to start and cancel a timer that calls the callback once
 * an item has been held over a target for half a second.
 *
 * @param callback The function to call.
 * @returns a tuple of the start and cancel functions.
 */
function useHoverTimer(callback: () => void) {
  const timeoutRef = React.useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined
  );
  const callbackRef = React.useRef(callback);

  React.useEffect(() => {
    callbackRef.current = callback;
  });

  const start = React.useCallback(() => {
    if (!timeoutRef.current) {
      timeoutRef.current = setTimeout(() => {
        timeoutRef.current = undefined;
        callbackRef.current();
      }, 500);
    }
  }, []);

  const cancel = React.useCallback(() => {
    clearTimeout(timeoutRef.current);
    timeoutRef.current = undefined;
  }, []);

  React.useEffect(() => cancel, [cancel]);

  return [start, cancel] as const;
}

/**
 * Hook for shared logic that allows dragging a Starred item
 *
 * @param star The related Star model.
 */
export function useDragStar(
  star: Star
): [{ isDragging: boolean }, React.RefCallback<HTMLElement>] {
  const id = star.id;
  const { label: title, icon } = useSidebarLabelAndIcon(star);

  const [isDragging, dragRef] = useDragRef({
    type: "star",
    item: () => ({ id, title, icon }),
  });

  return [{ isDragging }, dragRef];
}

/**
 * Hook for shared logic that allows dropping documents and collections to create a star
 *
 * @param getIndex A function to get the index of the current item where the star should be inserted.
 */
export function useDropToCreateStar(getIndex?: () => string) {
  const accept = [
    "document",
    "collection",
    "userMembership",
    "groupMembership",
  ];
  const { documents, stars, collections, userMemberships, groupMemberships } =
    useStores();

  return useDropRef<DragObject, { isOverCursor: boolean; isDragging: boolean }>(
    {
      accept,
      drop: async (item, monitor) => {
        // A more specific drop target (e.g. a reorder cursor) has already
        // handled this drop, so avoid creating a duplicate star.
        if (monitor.didDrop()) {
          return;
        }

        const type = monitor.getItemType();
        let model;

        if (type === "collection") {
          model = collections.get(item.id);
        } else if (type === "userMembership") {
          model = userMemberships.get(item.id)?.document;
        } else if (type === "groupMembership") {
          model = groupMemberships.get(item.id)?.document;
        } else {
          model = documents.get(item.id);
        }
        await model?.star(
          getIndex?.() ?? fractionalIndex(null, stars.orderedData[0].index)
        );
      },
      collect: (monitor) => ({
        isOverCursor: !!monitor.isOver({ shallow: true }),
        isDragging: accept.includes(String(monitor.getItemType())),
      }),
    }
  );
}

/**
 * Hook for shared logic that allows dropping stars to reorder
 *
 * @param getIndex A function to get the index of the current item where the star should be inserted.
 */
export function useDropToReorderStar(getIndex?: () => string) {
  const { stars } = useStores();

  return useDropRef<DragObject, { isOverCursor: boolean; isDragging: boolean }>(
    {
      accept: "star",
      drop: async (item) => {
        const star = stars.get(item.id);
        void star?.save({
          index:
            getIndex?.() ?? fractionalIndex(null, stars.orderedData[0].index),
        });
      },
      collect: (monitor) => ({
        isOverCursor: !!monitor.isOver(),
        isDragging: monitor.getItemType() === "star",
      }),
    }
  );
}

/**
 * Hook for shared logic that allows dragging a sidebar section by its header.
 *
 * @param section The section to drag.
 * @param title The localized title of the section, shown in the drag preview.
 */
export function useDragSidebarSection(
  section: SidebarSection,
  title: string
): [{ isDragging: boolean }, React.RefCallback<HTMLElement>] {
  const [isDragging, dragRef] = useDragRef({
    type: "sidebarSection",
    item: () => ({ id: section, title }),
  });

  return [{ isDragging }, dragRef];
}

/**
 * Hook for shared logic that allows dropping a sidebar section to reorder it,
 * persisting the new order as a user preference.
 *
 * @param getNewOrder A function that returns the section order after dropping the given section here, or undefined when the drop would not change the order.
 */
export function useDropToReorderSidebarSection(
  getNewOrder: (section: SidebarSection) => SidebarSection[] | undefined
) {
  const user = useCurrentUser();

  return useDropRef<
    { id: SidebarSection; title: string },
    { isOverCursor: boolean; isDragging: boolean }
  >({
    accept: "sidebarSection",
    drop: (item) => {
      const order = getNewOrder(item.id);
      if (order) {
        void user.savePreference(UserPreference.SidebarSectionOrder, order);
      }
    },
    canDrop: (item) => !!getNewOrder(item.id),
    collect: (monitor) => ({
      isOverCursor: monitor.isOver() && monitor.canDrop(),
      isDragging: monitor.getItemType() === "sidebarSection",
    }),
  });
}

/**
 * Hook for shared logic that allows dragging documents.
 *
 * @param node The NavigationNode model to drag.
 * @param depth The depth of the node in the sidebar.
 * @param document The related Document model.
 * @param isEditing Whether the sidebar item is currently being edited.
 */
export function useDragDocument(
  node: NavigationNode,
  depth: number,
  document?: Document,
  isEditing?: boolean
) {
  const icon = document?.icon || node.icon || node.emoji;
  const color = document?.color || node.color;
  const initial = document?.initial || node.title;

  const [isDragging, dragRef] = useDragRef<DragObject>({
    type: "document",
    item: () =>
      ({
        ...node,
        depth,
        icon: icon ? (
          <Icon initial={initial} value={icon} color={color} />
        ) : undefined,
        collectionId: document?.collectionId || "",
      }) as DragObject,
    canDrag: () => !!document?.isActive && !isEditing,
  });

  return [{ isDragging }, dragRef] as const;
}

/**
 * Hook for shared logic that allows dragging links to external locations.
 *
 * @param node The link node to drag.
 * @param depth The depth of the node in the sidebar.
 * @param collectionId The id of the collection that contains the link.
 * @param parentId The id of the parent document, if any.
 * @param canDrag Whether the user can move the link.
 */
export function useDragLink(
  node: NavigationNode,
  depth: number,
  collectionId: string | undefined,
  parentId: string | undefined,
  canDrag: boolean
) {
  const [isDragging, dragRef] = useDragRef<DragObject>({
    type: LinkDragType,
    item: () => ({
      ...node,
      depth,
      parentId,
      collectionId: collectionId ?? "",
    }),
    canDrag: () => canDrag,
  });

  return [{ isDragging }, dragRef] as const;
}

/**
 * Moves a dragged link within its collection, showing an error on failure.
 *
 * @param collections The collections store.
 * @param item The dragged link.
 * @param parentDocumentId The id of the new parent document, or undefined for the root.
 * @param index The position among the new siblings, defaults to the end.
 */
async function moveLink(
  collections: CollectionsStore,
  item: DragObject,
  parentDocumentId: string | undefined,
  index?: number
) {
  try {
    await collections.moveLink(
      item.collectionId,
      item.id,
      parentDocumentId,
      index
    );
  } catch (err) {
    toast.error(errToString(err));
  }
}

/**
 * Hook for shared logic that allows dropping documents on a collection to move
 * them to the top of it.
 *
 * @param collection The collection to move documents to, or undefined for the
 * personal collection when it does not exist yet.
 * @param expandNode A function to expand the collection.
 */
export function useDropToChangeCollection(
  collection: Collection | undefined,
  expandNode: () => void
) {
  const { t } = useTranslation();
  const { auth, documents, collections, dialogs, policies } = useStores();
  const can = usePolicy(collection);
  const [startHover, cancelHover] = useHoverTimer(expandNode);
  const target = collection ?? {
    id: PersonalCollectionId,
    displayName: t("Personal"),
    permission: undefined,
  };

  const result = useDropRef<DragObject, { isOver: boolean; canDrop: boolean }>({
    accept: ["document", LinkDragType],
    drop: async (item, monitor) => {
      // Nested targets handle drops over them, even when they reject the item.
      if (monitor.didDrop() || !monitor.isOver({ shallow: true })) {
        return;
      }

      if (monitor.getItemType() === LinkDragType) {
        await moveLink(collections, item, undefined, 0);
        expandNode();
        return;
      }

      const { id, collectionId } = item;
      const prevCollection = collections.get(collectionId);
      const document = documents.get(id);

      if (
        prevCollection &&
        (prevCollection.permission ?? null) !== (target.permission ?? null) &&
        !document?.isDraft
      ) {
        dialogs.openModal({
          title: t("Change permissions?"),
          content: (
            <ConfirmMoveDialog item={item} collection={target} index={0} />
          ),
        });
      } else {
        try {
          await documents.move({
            documentId: id,
            collectionId: target.id,
            index: 0,
          });
          expandNode();
        } catch (err) {
          if (err instanceof AuthorizationError) {
            toast.error(
              t(
                "You do not have permission to move {{ documentName }} to the {{ collectionName }} collection",
                {
                  documentName: item.title,
                  collectionName: target.displayName,
                }
              )
            );
          } else {
            toast.error(errToString(err));
          }
        }
      }
    },
    canDrop: (item, monitor) =>
      monitor.getItemType() === LinkDragType
        ? !!collection &&
          item.collectionId === collection.id &&
          collection.isManualSort
        : (collection
            ? can.createDocument
            : !!auth.team &&
              policies.abilities(auth.team.id).createPersonalCollection) &&
          !!policies.abilities(item.id).move,
    hover: (_, monitor) => {
      if (
        collection?.hasDocuments &&
        monitor.canDrop() &&
        monitor.isOver({ shallow: true })
      ) {
        startHover();
      }
    },
    collect: (monitor) => ({
      isOver: monitor.isOver({ shallow: true }),
      canDrop: monitor.canDrop(),
    }),
  });

  const isOver = result[0].isOver;
  React.useEffect(() => {
    if (!isOver) {
      cancelHover();
    }
  }, [isOver, cancelHover]);

  return result;
}

/**
 * Hook for shared logic that allows dropping documents to reparent
 *
 * @param node The NavigationNode model to drop.
 * @param collection The collection that contains the node, if known.
 * @param setExpanded A function to expand the parent node.
 */
export function useDropToReparentDocument(
  node: NavigationNode | undefined,
  collection: Collection | undefined,
  setExpanded: () => void
) {
  const { t } = useTranslation();
  const { documents, collections, dialogs, policies } = useStores();
  const hasChildDocuments = !!node?.children.length;
  const document = node ? documents.get(node.id) : undefined;

  const [startHover, cancelHover] = useHoverTimer(setExpanded);

  const result = useDropRef<DragObject, { isOverReparent: boolean }>({
    accept: ["document", LinkDragType],
    drop: async (item, monitor) => {
      if (monitor.didDrop() || !node) {
        return;
      }

      const collectionId =
        node.collectionId ?? documents.get(node.id)?.collectionId;
      const targetCollection =
        collection ??
        (collectionId ? collections.get(collectionId) : undefined);

      if (monitor.getItemType() === LinkDragType) {
        await moveLink(collections, item, node.id);
        setExpanded();
        return;
      }
      const prevCollection = collections.get(item.collectionId);

      if (
        targetCollection &&
        prevCollection &&
        prevCollection.permission !== targetCollection.permission
      ) {
        dialogs.openModal({
          title: t("Change permissions?"),
          content: (
            <ConfirmMoveDialog
              item={item}
              collection={targetCollection}
              parentDocumentId={node.id}
            />
          ),
        });
      } else {
        try {
          await documents.move({
            documentId: item.id,
            parentDocumentId: node.id,
          });
          setExpanded();
        } catch (err) {
          if (err instanceof AuthorizationError) {
            toast.error(
              t(
                "{{ documentName }} cannot be moved within {{ parentDocumentName }}",
                {
                  documentName: item.title,
                  parentDocumentName: node.title,
                }
              )
            );
          } else {
            toast.error(errToString(err));
          }
        }
      }
    },
    canDrop: (item, monitor) => {
      if (!node || item.id === node.id) {
        return false;
      }

      if (monitor.getItemType() === LinkDragType) {
        const collectionId =
          collection?.id ?? node.collectionId ?? document?.collectionId;
        // Optimistic when the document is not loaded, the server validates.
        return (
          item.collectionId === collectionId && (!document || document.isActive)
        );
      }

      if (!policies.abilities(item.id).move) {
        return false;
      }

      if (!document) {
        return true; // optimistic, in case the document is not loaded yet; server will check for permissions before performing the move.
      }

      return (
        document.isActive &&
        !document.pathTo.some((ancestor) => ancestor.id === item.id)
      );
    },
    hover: (_item, monitor) => {
      // Enables expansion of document children when hovering over the document
      // for more than half a second.
      if (
        hasChildDocuments &&
        monitor.canDrop() &&
        monitor.isOver({
          shallow: true,
        })
      ) {
        startHover();
      }
    },
    // Collected values must stay unchanged while the target is not hovered.
    // Collecting global drag state (e.g. a bare canDrop) re-renders every
    // sidebar row at drag start and drop.
    collect: (monitor) => ({
      isOverReparent: monitor.isOver({ shallow: true }) && monitor.canDrop(),
    }),
  });

  const isOverReparent = result[0].isOverReparent;
  React.useEffect(() => {
    if (!isOverReparent) {
      cancelHover();
    }
  }, [isOverReparent, cancelHover]);

  return result;
}

/**
 * Hook for shared logic that allows dropping documents to reorder
 *
 * @param node The NavigationNode model to drop.
 * @param collection The related Collection model, if published
 * @param getMoveParams A function to get the move parameters for the document.
 */
export function useDropToReorderDocument(
  node: NavigationNode,
  collection: Collection | undefined,
  getMoveParams: (item: DragObject) =>
    | undefined
    | {
        documentId: string;
        collectionId: string;
        parentDocumentId: string | undefined;
        index: number;
      }
) {
  const { t } = useTranslation();
  const { documents, collections, dialogs, policies } = useStores();

  const document = documents.get(node.id);

  return useDropRef<DragObject, { isOverReorder: boolean }>({
    accept: ["document", LinkDragType],
    canDrop: (item: DragObject, monitor) => {
      if (monitor.getItemType() === LinkDragType) {
        const params = getMoveParams(item);
        if (!params || item.collectionId !== params.collectionId) {
          return false;
        }
        return (
          item.id !== node.id ||
          (params.parentDocumentId ?? null) !== (item.parentId ?? null)
        );
      }

      if (
        (document && !document.isActive) ||
        !policies.abilities(item.id).move
      ) {
        return false;
      }
      if (item.id !== node.id) {
        return true;
      }
      // A document can only be dropped on its own cursor when that moves it to
      // a different parent, e.g. out of the end of an expanded subtree.
      const params = getMoveParams(item);
      return (
        !!params &&
        params.parentDocumentId !== item.id &&
        (params.parentDocumentId ?? null) !==
          (document?.parentDocumentId ?? null)
      );
    },
    drop: async (item, monitor) => {
      if (!collection?.isManualSort && item.collectionId === collection?.id) {
        toast.message(
          t(
            "You can’t reorder documents in an alphabetically sorted collection"
          )
        );
        return;
      }

      const params = getMoveParams(item);

      if (monitor.getItemType() === LinkDragType) {
        if (params) {
          await moveLink(
            collections,
            item,
            params.parentDocumentId,
            params.index
          );
        }
        return;
      }

      if (params) {
        const prevCollection = collections.get(item.collectionId);

        if (
          collection &&
          prevCollection &&
          prevCollection.permission !== collection.permission
        ) {
          dialogs.openModal({
            title: t("Change permissions?"),
            content: (
              <ConfirmMoveDialog
                item={item}
                collection={collection}
                {...params}
              />
            ),
          });
        } else {
          try {
            await documents.move(params);
          } catch (err) {
            if (err instanceof AuthorizationError) {
              toast.error(
                t("{{ documentName }} cannot be moved here", {
                  documentName: item.title,
                })
              );
            } else {
              toast.error(errToString(err));
            }
          }
        }
      }
    },
    // Collected values must stay unchanged while the target is not hovered.
    // Collecting global drag state (e.g. a bare canDrop) re-renders every
    // sidebar row at drag start and drop.
    collect: (monitor) => ({
      isOverReorder: monitor.isOver() && monitor.canDrop(),
    }),
  });
}

/**
 * Hook for shared logic that allows dragging user memberships.
 *
 * @param membership The UserMembership or GroupMembership model to drag.
 */
export function useDragMembership(
  membership: UserMembership | GroupMembership
) {
  const id = membership.id;
  const { label: title, icon } = useSidebarLabelAndIcon(membership);

  const [isDragging, dragRef] = useDragRef({
    type:
      membership instanceof UserMembership
        ? "userMembership"
        : "groupMembership",
    item: () => ({ id, title, icon }),
  });

  return [{ isDragging }, dragRef] as const;
}

/**
 * Hook for shared logic that allows dropping user memberships to reorder
 *
 * @param getIndex A function to get the index of the current item where the membership should be inserted.
 */
export function useDropToReorderUserMembership(getIndex?: () => string) {
  const { userMemberships } = useStores();
  const user = useCurrentUser();

  return useDropRef<DragObject, { isOverCursor: boolean; isDragging: boolean }>(
    {
      accept: "userMembership",
      drop: async (item) => {
        const userMembership = userMemberships.get(item.id);
        void userMembership?.save({
          index:
            getIndex?.() ??
            fractionalIndex(null, user.documentMemberships[0].index),
        });
      },
      collect: (monitor) => ({
        isOverCursor: !!monitor.isOver(),
        isDragging: monitor.getItemType() === "userMembership",
      }),
    }
  );
}

/**
 * Hook for shared logic that allows dropping documents and collections onto archive section
 */
export function useDropToArchive() {
  const accept = ["document", "collection"];
  const { documents, collections, policies } = useStores();
  const { t } = useTranslation();

  return useDropRef<
    DragObject,
    { isOverArchiveSection: boolean; isDragging: boolean }
  >({
    accept,
    drop: async (item, monitor) => {
      const type = monitor.getItemType();
      let model;

      if (type === "collection") {
        model = collections.get(item.id);
      } else {
        model = documents.get(item.id);
      }

      if (model) {
        await model.archive();
        toast.success(
          type === "collection"
            ? t("Collection archived")
            : t("Document archived")
        );
      }
    },
    canDrop: (item) => policies.abilities(item.id).archive,
    collect: (monitor) => ({
      isOverArchiveSection: !!monitor.isOver(),
      isDragging: monitor.canDrop(),
    }),
  });
}

export function useDropToUnpublish() {
  const { t } = useTranslation();
  const { policies, documents } = useStores();

  return useDropRef<DragObject, { isOver: boolean; canDrop: boolean }>({
    accept: "document",
    drop: async (item) => {
      const document = documents.get(item.id);
      if (!document) {
        return;
      }

      try {
        await document.unpublish({ detach: true });
        toast.success(
          t("Unpublished {{ documentName }}", {
            documentName: document.noun,
          })
        );
      } catch (err) {
        toast.error(errToString(err));
      }
    },
    canDrop: (item) => {
      const policy = policies.abilities(item.id);
      if (!policy) {
        return true; // optimistic, let the server check for the necessary permission.
      }

      return policy.unpublish;
    },
    collect: (monitor) => ({
      isOver: monitor.isOver(),
      canDrop: monitor.canDrop(),
    }),
  });
}
