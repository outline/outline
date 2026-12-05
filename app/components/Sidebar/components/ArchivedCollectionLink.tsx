import type * as React from "react";
import { useState, useCallback } from "react";
import type Collection from "~/models/Collection";
import CollectionLink from "./CollectionLink";

type Props = {
  /** The archived collection to render. */
  collection: Collection;
  /** Indentation depth of the row. */
  depth?: number;
};

export function ArchivedCollectionLink({ collection, depth = 0 }: Props) {
  const [expanded, setExpanded] = useState(false);

  const handleDisclosureClick = useCallback(
    (ev: React.MouseEvent<HTMLElement>) => {
      ev.preventDefault();
      ev.stopPropagation();
      setExpanded((e) => !e);
    },
    []
  );

  const handleClick = useCallback(() => {
    setExpanded(true);
  }, []);

  // The wrapper limits the sticky collection row to its own documents.
  return (
    <div>
      <CollectionLink
        depth={depth}
        collection={collection}
        expanded={expanded}
        onDisclosureClick={handleDisclosureClick}
        onClick={handleClick}
      />
    </div>
  );
}
