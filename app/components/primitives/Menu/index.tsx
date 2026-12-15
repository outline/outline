import * as ContextMenuPrimitive from "radix-ui/context-menu";
import * as DropdownMenuPrimitive from "radix-ui/dropdown-menu";
import * as Components from "../components/Menu";
import type { LocationDescriptor } from "history";
import * as React from "react";
import Tooltip from "~/components/Tooltip";
import { CheckmarkIcon } from "outline-icons";
import { normalizeKeyDisplay, shortcutSeparator } from "@shared/utils/keyboard";
import { useMenuContext } from "./MenuContext";

type MenuProps = React.ComponentPropsWithoutRef<
  typeof DropdownMenuPrimitive.Root
> &
  React.ComponentPropsWithoutRef<typeof ContextMenuPrimitive.Root>;

const Menu = ({ children, ...rest }: MenuProps) => {
  const { variant } = useMenuContext();

  const Root =
    variant === "dropdown"
      ? DropdownMenuPrimitive.Root
      : ContextMenuPrimitive.Root;

  return <Root {...rest}>{children}</Root>;
};

type SubMenuProps = React.ComponentPropsWithoutRef<
  typeof DropdownMenuPrimitive.Sub
> &
  React.ComponentPropsWithoutRef<typeof ContextMenuPrimitive.Sub>;

const SubMenu = ({ children, ...rest }: SubMenuProps) => {
  const { variant } = useMenuContext();

  const Sub =
    variant === "dropdown"
      ? DropdownMenuPrimitive.Sub
      : ContextMenuPrimitive.Sub;

  return <Sub {...rest}>{children}</Sub>;
};

type TriggerProps = React.ComponentPropsWithoutRef<
  typeof DropdownMenuPrimitive.Trigger
> &
  React.ComponentPropsWithoutRef<typeof ContextMenuPrimitive.Trigger> & {
    ref?: React.Ref<
      | React.ComponentRef<typeof DropdownMenuPrimitive.Trigger>
      | React.ComponentRef<typeof ContextMenuPrimitive.Trigger>
    >;
  };

function MenuTrigger(props: TriggerProps) {
  const { variant } = useMenuContext();
  const { ref, children, ...rest } = props;

  const Trigger =
    variant === "dropdown"
      ? DropdownMenuPrimitive.Trigger
      : ContextMenuPrimitive.Trigger;

  return (
    // The trigger element type depends on the variant, so the forwarded ref is
    // a union that neither primitive accepts on its own.
    <Trigger
      ref={ref as React.Ref<HTMLButtonElement & HTMLSpanElement>}
      {...rest}
      asChild
    >
      {children}
    </Trigger>
  );
}
MenuTrigger.displayName = "MenuTrigger";

type ContentProps = React.ComponentPropsWithoutRef<
  typeof DropdownMenuPrimitive.Content
> &
  React.ComponentPropsWithoutRef<typeof ContextMenuPrimitive.Content> & {
    ref?: React.Ref<React.ComponentRef<typeof DropdownMenuPrimitive.Content>>;
    /** The largest height of the menu, defaults to 85vh. */
    maxHeight?: string;
    /** Show the menu at once, without the opening animation. */
    skipAnimation?: boolean;
  };

function MenuContent(props: ContentProps) {
  const { variant } = useMenuContext();
  const { ref, children, maxHeight, skipAnimation, ...rest } = props;

  const Portal =
    variant === "dropdown"
      ? DropdownMenuPrimitive.Portal
      : ContextMenuPrimitive.Portal;

  const Content =
    variant === "dropdown"
      ? DropdownMenuPrimitive.Content
      : ContextMenuPrimitive.Content;

  const offsetProp =
    variant === "dropdown" ? { sideOffset: 4 } : { alignOffset: 4 };

  const contentProps = {
    maxHeightVar:
      variant === "dropdown"
        ? "--radix-dropdown-menu-content-available-height"
        : "--radix-context-menu-content-available-height",
    transformOriginVar:
      variant === "dropdown"
        ? "--radix-dropdown-menu-content-transform-origin"
        : "--radix-context-menu-content-transform-origin",
  };

  return (
    <Portal>
      <Content ref={ref} {...offsetProp} {...rest} collisionPadding={6} asChild>
        <Components.MenuContent
          {...contentProps}
          maxHeight={maxHeight}
          $skipAnimation={skipAnimation}
          hiddenScrollbars
        >
          {children}
        </Components.MenuContent>
      </Content>
    </Portal>
  );
}
MenuContent.displayName = "MenuContent";

