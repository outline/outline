import * as React from "react";
import { Link } from "react-router-dom";
import { richExtensions } from "@shared/editor/nodes";
import type { UnfurlResourceType, UnfurlResponse } from "@shared/types";
import { sanitizeImageSrc } from "@shared/utils/urls";
import Editor from "~/components/Editor";
import Flex from "~/components/Flex";
import ErrorBoundary from "../ErrorBoundary";
import useStores from "~/hooks/useStores";
import { observer } from "mobx-react";
import DocumentBreadcrumb from "~/components/DocumentBreadcrumb";
import OwnersLabel from "~/components/OwnersLabel";
import {
  Preview,
  Title,
  Info,
  Card,
  CardContent,
  Description,
  BreadcrumbContainer,
  Thumbnail,
} from "./Components";

type Props = Omit<UnfurlResponse[UnfurlResourceType.Document], "type"> & {
  ref?: React.Ref<HTMLDivElement>;
};

const HoverPreviewDocument = observer(
  ({
    url,
    id,
    title,
    summary,
    thumbnailUrl,
    lastActivityByViewer,
    ref,
  }: Props) => {
    const parsedUrl = new URL(url, window.location.href);
    const [failedSrc, setFailedSrc] = React.useState<string>();

    // A link to a heading previews that section, which includes its own images.
    const imageSrc = parsedUrl.hash
      ? undefined
      : sanitizeImageSrc(thumbnailUrl);

    const { documents } = useStores();
    const document = documents.get(id);

    // We only need to fetch the document.
    // DocumentBreadcrumb handles loading the collection and relations internally.
    React.useEffect(() => {
      if (!document) {
        void documents.fetch(id);
      }
    }, [id, document, documents]);

    const content = (
      <Flex column ref={ref}>
        {imageSrc && imageSrc !== failedSrc && (
          <Thumbnail
            src={imageSrc}
            alt=""
            onError={() => setFailedSrc(imageSrc)}
          />
        )}
        <Card>
          <CardContent>
            <ErrorBoundary showTitle={false} reloadOnChunkMissing={false}>
              <Flex column gap={2}>
                {/* Wrap the built-in breadcrumb in your container for CSS spacing */}
                {document && (
                  <BreadcrumbContainer>
                    <DocumentBreadcrumb document={document} onlyText />
                  </BreadcrumbContainer>
                )}

                <Title>{title}</Title>
                {lastActivityByViewer && <Info>{lastActivityByViewer}</Info>}
                {document && document.allOwnerIds.length > 0 && (
                  <Info>
                    <OwnersLabel ownerIds={document.allOwnerIds} />
                  </Info>
                )}
                <Description as="div">
                  <React.Suspense fallback={<div />}>
                    <Editor
                      key={id}
                      extensions={richExtensions}
                      defaultValue={summary}
                      embedsDisabled
                      readOnly
                    />
                  </React.Suspense>
                </Description>
              </Flex>
            </ErrorBoundary>
          </CardContent>
        </Card>
      </Flex>
    );

    if (parsedUrl.origin !== window.location.origin) {
      return (
        <Preview as="a" href={url}>
          {content}
        </Preview>
      );
    }

    return (
      <Preview
        as={Link}
        to={`${parsedUrl.pathname}${parsedUrl.search}${parsedUrl.hash}`}
      >
        {content}
      </Preview>
    );
  }
);

export default HoverPreviewDocument;
