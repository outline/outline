import { observer } from "mobx-react";
import * as React from "react";
import { Trans, useTranslation } from "react-i18next";
import { toast } from "sonner";
import styled from "styled-components";
import type { NavigationNode } from "@shared/types";
import type Document from "~/models/Document";
import Button from "~/components/Button";
import Switch from "~/components/Switch";
import Text from "~/components/Text";
import useCollectionTrees from "~/hooks/useCollectionTrees";
import useCurrentTeam from "~/hooks/useCurrentTeam";
import useStores from "~/hooks/useStores";
import { FlexContainer, Footer } from "./Components";
import DocumentExplorer from "./DocumentExplorer";

type Props = {
  /** The original document to duplicate */
  document: Document;
  onSubmit: (documents: Document[]) => void;
};

function DocumentCopy({ document, onSubmit }: Props) {
  const { t } = useTranslation();
  const { policies } = useStores();
  const team = useCurrentTeam();
  const collectionTrees = useCollectionTrees();
  const [publish, setPublish] = React.useState<boolean>(!!document.publishedAt);
  const [copying, setCopying] = React.useState<boolean>(false);
  const [recursive, setRecursive] = React.useState<boolean>(true);
  const [comments, setComments] = React.useState<boolean>(false);
  const [selectedPath, selectPath] = React.useState<NavigationNode | null>(
    null
  );

  const items = React.useMemo(() => {
    const nodes = collectionTrees.filter((node) =>
      node.collectionId
        ? policies.get(node.collectionId)?.abilities.createDocument
        : true
    );

    return nodes;
  }, [policies, collectionTrees]);

  const copy = async (path = selectedPath) => {
    if (!path) {
      toast.message(t("Select a location to copy"));
      return;
    }

    try {
      setCopying(true);
      const result = await document.duplicate({
        publish,
        recursive,
        comments: team.commentingEnabled && comments,
        title: document.title,
        collectionId: path.collectionId,
        ...(path.type === "document" ? { parentDocumentId: path.id } : {}),
      });

      toast.success(t("Document copied"));
      onSubmit(result);
    } catch (_err) {
      toast.error(t("Couldn’t copy the document. Try again?"));
    } finally {
      setCopying(false);
    }
  };

  return (
    <FlexContainer column>
      <DocumentExplorer
        items={items}
        onSubmit={copy}
        onSelect={selectPath}
        defaultValue={document.parentDocumentId || document.collectionId || ""}
      />
      <OptionsContainer>
        {document.collectionId && (
          <Text size="small">
            <Switch
              name="publish"
              label={t("Publish")}
              labelPosition="right"
              checked={publish}
              onChange={setPublish}
            />
          </Text>
        )}
        {document.publishedAt && document.childDocuments.length > 0 && (
          <Text size="small">
            <Switch
              name="recursive"
              label={t("Include nested documents")}
              labelPosition="right"
              checked={recursive}
              onChange={setRecursive}
            />
          </Text>
        )}
        {team.commentingEnabled && (
          <Text size="small">
            <Switch
              name="comments"
              label={t("Include comments")}
              labelPosition="right"
              checked={comments}
              onChange={setComments}
            />
          </Text>
        )}
      </OptionsContainer>
      <Footer justify="space-between" align="center" gap={8}>
        <Text ellipsis type="secondary">
          {selectedPath ? (
            <Trans
              defaults="Copy to <em>{{ location }}</em>"
              values={{ location: selectedPath.title }}
              components={{ em: <strong /> }}
            />
          ) : (
            t("Select a location to copy")
          )}
        </Text>
        <Button disabled={!selectedPath || copying} onClick={() => copy()}>
          {copying ? `${t("Copying")}…` : t("Copy")}
        </Button>
      </Footer>
    </FlexContainer>
  );
}

const OptionsContainer = styled.div`
  border-top: 1px solid ${(props) => props.theme.horizontalRule};
  padding: 16px 24px 0;
  margin-bottom: -1px;
  background: ${(props) => props.theme.modalBackground};
  z-index: 1;
`;

export default observer(DocumentCopy);