type SubMenuTriggerProps = BaseItemProps &
  React.ComponentPropsWithoutRef<typeof DropdownMenuPrimitive.SubTrigger> &
  React.ComponentPropsWithoutRef<typeof ContextMenuPrimitive.SubTrigger> & {
    ref?: React.Ref<
      React.ComponentRef<typeof DropdownMenuPrimitive.SubTrigger>
    >;
  };

function SubMenuTrigger(props: SubMenuTriggerProps) {
  const { variant } = useMenuContext();
  const { ref, label, icon, disabled, ...rest } = props;

  const Trigger =
    variant === "dropdown"
      ? DropdownMenuPrimitive.SubTrigger
      : ContextMenuPrimitive.SubTrigger;

  return (
    <Trigger ref={ref} {...rest} asChild>
      <Components.MenuSubTrigger disabled={disabled}>
        {icon}
        <Components.MenuLabel>{label}</Components.MenuLabel>
        <Components.MenuDisclosure />
      </Components.MenuSubTrigger>
    </Trigger>
  );
}
SubMenuTrigger.displayName = "SubMenuTrigger";

type SubMenuContentProps = React.ComponentPropsWithoutRef<
  typeof DropdownMenuPrimitive.SubContent
> &
  React.ComponentPropsWithoutRef<typeof ContextMenuPrimitive.SubContent> & {
    ref?: React.Ref<
      React.ComponentRef<typeof DropdownMenuPrimitive.SubContent>
    >;
  };

function SubMenuContent(props: SubMenuContentProps) {
  const { variant } = useMenuContext();
  const { ref, children, ...rest } = props;

  const Portal =
    variant === "dropdown"
      ? DropdownMenuPrimitive.Portal
      : ContextMenuPrimitive.Portal;

  const Content =
    variant === "dropdown"
      ? DropdownMenuPrimitive.SubContent
      : ContextMenuPrimitive.SubContent;

  const contentProps = {
    maxHeightVar:
      variant === "dropdown"
        ? "--radix-dropdown-menu-content-available-height"
        : "--radix-context-menu-content-available-height",
    transformOriginVar:
      variant === "dropdown"
        ? "--radix-dropdown-menu-content-transform-origin"
        : "--radix-context-menu-content-transform-origin",
  };

  return (
    <Portal>
      <Content ref={ref} {...rest} collisionPadding={6} asChild>
        <Components.MenuContent {...contentProps} hiddenScrollbars>
          {children}
        </Components.MenuContent>
      </Content>
    </Portal>
  );
}
SubMenuContent.displayName = "SubMenuContent";

type MenuGroupProps = {
  label: string;
  items: React.ReactNode[];
} & Omit<
  React.ComponentPropsWithoutRef<typeof DropdownMenuPrimitive.Group>,
  "children" | "asChild"
> &
  Omit<
    React.ComponentPropsWithoutRef<typeof ContextMenuPrimitive.Group>,
    "children" | "asChild"
  > & {
    ref?: React.Ref<React.ComponentRef<typeof DropdownMenuPrimitive.Group>>;
  };

function MenuGroup(props: MenuGroupProps) {
  const { variant } = useMenuContext();
  const { ref, label, items, ...rest } = props;

  const Group =
    variant === "dropdown"
      ? DropdownMenuPrimitive.Group
      : ContextMenuPrimitive.Group;

  return (
    <Group ref={ref} {...rest}>
      <MenuLabel>{label}</MenuLabel>
      {items}
    </Group>
  );
}
MenuGroup.displayName = "MenuGroup";

