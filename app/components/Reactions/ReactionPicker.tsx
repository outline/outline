import { ReactionIcon } from "outline-icons";
import * as React from "react";
import { useTranslation } from "react-i18next";
import EventBoundary from "@shared/components/EventBoundary";
import { createLazyComponent } from "~/components/LazyLoad";
import NudeButton from "~/components/NudeButton";
import PlaceholderText from "~/components/PlaceholderText";
import {
  Popover,
  PopoverAnchor,
  PopoverTrigger,
  PopoverContent,
} from "~/components/primitives/Popover";
import useMobile from "~/hooks/useMobile";
import useWindowSize from "~/hooks/useWindowSize";
import Tooltip from "../Tooltip";
import { HStack } from "../primitives/HStack";
import { VStack } from "../primitives/VStack";
import { stopPropagation } from "~/utils/events";

const EmojiPanel = createLazyComponent(
  () => import("~/components/IconPicker/components/EmojiPanel")
);

/** Fits nine 32px emoji per row, with 12px of padding on either side. */
const PANEL_WIDTH = 332;

/** Leaves room for two more 32px rows than the panel's minimum. */
const PANEL_HEIGHT = 364;

type Props = {
  /** Callback when an emoji is selected by the user. */
  onSelect: (emoji: string) => Promise<void>;
  /** Optional classname. */
  className?: string;
  size?: number;
  /** Controlled open state of the picker. */
  open?: boolean;
  /** Callback when the open state of the picker changes. */
  onOpenChange?: (open: boolean) => void;
  /** Position the picker at this rect instead of at its trigger button. */
  anchorRect?: DOMRect;
};

const ReactionPicker: React.FC<Props> = ({
  onSelect,
  className,
  size,
  open: controlledOpen,
  onOpenChange,
  anchorRect,
}) => {
  const { t } = useTranslation();
  const [uncontrolledOpen, setUncontrolledOpen] = React.useState(false);
  const open = controlledOpen ?? uncontrolledOpen;
  const setOpen = React.useCallback(
    (value: boolean) => {
      if (controlledOpen === undefined) {
        setUncontrolledOpen(value);
      }
      onOpenChange?.(value);
    },
    [controlledOpen, onOpenChange]
  );
  const anchorRef = React.useMemo(
    () => ({
      current: anchorRect ? { getBoundingClientRect: () => anchorRect } : null,
    }),
    [anchorRect]
  );

  const { width: windowWidth } = useWindowSize();
  const isMobile = useMobile();

  const [query, setQuery] = React.useState("");

  const popoverWidth = isMobile ? windowWidth : PANEL_WIDTH;
  // In mobile, popover is absolutely positioned to leave 8px on both sides.
  const panelWidth = isMobile ? windowWidth - 16 : popoverWidth;

  const handleEmojiSelect = React.useCallback(
    (emoji: string) => {
      setOpen(false);
      void onSelect(emoji);
    },
    [onSelect, setOpen]
  );

  return (
    <Popover open={open} onOpenChange={setOpen} modal={true}>
      <Tooltip content={t("Add reaction")}>
        <PopoverTrigger>
          <NudeButton
            aria-label={t("Reaction picker")}
            className={className}
            onMouseEnter={() => EmojiPanel.preload()}
            onClick={stopPropagation}
            size={size}
          >
            <ReactionIcon size={22} />
          </NudeButton>
        </PopoverTrigger>
      </Tooltip>
      {anchorRect && <PopoverAnchor virtualRef={anchorRef} />}
      <PopoverContent
        aria-label={t("Reaction picker")}
        width={popoverWidth}
        side="bottom"
        align={anchorRect ? "start" : "end"}
        sideOffset={anchorRect ? 0 : undefined}
        shrink
        onCloseAutoFocus={(e) => {
          e.preventDefault();
          e.stopPropagation();
        }}
      >
        {open && (
          <React.Suspense fallback={<Placeholder />}>
            <EventBoundary>
              <EmojiPanel.Component
                height={PANEL_HEIGHT}
                panelWidth={panelWidth}
                query={query}
                onEmojiChange={handleEmojiSelect}
                onQueryChange={setQuery}
                panelActive
              />
            </EventBoundary>
          </React.Suspense>
        )}
      </PopoverContent>
    </Popover>
  );
};

const Placeholder = React.memo(
  () => (
    <VStack
      spacing={6}
      style={{ height: `${PANEL_HEIGHT}px`, padding: "6px 12px" }}
    >
      <HStack>
        <PlaceholderText height={32} minWidth={90} />
        <PlaceholderText height={32} width={32} />
      </HStack>
      <PlaceholderText height={24} width={120} />
    </VStack>
  ),
  () => true
);
Placeholder.displayName = "ReactionPickerPlaceholder";

export default ReactionPicker;
