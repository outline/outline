import { observer } from "mobx-react";
import { ReactionIcon } from "outline-icons";
import { transparentize } from "polished";
import * as ContextMenuPrimitive from "radix-ui/context-menu";
import * as DropdownMenuPrimitive from "radix-ui/dropdown-menu";
import { useTranslation } from "react-i18next";
import styled from "styled-components";
import { s } from "@shared/styles";
import type { ReactionSummary } from "@shared/types";
import { IconType } from "@shared/types";
import { getEmojis } from "@shared/utils/emoji";
import { Emoji } from "~/components/Emoji";
import Flex from "~/components/Flex";
import { useIconState } from "~/components/IconPicker/useIconState";
import { MenuSeparator } from "~/components/primitives/Menu";
import { useMenuContext } from "~/components/primitives/Menu/MenuContext";
import useCurrentUser from "~/hooks/useCurrentUser";

type Props = {
  /** Active reactions on the model. */
  reactions: ReactionSummary[];
  /** Callback when the user intends to add the reaction. */
  onAddReaction: (emoji: string) => Promise<void>;
  /** Callback when the user intends to remove the reaction. */
  onRemoveReaction: (emoji: string) => Promise<void>;
  /** Callback to open the full reaction picker at the top edge of the menu. */
  onOpenPicker: (anchorRect?: DOMRect) => void;
};

/**
 * A row of the user's most frequent emoji, padded with common defaults, for
 * use at the top of a menu. Each item toggles the current user's reaction.
 */
export const QuickReactions = observer(function QuickReactions_({
  reactions,
  onAddReaction,
  onRemoveReaction,
  onOpenPicker,
}: Props) {
  const { t } = useTranslation();
  const user = useCurrentUser();
  const { variant } = useMenuContext();
  const { frequentIcons, emojiSkinTone, incrementIconCount } = useIconState(
    IconType.Emoji
  );
  const emojis = getEmojis({
    ids: [...new Set([...frequentIcons, ...DEFAULT_EMOJI_IDS])].slice(
      0,
      DEFAULT_EMOJI_IDS.length
    ),
    skinTone: emojiSkinTone,
  });
  const Primitive =
    variant === "dropdown" ? DropdownMenuPrimitive : ContextMenuPrimitive;

  return (
    <>
      <Row align="center" justify="space-between">
        {emojis.map(({ id, value }) => {
          const checked = !!reactions
            .find((r) => r.emoji === value)
            ?.userIds.includes(user.id);

          return (
            <Primitive.CheckboxItem
              key={id}
              checked={checked}
              onCheckedChange={(isChecked) => {
                if (!isChecked) {
                  void onRemoveReaction(value);
                  return;
                }
                incrementIconCount(id);
                void onAddReaction(value);
              }}
              asChild
            >
              <Button aria-label={`:${id}:`}>
                <Emoji size={20}>{value}</Emoji>
              </Button>
            </Primitive.CheckboxItem>
          );
        })}
        <Primitive.Item
          onSelect={(event) => {
            const menu =
              event.target instanceof Element
                ? event.target.closest("[data-radix-menu-content]")
                : null;
            const rect = menu?.getBoundingClientRect();
            onOpenPicker(rect && new DOMRect(rect.x, rect.y, rect.width, 0));
          }}
          asChild
        >
          <Button aria-label={t("Add reaction")}>
            <ReactionIcon size={22} />
          </Button>
        </Primitive.Item>
      </Row>
      <MenuSeparator />
    </>
  );
});

/** Shown when the user has used fewer frequent emoji than the row holds. */
const DEFAULT_EMOJI_IDS = ["+1", "-1", "heart", "joy", "tada"];

const Row = styled(Flex)`
  padding: 2px 4px;
  gap: 4px;
`;

const Button = styled.button`
  display: flex;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 32px;
  padding: 0;
  border: 0;
  border-radius: 50%;
  background: none;
  color: ${s("textSecondary")};
  cursor: var(--pointer);
  outline: 0;

  &[data-state="checked"] {
    background: ${(props) => transparentize(0.7, props.theme.accent)};
  }

  &[data-highlighted] {
    background: ${s("backgroundQuaternary")};
  }

  &[data-state="checked"][data-highlighted] {
    background: ${(props) => transparentize(0.5, props.theme.accent)};
  }
`;
