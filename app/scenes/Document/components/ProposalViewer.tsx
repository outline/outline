import { observer } from "mobx-react";
import * as React from "react";
import { useTranslation } from "react-i18next";
import { useHistory } from "react-router-dom";
import { toast } from "sonner";
import styled from "styled-components";
import CodeWordBreak from "@shared/editor/extensions/CodeWordBreak";
import Diff from "@shared/editor/extensions/Diff";
import { ChangesetHelper } from "@shared/editor/lib/ChangesetHelper";
import { richExtensions, withComments } from "@shared/editor/nodes";
import { colorPalette } from "@shared/constants";
import { s } from "@shared/styles";
import type Document from "~/models/Document";
import type Proposal from "~/models/Proposal";
import Button from "~/components/Button";
import type { Props as EditorProps } from "~/components/Editor";
import Editor from "~/components/Editor";
import Flex from "~/components/Flex";
import Text from "~/components/Text";
import Time from "~/components/Time";
import { type Editor as TEditor } from "~/editor";
import useCurrentUser from "~/hooks/useCurrentUser";
import usePolicy from "~/hooks/usePolicy";
import useQuery from "~/hooks/useQuery";
import useStores from "~/hooks/useStores";
import type { ProposalDiff } from "~/stores/ProposalsStore";
import { documentPath } from "~/utils/routeHelpers";
import DocumentTitle from "./DocumentTitle";

type Props = Omit<EditorProps, "extensions" | "defaultValue"> & {
  /** The current document */
  document: Document;
  /** The proposal to display as a future revision of the document */
  proposal: Proposal;
  children?: React.ReactNode;
};

/**
 * Displays a proposal as a future revision of the document — the proposed
 * content with diff highlighting against the live version, and controls for
 * the reviewer to accept or reject the pending changes.
 */
function ProposalViewer(props: Props, ref: React.Ref<TEditor>) {
  const { document, proposal, children } = props;
  const { proposals } = useStores();
  const { t } = useTranslation();
  const history = useHistory();
  const user = useCurrentUser();
  const can = usePolicy(document);
  const query = useQuery();
  const showChanges = query.has("changes");
  const [diff, setDiff] = React.useState<ProposalDiff | null>(null);
  const [isResolving, setIsResolving] = React.useState(false);

  const isAuthor = proposal.authorId === user.id;

  React.useEffect(() => {
    let stale = false;
    proposals
      .fetchDiff(proposal.id)
      .then((result) => {
        if (!stale) {
          setDiff(result);
        }
      })
      .catch(() => toast.error(t("Could not load the proposed changes")));
    return () => {
      stale = true;
    };
  }, [proposals, proposal.id, proposal.updatedAt, t]);

  const extensions = React.useMemo(() => {
    const changeset =
      diff && showChanges
        ? ChangesetHelper.getChangeset(diff.proposedDoc, diff.liveDoc)
        : null;
    return [
      CodeWordBreak,
      ...withComments(richExtensions),
      ...(changeset?.changes ? [new Diff({ changes: changeset.changes })] : []),
    ];
  }, [diff, showChanges]);

  const handleAccept = React.useCallback(async () => {
    setIsResolving(true);
    try {
      await proposals.accept(proposal.id);
      toast.success(t("The proposed changes were applied to the document"));
      history.push(documentPath(document));
    } catch {
      toast.error(t("Could not accept the proposal"));
    } finally {
      setIsResolving(false);
    }
  }, [proposals, proposal.id, document, history, t]);

  const handleReject = React.useCallback(async () => {
    setIsResolving(true);
    try {
      await proposals.reject(proposal.id);
      toast.message(
        isAuthor
          ? t("The proposal was withdrawn")
          : t("The proposal was rejected")
      );
      history.push(documentPath(document));
    } catch {
      toast.error(t("Could not reject the proposal"));
    } finally {
      setIsResolving(false);
    }
  }, [proposals, proposal.id, document, history, isAuthor, t]);

  return (
    <Flex auto column>
      <DocumentTitle
        documentId={document.id}
        title={document.title}
        icon={document.icon}
        color={document.color ?? colorPalette[0]}
        readOnly
      />
      <Meta align="center" gap={12}>
        <Flex column auto>
          <Text weight="bold" size="small">
            {proposal.title}
          </Text>
          <Text type="tertiary" size="xsmall">
            {t("Proposed by {{userName}}", {
              userName: proposal.author.name,
            })}{" "}
            &middot; <Time dateTime={proposal.updatedAt} addSuffix />
            {proposal.rationale ? <> &middot; {proposal.rationale}</> : null}
          </Text>
        </Flex>
        <Flex gap={8} shrink={false}>
          {can.acceptProposal && (
            <Button onClick={handleAccept} disabled={isResolving}>
              {t("Accept")}
            </Button>
          )}
          {(can.rejectProposal || isAuthor) && (
            <Button onClick={handleReject} disabled={isResolving} neutral>
              {isAuthor && !can.rejectProposal ? t("Withdraw") : t("Reject")}
            </Button>
          )}
        </Flex>
      </Meta>
      {diff && (
        <Editor
          key={`${proposal.id}-${proposal.updatedAt}-${showChanges ? "changes" : "no-changes"}`}
          ref={ref}
          defaultValue={diff.proposedDoc}
          extensions={extensions}
          readOnly
        />
      )}
      {children}
    </Flex>
  );
}

const Meta = styled(Flex)`
  border: 1px solid ${s("inputBorder")};
  border-radius: 8px;
  padding: 8px 12px;
  margin: 12px 0;
`;

export default observer(React.forwardRef(ProposalViewer));
