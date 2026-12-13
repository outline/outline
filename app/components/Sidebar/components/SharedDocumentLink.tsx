import { observer } from "mobx-react";
import * as React from "react";
import { useTranslation } from "react-i18next";
import Icon from "@shared/components/Icon";
import { NavigationNodeType, type NavigationNode } from "@shared/types";
import type Collection from "~/models/Collection";
import type Document from "~/models/Document";
import { useComputed } from "~/hooks/useComputed";
import useStores from "~/hooks/useStores";
import { sharedModelPath } from "~/utils/routeHelpers";
import { ExternalLink } from "./ExternalLink";
import { useSidebarExpansion } from "./SidebarExpansionContext";
import SidebarLink from "./SidebarLink";

type Props = {
  node: NavigationNode;
  collection?: Collection;
  prefetchDocument?: (documentId: string) => Promise<Document | void>;
  isDraft?: boolean;
  depth: number;
  index: number;
  shareId: string;
  parentId?: string;
  ref?: React.Ref<HTMLAnchorElement>;
};

function DocumentLink({
  node,
  collection,
  prefetchDocument,
  isDraft,
  depth,
  shareId,
  ref,
}: Props) {
  const { documents, ui } = useStores();
  const { t } = useTranslation();
  const expansion = useSidebarExpansion();

  // Scoped to this row so that a navigation re-renders only the affected rows.
  const isActiveDocument = useComputed(
    () => ui.activeDocumentId === node.id,
    [ui, node.id]
  );
  const activeChild = useComputed(() => {
    const active = documents.active;
    return active?.parentDocumentId === node.id ? active : undefined;
  }, [documents, node.id]);

  const hasChildDocuments = !!node.children.length || !!activeChild;
  const document = documents.get(node.id);

  // Auto-expand top-level nodes (depth <= 1) on initial render
  React.useEffect(() => {
    if (hasChildDocuments && depth <= 1 && !expansion.isExpanded(node.id)) {
      expansion.expand(node.id);
    }
  }, [expansion, node.id, hasChildDocuments, depth]);

  const expanded = expansion.isExpanded(node.id);

  const handleDisclosureClick = React.useCallback(
    (ev: React.SyntheticEvent) => {
      ev.preventDefault();
      ev.stopPropagation();
      if (expanded) {
        const altKey = "altKey" in ev && (ev as React.MouseEvent).altKey;
        if (altKey) {
          expansion.collapseDescendants(node);
        } else {
          expansion.collapse(node.id);
        }
      } else {
        const altKey = "altKey" in ev && (ev as React.MouseEvent).altKey;
        if (altKey) {
          expansion.expandDescendants(node);
        } else {
          expansion.expand(node.id);
        }
      }
    },
    [expanded, expansion, node]
  );

  const draftNode =
    activeChild?.isDraft && activeChild.isActive
      ? activeChild.asNavigationNode
      : undefined;
  const nodeChildren = React.useMemo(
    () => (draftNode ? [draftNode, ...node.children] : node.children),
    [draftNode, node]
  );

  const handlePrefetch = React.useCallback(() => {
    void prefetchDocument?.(node.id);
  }, [prefetchDocument, node]);

  const title =
    (isActiveDocument && document ? document.title : node.title) ||
    t("Untitled");

  const icon = node.icon ?? node.emoji;
  const initial = title ? title.charAt(0).toUpperCase() : "?";

  return (
    <>
      <SidebarLink
        to={{
          pathname: sharedModelPath(shareId, node.url),
          state: {
            title: node.title,
          },
        }}
        expanded={hasChildDocuments && depth !== 0 ? expanded : undefined}
        onDisclosureClick={handleDisclosureClick}
        onClickIntent={handlePrefetch}
        icon={
          icon && <Icon value={icon} color={node.color} initial={initial} />
        }
        label={title}
        depth={depth}
        exact={false}
        scrollIntoViewIfNeeded={!document?.isStarred}
        isDraft={isDraft}
        ref={ref}
        isActive={() => !!isActiveDocument}
      />
      {expanded &&
        nodeChildren.map((childNode, index) => (
          <SharedDocumentLink
            shareId={shareId}
            key={childNode.id}
            collection={collection}
            node={childNode}
            prefetchDocument={prefetchDocument}
            isDraft={childNode.isDraft}
            depth={depth + 1}
            index={index}
            parentId={node.id}
          />
        ))}
    </>
  );
}

const ObservedDocumentLink = observer(DocumentLink);

/**
 * A row in the sidebar of a public share, for a document or a link.
 */
export function SharedDocumentLink(props: Props) {
  return props.node.type === NavigationNodeType.Link ? (
    <ExternalLink node={props.node} depth={props.depth} />
  ) : (
    <ObservedDocumentLink {...props} />
  );
}