type BaseItemProps = {
  label: string;
  icon?: React.ReactElement;
  disabled?: boolean;
  shortcut?: string[];
  /** Additional content displayed at the end of the item. */
  badge?: React.ReactNode;
};

/**
 * Renders a keyboard shortcut as formatted key symbols.
 *
 * @param shortcut - array of key strings (e.g. ["Meta+Shift+l"]).
 * @returns rendered shortcut element or null.
 */
function MenuItemShortcut({ shortcut }: { shortcut?: string[] }) {
  if (!shortcut?.length) {
    return null;
  }

  return (
    <Components.MenuShortcut>
      {shortcut.map((sc, scIndex) =>
        sc.split("+").flatMap((key, keyIndex, arr) => {
          const el = (
            <span key={`${scIndex}-${keyIndex}`}>
              {normalizeKeyDisplay(key, true)}
            </span>
          );
          return keyIndex < arr.length - 1 && shortcutSeparator
            ? [el, shortcutSeparator]
            : [el];
        })
      )}
    </Components.MenuShortcut>
  );
}

type MenuButtonProps = BaseItemProps & {
  onClick: (event: React.MouseEvent<HTMLButtonElement>) => void;
  tooltip?: React.ReactNode;
  description?: string;
  selected?: boolean;
  dangerous?: boolean;
} & Omit<
    React.ComponentPropsWithoutRef<typeof DropdownMenuPrimitive.Item>,
    "children" | "asChild" | "onClick"
  > &
  Omit<
    React.ComponentPropsWithoutRef<typeof ContextMenuPrimitive.Item>,
    "children" | "asChild" | "onClick"
  > & {
    ref?: React.Ref<React.ComponentRef<typeof DropdownMenuPrimitive.Item>>;
  };

function MenuButton(props: MenuButtonProps) {
  const { variant } = useMenuContext();
  const {
    ref,
    label,
    icon,
    tooltip,
    description,
    disabled,
    selected,
    dangerous,
    shortcut,
    badge,
    onClick,
    ...rest
  } = props;

  const Item =
    variant === "dropdown"
      ? DropdownMenuPrimitive.Item
      : ContextMenuPrimitive.Item;

  const button = (
    <Item ref={ref} disabled={disabled} {...rest} asChild>
      <Components.MenuButton
        disabled={disabled}
        $dangerous={dangerous}
        onClick={onClick}
      >
        {icon}
        <Components.MenuItemLabel label={label} description={description} />
        {badge && <Components.MenuBadge>{badge}</Components.MenuBadge>}
        {selected !== undefined && (
          <Components.SelectedIconWrapper aria-hidden>
            {selected ? <CheckmarkIcon size={18} /> : null}
          </Components.SelectedIconWrapper>
        )}
        <MenuItemShortcut shortcut={shortcut} />
      </Components.MenuButton>
    </Item>
  );

  return tooltip ? (
    <Tooltip content={tooltip} side="bottom">
      <div>{button}</div>
    </Tooltip>
  ) : (
    <>{button}</>
  );
}
MenuButton.displayName = "MenuButton";

type MenuInternalLinkProps = BaseItemProps & {
  to: LocationDescriptor;
} & Omit<
    React.ComponentPropsWithoutRef<typeof DropdownMenuPrimitive.Item>,
    "children" | "asChild" | "onClick"
  > &
  Omit<
    React.ComponentPropsWithoutRef<typeof ContextMenuPrimitive.Item>,
    "children" | "asChild" | "onClick"
  > & {
    ref?: React.Ref<React.ComponentRef<typeof DropdownMenuPrimitive.Item>>;
  };

