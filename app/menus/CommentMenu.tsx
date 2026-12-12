import { observer } from "mobx-react";
import { EditIcon } from "outline-icons";
import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import type Comment from "~/models/Comment";
import { DropdownMenu } from "~/components/Menu/DropdownMenu";
import { OverflowMenuButton } from "~/components/Menu/OverflowMenuButton";
import {
  copyCommentActionFactory,
  copyCommentLinkActionFactory,
  deleteCommentActionFactory,
  resolveCommentActionFactory,
  unresolveCommentActionFactory,
  viewCommentReactionsActionFactory,
} from "~/actions/definitions/comments";
import usePolicy from "~/hooks/usePolicy";
import { ActionSeparator, createAction } from "~/actions";
import { ActiveDocumentSection } from "~/actions/sections";
import { useMenuAction } from "~/hooks/useMenuAction";

type ActionProps = {
  /** The comment to associate with the menu */
  comment: Comment;
  /** Callback when the "Edit" is selected in the menu */
  onEdit: () => void;
  /** Callback when the comment has been deleted */
  onDelete: () => void;
  /** Callback when the comment has been updated */
  onUpdate: (attrs: { resolved: boolean }) => void;
  /** Returns the text the user selected in the comment, if any */
  getSelectedText?: () => string;
};

/**
 * Builds the root menu action with the standard comment actions.
 *
 * @param props.comment the comment to act on.
 * @param props.onEdit callback when "Edit" is selected.
 * @param props.onDelete callback when the comment has been deleted.
 * @param props.onUpdate callback when the comment has been updated.
 * @param props.getSelectedText returns the selected text to copy, if any.
 * @returns the root menu action.
 */
export function useCommentMenuAction({
  comment,
  onEdit,
  onDelete,
  onUpdate,
  getSelectedText,
}: ActionProps) {
  const { t } = useTranslation();
  const can = usePolicy(comment);

  const actions = useMemo(
    () => [
      createAction({
        name: `${t("Edit")}…`,
        icon: <EditIcon />,
        section: ActiveDocumentSection,
        visible: can.update && !comment.isResolved,
        perform: onEdit,
      }),
      resolveCommentActionFactory({
        comment,
        onResolve: () => onUpdate({ resolved: true }),
      }),
      unresolveCommentActionFactory({
        comment,
        onUnresolve: () => onUpdate({ resolved: false }),
      }),
      viewCommentReactionsActionFactory({
        comment,
      }),
      copyCommentActionFactory({ comment, getSelectedText }),
      copyCommentLinkActionFactory({ comment }),
      ActionSeparator,
      deleteCommentActionFactory({ comment, onDelete }),
    ],
    [t, comment, can.update, onEdit, onUpdate, onDelete, getSelectedText]
  );

  return useMenuAction(actions);
}

type Props = ActionProps & {
  /** CSS class name */
  className?: string;
};

function CommentMenu({ className, ...rest }: Props) {
  const { t } = useTranslation();
  const rootAction = useCommentMenuAction(rest);

  return (
    <DropdownMenu
      action={rootAction}
      align="end"
      ariaLabel={t("Comment options")}
      modal={false}
    >
      <OverflowMenuButton className={className} />
    </DropdownMenu>
  );
}

export default observer(CommentMenu);
