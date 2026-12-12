import { observer } from "mobx-react";
import type * as React from "react";
import { useTranslation } from "react-i18next";
import type Comment from "~/models/Comment";
import { ContextMenu } from "~/components/Menu/ContextMenu";
import { QuickReactions } from "~/components/Reactions/QuickReactions";
import { useCommentMenuAction } from "./CommentMenu";

type Props = {
  /** The comment for which the menu is to be shown */
  comment: Comment;
  /** The element that opens the menu when right clicked */
  children: React.ReactNode;
  /** Whether to show the native context menu instead, e.g. while editing */
  disabled?: boolean;
  /** Callback when "Edit" is selected in the menu */
  onEdit: () => void;
  /** Callback when the comment has been deleted */
  onDelete: () => void;
  /** Callback when the comment has been updated */
  onUpdate: (attrs: { resolved: boolean }) => void;
  /** Returns the text the user selected in the comment, if any */
  getSelectedText?: () => string;
  /** Callback when the user intends to add a reaction */
  onAddReaction: (emoji: string) => Promise<void>;
  /** Callback when the user intends to remove a reaction */
  onRemoveReaction: (emoji: string) => Promise<void>;
  /** Callback to open the full reaction picker, optionally at a position */
  onOpenReactionPicker: (anchorRect?: DOMRect) => void;
};

/**
 * Wraps its children in a right click context menu offering quick reactions
 * and the standard comment actions.
 */
export const CommentContextMenu = observer(function CommentContextMenu_({
  comment,
  children,
  disabled,
  onEdit,
  onDelete,
  onUpdate,
  getSelectedText,
  onAddReaction,
  onRemoveReaction,
  onOpenReactionPicker,
}: Props) {
  const { t } = useTranslation();
  const action = useCommentMenuAction({
    comment,
    onEdit,
    onDelete,
    onUpdate,
    getSelectedText,
  });

  if (disabled) {
    return <>{children}</>;
  }

  return (
    <ContextMenu
      action={action}
      ariaLabel={t("Comment options")}
      header={
        comment.isResolved ? undefined : (
          <QuickReactions
            reactions={comment.reactions}
            onAddReaction={onAddReaction}
            onRemoveReaction={onRemoveReaction}
            onOpenPicker={onOpenReactionPicker}
          />
        )
      }
    >
      {children}
    </ContextMenu>
  );
});