function MenuInternalLink(props: MenuInternalLinkProps) {
  const { variant } = useMenuContext();
  const { ref, label, icon, disabled, shortcut, badge, to, ...rest } = props;

  const Item =
    variant === "dropdown"
      ? DropdownMenuPrimitive.Item
      : ContextMenuPrimitive.Item;

  return (
    <Item ref={ref} disabled={disabled} {...rest} asChild>
      <Components.MenuInternalLink to={to} disabled={disabled}>
        {icon}
        <Components.MenuLabel>{label}</Components.MenuLabel>
        {badge && <Components.MenuBadge>{badge}</Components.MenuBadge>}
        <MenuItemShortcut shortcut={shortcut} />
      </Components.MenuInternalLink>
    </Item>
  );
}
MenuInternalLink.displayName = "MenuInternalLink";

type MenuExternalLinkProps = BaseItemProps & {
  href: string;
  target?: string;
} & Omit<
    React.ComponentPropsWithoutRef<typeof DropdownMenuPrimitive.Item>,
    "children" | "asChild" | "onClick"
  > &
  Omit<
    React.ComponentPropsWithoutRef<typeof ContextMenuPrimitive.Item>,
    "children" | "asChild" | "onClick"
  > & {
    ref?: React.Ref<React.ComponentRef<typeof DropdownMenuPrimitive.Item>>;
  };

function MenuExternalLink(props: MenuExternalLinkProps) {
  const { variant } = useMenuContext();
  const { ref, label, icon, disabled, shortcut, badge, href, target, ...rest } =
    props;

  const Item =
    variant === "dropdown"
      ? DropdownMenuPrimitive.Item
      : ContextMenuPrimitive.Item;

  return (
    <Item ref={ref} disabled={disabled} {...rest} asChild>
      <Components.MenuExternalLink
        href={href}
        target={target}
        disabled={disabled}
      >
        {icon}
        <Components.MenuLabel>{label}</Components.MenuLabel>
        {badge && <Components.MenuBadge>{badge}</Components.MenuBadge>}
        <MenuItemShortcut shortcut={shortcut} />
      </Components.MenuExternalLink>
    </Item>
  );
}
MenuExternalLink.displayName = "MenuExternalLink";

type MenuSeparatorProps = React.ComponentPropsWithoutRef<
  typeof DropdownMenuPrimitive.Separator
> &
  React.ComponentPropsWithoutRef<typeof ContextMenuPrimitive.Separator> & {
    ref?: React.Ref<React.ComponentRef<typeof DropdownMenuPrimitive.Separator>>;
  };

function MenuSeparator(props: MenuSeparatorProps) {
  const { variant } = useMenuContext();
  const { ref, ...rest } = props;

  const Separator =
    variant === "dropdown"
      ? DropdownMenuPrimitive.Separator
      : ContextMenuPrimitive.Separator;

  return (
    <Separator ref={ref} {...rest} asChild>
      <Components.MenuSeparator />
    </Separator>
  );
}
MenuSeparator.displayName = "MenuSeparator";

type MenuLabelProps = React.ComponentPropsWithoutRef<
  typeof DropdownMenuPrimitive.Label
> &
  React.ComponentPropsWithoutRef<typeof ContextMenuPrimitive.Label> & {
    ref?: React.Ref<React.ComponentRef<typeof DropdownMenuPrimitive.Label>>;
  };

function MenuLabel(props: MenuLabelProps) {
  const { variant } = useMenuContext();
  const { ref, children, ...rest } = props;

  const Label =
    variant === "dropdown"
      ? DropdownMenuPrimitive.Label
      : ContextMenuPrimitive.Label;

  return (
    <Label ref={ref} {...rest} asChild>
      <Components.MenuHeader>{children}</Components.MenuHeader>
    </Label>
  );
}
MenuLabel.displayName = "MenuLabel";

export {
  Menu,
  MenuTrigger,
  MenuContent,
  MenuButton,
  MenuInternalLink,
  MenuExternalLink,
  MenuSeparator,
  MenuGroup,
  MenuLabel,
  SubMenu,
  SubMenuTrigger,
  SubMenuContent,
};
