import { observer } from "mobx-react";
import { useState } from "react";
import { useTranslation, Trans } from "react-i18next";
import { toast } from "sonner";
import styled from "styled-components";
import { PersonalCollectionId } from "@shared/constants";
import { ellipsis } from "@shared/styles";
import type { NavigationNode } from "@shared/types";
import type Document from "~/models/Document";
import Button from "~/components/Button";
import DocumentExplorer from "~/components/DocumentExplorer";
import { useDestinationTrees } from "~/components/DocumentExplorer/useDestinationTrees";
import Flex from "~/components/Flex";
import Text from "~/components/Text";
import useStores from "~/hooks/useStores";

type Props = {
  /** Document to publish */
  document: Document;
};

function DocumentPublish({ document }: Props) {
  const { collections, dialogs } = useStores();
  const { t } = useTranslation();
  const publishOptions = useDestinationTrees();
  const [selectedPath, selectPath] = useState<NavigationNode | null>(null);

  const publish = async (path = selectedPath) => {
    if (!path) {
      toast.message(t("Select a location to publish"));
      return;
    }

    try {
      const { type, id: parentDocumentId } = path;

      const collectionId = path.collectionId as string;

      // Also move it under if selected path corresponds to another doc
      if (type === "document") {
        await document.move({ collectionId, parentDocumentId });
      }

      // Send as a request option so the "personal" alias never reaches the model.
      await document.save(undefined, { publish: true, collectionId });

      // The request may have created the personal collection.
      if (collectionId === PersonalCollectionId && document.collectionId) {
        await collections.fetch(document.collectionId);
      }

      toast.success(t("Document published"));

      dialogs.closeAllModals();
    } catch (_err) {
      toast.error(t("Couldn’t publish the document. Try again?"));
    }
  };

  return (
    <FlexContainer column>
      <DocumentExplorer
        items={publishOptions}
        onSubmit={publish}
        onSelect={selectPath}
      />
      <Footer justify="space-between" align="center" gap={8}>
        <StyledText type="secondary">
          {selectedPath ? (
            <Trans
              defaults="Publish in <em>{{ location }}</em>"
              values={{
                location: selectedPath.title,
              }}
              components={{
                em: <strong />,
              }}
            />
          ) : (
            t("Select a location to publish")
          )}
        </StyledText>
        <Button disabled={!selectedPath} onClick={() => publish()}>
          {t("Publish")}
        </Button>
      </Footer>
    </FlexContainer>
  );
}

const FlexContainer = styled(Flex)`
  margin-left: -24px;
  margin-right: -24px;
  margin-bottom: -24px;
  outline: none;
`;

const Footer = styled(Flex)`
  height: 64px;
  border-top: 1px solid ${(props) => props.theme.horizontalRule};
  padding-left: 24px;
  padding-right: 24px;
`;

const StyledText = styled(Text)`
  ${ellipsis()}
  margin-bottom: 0;
`;

export default observer(DocumentPublish);
