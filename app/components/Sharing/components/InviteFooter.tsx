import { observer } from "mobx-react";
import { useId } from "react";
import { useTranslation } from "react-i18next";
import styled from "styled-components";
import Flex from "@shared/components/Flex";
import { s } from "@shared/styles";
import type { CollectionPermission, DocumentPermission } from "@shared/types";
import Button from "~/components/Button";
import { fadeIn } from "~/styles/animations";
import InputMemberPermissionSelect from "~/components/InputMemberPermissionSelect";
import Switch from "~/components/Switch";
import Tooltip from "~/components/Tooltip";
import useStores from "~/hooks/useStores";
import type { Action, OwnerSelectValue, Permission } from "~/types";

/**
 * The height of the invite footer in pixels: equal 12px space above and below
 * the 32px button, and the top border.
 */
export const InviteFooterHeight = 12 + 32 + 12 + 1;

type InvitePermission =
  | CollectionPermission
  | DocumentPermission
  | typeof OwnerSelectValue;

interface Props {
  /** The ids of the pending users and groups. */
  pendingIds: string[];
  /** The permission to grant to the pending people. */
  permission: InvitePermission;
  /** The permissions that can be selected. */
  permissions: Permission[];
  /** The action that adds the pending people. */
  action: Action;
  /** Callback when the permission changes. */
  onChange: (permission: InvitePermission) => void;
  /** Whether to notify the people that are added. */
  notify: boolean;
  /** Callback when the notify switch changes. */
  onNotifyChange: (notify: boolean) => void;
  /** Whether the notify switch is disabled, as owners are always notified. */
  notifyDisabled: boolean;
}

/**
 * A footer that stays at the bottom of the share popover while people are
 * pending, with the options for the invite and the button to submit it.
 */
export const InviteFooter = observer(function InviteFooter({
  pendingIds,
  permission,
  permissions,
  action,
  onChange,
  notify,
  onNotifyChange,
  notifyDisabled,
}: Props) {
  const { t } = useTranslation();
  const { groups } = useStores();
  const notifyId = useId();

  // Groups count as their members, a person in two groups is counted twice.
  const count = pendingIds.reduce(
    (sum, id) => sum + Math.max(groups.get(id)?.memberCount ?? 1, 1),
    0
  );

  return (
    <Footer align="center" gap={8}>
      <Tooltip
        content={notifyDisabled ? t("Owners are always notified") : undefined}
      >
        <NotifyLabel htmlFor={notifyId} $disabled={notifyDisabled}>
          <Switch
            id={notifyId}
            checked={notifyDisabled || notify}
            onChange={onNotifyChange}
            disabled={notifyDisabled}
            width={26}
            height={14}
          />
          {t("Notify people")}
        </NotifyLabel>
      </Tooltip>
      <Flex gap={8} style={{ marginLeft: "auto" }}>
        <InputMemberPermissionSelect
          permissions={permissions}
          onChange={onChange}
          value={permission}
        />
        <Button action={action}>
          {count > 1 ? t("Add {{ count }}", { count }) : t("Add")}
        </Button>
      </Flex>
    </Footer>
  );
});

const Footer = styled(Flex)`
  position: sticky;
  z-index: 1;
  bottom: -12px;
  height: ${InviteFooterHeight}px;
  margin: 12px -24px -12px;
  padding: 0 12px;
  background: ${s("menuBackground")};
  border-top: 1px solid ${s("inputBorder")};
  animation: ${fadeIn} 150ms ease-in-out;
`;

const NotifyLabel = styled.label<{ $disabled: boolean }>`
  display: flex;
  align-items: center;
  gap: 8px;
  /* Ends the switch at the avatar edge, so the label lines up with the names. */
  margin-inline-start: 10px;
  font-size: 13px;
  color: ${s("textSecondary")};
  user-select: none;
  cursor: ${(props) => (props.$disabled ? "default" : "var(--pointer)")};
  opacity: ${(props) => (props.$disabled ? 0.6 : 1)};
`;
