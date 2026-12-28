import { observer } from "mobx-react";
import * as React from "react";
import { useTranslation } from "react-i18next";
import styled from "styled-components";
import { hover, s } from "@shared/styles";
import type { NavigationNode, ResourceAccessGrant } from "@shared/types";
import { NavigationNodeType } from "@shared/types";
import { OAuthClientValidation } from "@shared/validations";
import Button from "~/components/Button";
import DocumentExplorer from "~/components/DocumentExplorer";
import Flex from "~/components/Flex";
import PlaceholderText from "~/components/PlaceholderText";
import Text from "~/components/Text";
import useCollectionTrees from "~/hooks/useCollectionTrees";
import useRequest from "~/hooks/useRequest";
import useStores from "~/hooks/useStores";

type Props = {
  /** The chosen resources, or null when access is not limited. */
  value: ResourceAccessGrant | null;
  /** Called when the choice changes. */
  onChange: (value: ResourceAccessGrant | null) => void;
};

const emptyGrant: ResourceAccessGrant = { collectionIds: [], documentIds: [] };

/**
 * Whether the choice can be submitted. Limited access needs at least one
 * resource, and no more than the server accepts.
 *
 * @param value The chosen resources, or null when access is not limited.
 * @returns true if the choice is valid.
 */
export function isValidResourceAccess(value: ResourceAccessGrant | null) {
  if (!value) {
    return true;
  }
  const { collectionIds, documentIds } = value;
  const max = OAuthClientValidation.maxGrantedResources;

  return (
    collectionIds.length + documentIds.length > 0 &&
    collectionIds.length <= max &&
    documentIds.length <= max
  );
}

/**
 * Lets the user give an application access to everything, or to specific
 * documents and collections only.
 */
export const ResourceAccessPicker = observer(function ResourceAccessPicker_({
  value,
  onChange,
}: Props) {
  const { t } = useTranslation();
  const isLimited = !!value;
  const count = value
    ? value.collectionIds.length + value.documentIds.length
    : 0;

  const handleSelect = React.useCallback(
    (nodes: NavigationNode[]) => {
      const isCollection = (node: NavigationNode) =>
        node.type === NavigationNodeType.Collection;

      onChange({
        collectionIds: nodes.filter(isCollection).map((node) => node.id),
        documentIds: nodes
          .filter((node) => !isCollection(node))
          .map((node) => node.id),
      });
    },
    [onChange]
  );

  return (
    <Fieldset>
      <Legend>{t("Choose what to share")}</Legend>
      <Flex gap={8} column>
        <Option>
          <input
            type="radio"
            name="resource_access_type"
            checked={!isLimited}
            onChange={() => onChange(null)}
          />
          <span>
            <Text as="div" size="small" weight="bold">
              {t("All access")}
            </Text>
            <Text as="div" size="small" type="tertiary">
              {t("Everything that you can access, now and in the future")}
            </Text>
          </span>
        </Option>
        <Option>
          <input
            type="radio"
            name="resource_access_type"
            checked={isLimited}
            onChange={() => onChange(emptyGrant)}
          />
          <span>
            <Text as="div" size="small" weight="bold">
              {t("Specific documents and collections")}
            </Text>
            <Text as="div" size="small" type="tertiary">
              {t("Includes everything nested within your selection")}
            </Text>
          </span>
        </Option>
      </Flex>
      {isLimited && (
        <>
          <Explorer onSelect={handleSelect} />
          <Text
            as="p"
            size="small"
            type="tertiary"
            role="status"
            style={{ margin: "8px 0 0" }}
          >
            {count
              ? t("{{ count }} item selected", { count })
              : t("Select at least one document or collection to continue")}
          </Text>
        </>
      )}
    </Fieldset>
  );
});

const Explorer = observer(function Explorer_({
  onSelect,
}: {
  onSelect: (nodes: NavigationNode[]) => void;
}) {
  const { t } = useTranslation();
  const { collections } = useStores();
  const collectionTrees = useCollectionTrees();
  const { error, loaded, request } = useRequest(
    React.useCallback(() => collections.fetchAll(), [collections]),
    true
  );

  if (error) {
    return (
      <Panel>
        <Flex align="center" justify="space-between" gap={8}>
          <Text size="small" type="secondary">
            {t("Your collections could not be loaded")}
          </Text>
          <Button type="button" onClick={request} neutral>
            {t("Retry")}
          </Button>
        </Flex>
      </Panel>
    );
  }

  if (!loaded) {
    return (
      <Panel aria-busy>
        <PlaceholderText />
        <PlaceholderText />
        <PlaceholderText />
      </Panel>
    );
  }

  return (
    <ExplorerPanel>
      <DocumentExplorer
        items={collectionTrees}
        onSelect={onSelect}
        autoFocus={false}
        listHeight="260px"
        horizontalPadding={8}
        multiple
        showDocuments
      />
    </ExplorerPanel>
  );
});

const Fieldset = styled.fieldset`
  width: 100%;
  min-width: 0;
  margin: 0;
  padding: 0;
  border: 0;
`;

const Legend = styled.legend`
  padding: 0;
  margin-bottom: 8px;
  font-size: 14px;
  font-weight: 500;
  color: ${s("textSecondary")};
`;

const Option = styled.label`
  display: flex;
  align-items: flex-start;
  gap: 10px;
  padding: 12px;
  border-radius: 8px;
  cursor: var(--pointer);
  background: ${s("backgroundSecondary")};
  box-shadow: inset 0 0 0 2px transparent;
  transition: box-shadow 100ms ease-in-out;

  input {
    margin: 3px 0 0;
    flex-shrink: 0;
    accent-color: ${s("accent")};
  }

  &: ${hover} {
    background: ${s("backgroundTertiary")};
  }

  &:has(input:checked) {
    box-shadow: inset 0 0 0 2px ${s("accent")};
  }

  &:has(input:focus-visible) {
    outline: 2px solid ${s("accent")};
    outline-offset: 2px;
  }
`;

const Panel = styled.div`
  margin-top: 8px;
  padding: 12px;
  border: 1px solid ${s("inputBorder")};
  border-radius: 8px;
`;

const ExplorerPanel = styled(Panel)`
  padding: 8px 0;
  overflow: hidden;
`;
