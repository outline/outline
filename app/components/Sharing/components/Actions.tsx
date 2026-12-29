import { useKBar } from "kbar";
import { SearchIcon, SubscribeIcon } from "outline-icons";
import { useCallback, useState } from "react";
import { useTranslation } from "react-i18next";
import { Action } from "~/components/Actions";
import Button from "~/components/Button";
import {
  Popover,
  PopoverTrigger,
  PopoverContent,
} from "~/components/primitives/Popover";
import Tooltip from "~/components/Tooltip";
import { ShareSubscribeForm } from "./ShareSubscribeForm";
import useMobile from "~/hooks/useMobile";

/**
 * A header button that opens search on public shares, shown only on mobile
 * where the sidebar search button is hidden.
 */
export function SearchAction() {
  const { t } = useTranslation();
  const { query } = useKBar();
  const isMobile = useMobile();

  const handleClick = useCallback(() => {
    query.toggle();
  }, [query]);

  if (!isMobile) {
    return null;
  }

  return (
    <Action>
      <Button
        icon={<SearchIcon />}
        onClick={handleClick}
        aria-label={t("Search")}
        neutral
        borderOnHover
      />
    </Action>
  );
}

export function SubscribeAction({
  shareId,
  documentId,
}: {
  shareId: string;
  documentId?: string;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);

  return (
    <Action>
      <Popover open={open} onOpenChange={setOpen}>
        <Tooltip content={t("Subscribe to updates")} side="bottom">
          <PopoverTrigger>
            <Button
              icon={<SubscribeIcon />}
              aria-label={t("Subscribe to updates")}
              neutral
              borderOnHover
            />
          </PopoverTrigger>
        </Tooltip>
        <PopoverContent side="bottom" align="end" width={340}>
          <ShareSubscribeForm shareId={shareId} documentId={documentId} />
        </PopoverContent>
      </Popover>
    </Action>
  );
}
