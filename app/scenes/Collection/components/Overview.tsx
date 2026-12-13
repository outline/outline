import { debounce } from "es-toolkit/compat";
import { observer } from "mobx-react";
import { useMemo, useRef, useCallback, useEffect, Suspense } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import styled from "styled-components";
import { richExtensions } from "@shared/editor/nodes";
import { s } from "@shared/styles";
import { breakpoint } from "@shared/styles/breakpoint";
import { ProsemirrorDataHelper } from "@shared/utils/ProsemirrorDataHelper";
import { CollectionValidation } from "@shared/validations";
import type Collection from "~/models/Collection";
import type Document from "~/models/Document";
import Editor from "~/components/Editor";
import LoadingIndicator from "~/components/LoadingIndicator";
import Text from "~/components/Text";
import { withUIExtensions } from "~/editor/extensions";
import useCurrentUser from "~/hooks/useCurrentUser";
import usePolicy from "~/hooks/usePolicy";
import useStores from "~/hooks/useStores";
import type { Properties } from "~/types";
import CodeWordBreak from "@shared/editor/extensions/CodeWordBreak";

const extensions = [CodeWordBreak, ...withUIExtensions(richExtensions)];

type Props = {
  collection: Collection;
  readOnly?: boolean;
};

function Overview({ collection, readOnly }: Props) {
  const { documents, collections } = useStores();
  const { t } = useTranslation();
  const user = useCurrentUser({ rejectOnEmpty: false });
  const can = usePolicy(collection);

  const handleSave = useMemo(
    () =>
      debounce(async (getValue) => {
        try {
          await collection.save({
            data: getValue(false),
          });
        } catch (err) {
          toast.error(t("Sorry, an error occurred saving the collection"));
          throw err;
        }
      }, 1000),
    [collection, t]
  );

  useEffect(
    () => () => {
      void handleSave.flush();
    },
    [handleSave]
  );

  const childRef = useRef<HTMLDivElement>(null);
  const childOffsetHeight = childRef.current?.offsetHeight || 0;
  const editorStyle = useMemo(
    () => ({
      padding: "0 32px",
      margin: "0 -32px",
      paddingBottom: `calc(30vh - ${childOffsetHeight}px)`,
    }),
    [childOffsetHeight]
  );

  const onCreateLink = useCallback(
    async (params: Properties<Document>) => {
      const newDocument = await documents.create(
        {
          collectionId: collection.id,
          data: ProsemirrorDataHelper.getEmpty(),
          ...params,
        },
        {
          publish: true,
        }
      );

      return newDocument.path;
    },
    [collection, documents]
  );

  return (
    <>
      {collections.isSaving && <LoadingIndicator />}
      {(can.update || readOnly) && (
        <Suspense fallback={<Placeholder>Loading…</Placeholder>}>
          <EditorWrapper>
            <Editor
              defaultValue={collection.data}
              onChange={handleSave}
              placeholder={`${t("Add a description")}…`}
              extensions={extensions}
              maxLength={CollectionValidation.maxDescriptionLength}
              onCreateLink={onCreateLink}
              canUpdate={can.update}
              readOnly={!can.update || readOnly}
              userId={user?.id}
              editorStyle={editorStyle}
            />
            <div ref={childRef} />
          </EditorWrapper>
        </Suspense>
      )}
    </>
  );
}

// Adds to the page padding on mobile so the 32px editor gutter fits, as in documents.
const EditorWrapper = styled.div`
  padding: 0 16px;

  ${breakpoint("tablet")`
    padding: 0;
  `};
`;

const Placeholder = styled(Text)`
  color: ${s("placeholder")};
  cursor: text;
  min-height: 27px;
`;

export default observer(Overview);
