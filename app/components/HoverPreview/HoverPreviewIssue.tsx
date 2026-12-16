import * as React from "react";
import { Trans, useTranslation } from "react-i18next";
import styled from "styled-components";
import { Backticks } from "@shared/components/Backticks";
import { IssueStatusIcon } from "@shared/components/IssueStatusIcon";
import { richExtensions } from "@shared/editor/nodes";
import type { UnfurlResourceType, UnfurlResponse } from "@shared/types";
import { Avatar, AvatarSize } from "~/components/Avatar";
import Editor from "~/components/Editor";
import Flex from "~/components/Flex";
import Text from "../Text";
import Time from "../Time";
import {
  Preview,
  Title,
  Description,
  Card,
  CardContent,
  Label,
  Info,
  Divider,
  MetadataRow,
  MetadataLabel,
} from "./Components";

type Props = Omit<UnfurlResponse[UnfurlResourceType.Issue], "type"> & {
  ref?: React.Ref<HTMLDivElement>;
};

function HoverPreviewIssue({
  url,
  id,
  title,
  description,
  author,
  labels,
  state,
  createdAt,
  assignee,
  dueDate,
  ref,
}: Props) {
  const { t } = useTranslation();
  const authorName = author.name;

  return (
    <Preview as="a" href={url} target="_blank" rel="noopener noreferrer">
      <Flex column ref={ref}>
        <Card fadeOut={false}>
          <CardContent>
            <Flex gap={2} column>
              <Title>
                <StyledIssueStatusIcon state={state} size={18} />
                <span>
                  <Backticks content={title} />
                  {id && (
                    <>
                      &nbsp;<Text type="tertiary">{id}</Text>
                    </>
                  )}
                </span>
              </Title>
              <Flex align="center" gap={6}>
                <Avatar src={author.avatarUrl} size={18} />
                <Info>
                  <Trans>
                    {{ authorName }} created{" "}
                    <Time dateTime={createdAt} addSuffix />
                  </Trans>
                </Info>
              </Flex>
              {description && (
                <Description as="div">
                  <React.Suspense fallback={<div />}>
                    <Editor
                      extensions={richExtensions}
                      defaultValue={description}
                      embedsDisabled
                      readOnly
                    />
                  </React.Suspense>
                </Description>
              )}

              {(assignee || dueDate) && (
                <>
                  <Divider />

                  {assignee && (
                    <MetadataRow>
                      <MetadataLabel>{t("Assignee")}</MetadataLabel>
                      <Flex align="center" gap={6}>
                        <Avatar
                          src={assignee.avatarUrl}
                          size={AvatarSize.Toast}
                        />
                        <Text size="small">{assignee.name}</Text>
                      </Flex>
                    </MetadataRow>
                  )}

                  {dueDate && (
                    <MetadataRow>
                      <MetadataLabel>{t("Due date")}</MetadataLabel>
                      <Text size="small">
                        <Time dateTime={dueDate} addSuffix />
                      </Text>
                    </MetadataRow>
                  )}
                </>
              )}

              {labels.length > 0 && (
                <Flex wrap gap={6} style={{ marginTop: 8 }}>
                  {labels.map((label, index) => (
                    <Label key={index} color={label.color}>
                      {label.name}
                    </Label>
                  ))}
                </Flex>
              )}
            </Flex>
          </CardContent>
        </Card>
      </Flex>
    </Preview>
  );
}

const StyledIssueStatusIcon = styled(IssueStatusIcon)`
  margin-top: 2px;
`;

export default HoverPreviewIssue;
