import { concat } from "es-toolkit/compat";
import { PlusIcon } from "outline-icons";
import * as React from "react";
import type { ListImperativeAPI } from "react-window";
import { useTranslation } from "react-i18next";
import type { EmojiSkinTone } from "@shared/types";
import { EmojiCategory, IconType } from "@shared/types";
import { getEmojis, getEmojisWithCategory, search } from "@shared/utils/emoji";
import Flex from "~/components/Flex";
import { EmojiCreateDialog } from "~/components/EmojiDialog/EmojiCreateDialog";
import { DisplayCategory } from "../utils";
import type { DataNode, EmojiNode, IconNode } from "./GridTemplate";
import GridTemplate from "./GridTemplate";
import { IconPreview, PREVIEW_HEIGHT } from "./IconPreview";
import SkinTonePicker from "./SkinTonePicker";
import { StyledInputSearch, UserInputContainer } from "./Components";
import { useIconState } from "../useIconState";
import useStores from "~/hooks/useStores";
import type Emoji from "~/models/Emoji";
import { useComputed } from "~/hooks/useComputed";
import { MenuButton } from "./MenuButton";
import useCurrentTeam from "~/hooks/useCurrentTeam";
import usePolicy from "~/hooks/usePolicy";
import { IconButton } from "./IconButton";
import { useLocalizedEmojiTerms } from "~/hooks/useLocalizedEmojiTerms";

const GRID_HEIGHT = 410;

type Props = {
  panelWidth: number;
  icon?: string | null;
  query: string;
  panelActive: boolean;
  height?: number;
  onEmojiChange: (emoji: string) => void;
  onQueryChange: (query: string) => void;
};

const EmojiPanel = ({
  panelWidth,
  icon,
  query,
  panelActive,
  onEmojiChange,
  onQueryChange,
  height = GRID_HEIGHT,
}: Props) => {
  const { t } = useTranslation();
  const { emojis, dialogs } = useStores();
  const team = useCurrentTeam();
  const can = usePolicy(team);
  const searchRef = React.useRef<HTMLInputElement | null>(null);
  const scrollableRef = React.useRef<ListImperativeAPI>(null);
  const localizedTerms = useLocalizedEmojiTerms(panelActive);
  const customEmojis = useComputed(
    () => emojis.orderedData.map(toIcon),
    [emojis.orderedData]
  );

  const {
    emojiSkinTone: skinTone,
    setEmojiSkinTone,
    incrementIconCount,
    frequentIcons: freqEmojis,
  } = useIconState(IconType.Emoji);

  const {
    incrementIconCount: incrementCustomIconCount,
    frequentIcons: freqCustomEmojiIds,
  } = useIconState(IconType.Custom);

  const [freqCustomEmojis, setFreqCustomEmojis] = React.useState<EmojiNode[]>(
    []
  );

  const handleFilter = React.useCallback(
    (event: React.ChangeEvent<HTMLInputElement>) => {
      onQueryChange(event.target.value);
    },
    [onQueryChange]
  );

  const handleSkinChange = React.useCallback(
    (emojiSkinTone: EmojiSkinTone) => {
      setEmojiSkinTone(emojiSkinTone);
    },
    [setEmojiSkinTone]
  );

  const handleUploadClick = React.useCallback(() => {
    dialogs.openModal({
      title: t("Upload emoji"),
      content: <EmojiCreateDialog onSubmit={dialogs.closeAllModals} />,
    });
  }, [dialogs, t]);

  const handleEmojiSelection = React.useCallback(
    ({ id, value }: { id: string; value: string }) => {
      onEmojiChange(value);

      // Determine if this is a custom emoji by checking if it's in the custom emoji data
      const isCustomEmoji =
        customEmojis.some((emoji) => emoji.id === id) ||
        freqCustomEmojis.some((emoji) => emoji.id === id);

      if (isCustomEmoji) {
        incrementCustomIconCount(id);
      } else {
        incrementIconCount(id);
      }
    },
    [
      onEmojiChange,
      incrementIconCount,
      incrementCustomIconCount,
      customEmojis,
      freqCustomEmojis,
    ]
  );

  React.useEffect(() => {
    // Load frequent custom emojis, preserving frequency order and skipping
    // any that no longer exist.
    void Promise.all(
      freqCustomEmojiIds.map((id) => emojis.fetch(id).catch(() => undefined))
    ).then((fetched) => {
      setFreqCustomEmojis(
        fetched.flatMap((emoji) => (emoji ? [toIcon(emoji)] : []))
      );
    });
  }, [emojis, freqCustomEmojiIds]);

  const [activeEmoji, setActiveEmoji] = React.useState<EmojiNode>();
  const [hasMoreBelow, setHasMoreBelow] = React.useState(false);

  const handleEmojiActive = React.useCallback((icon: IconNode) => {
    if (icon.type !== IconType.SVG) {
      setActiveEmoji(icon);
    }
  }, []);

  // Defer the search so typing stays responsive while the grid re-derives.
  const deferredQuery = React.useDeferredValue(query);

  // Drop the preview when the grid contents change out from under it.
  React.useEffect(() => {
    setActiveEmoji(undefined);
  }, [deferredQuery, skinTone]);

  const isSearch = deferredQuery !== "";
  const templateData: DataNode[] = isSearch
    ? getSearchResults({
        query: deferredQuery,
        skinTone,
        customEmojis,
        localizedTerms,
      })
    : getAllEmojis({
        skinTone,
        freqEmojis,
        customEmojis,
        freqCustomEmojis,
      });

  React.useLayoutEffect(() => {
    if (!panelActive) {
      return;
    }
    scrollableRef.current?.element?.scroll({ top: 0 });
    requestAnimationFrame(() => searchRef.current?.focus());
  }, [panelActive]);

  return (
    <Flex column>
      <UserInputContainer>
        <StyledInputSearch
          ref={searchRef}
          value={query}
          placeholder={`${t("Search emoji")}…`}
          onChange={handleFilter}
        />
        <SkinTonePicker skinTone={skinTone} onChange={handleSkinChange} />
        {can.createEmoji && (
          <MenuButton
            onClick={handleUploadClick}
            aria-label={t("Upload emoji")}
          >
            <PlusIcon />
          </MenuButton>
        )}
      </UserInputContainer>
      <GridTemplate
        ref={scrollableRef}
        width={panelWidth}
        height={height - 48 - PREVIEW_HEIGHT}
        data={templateData}
        selected={icon}
        onIconSelect={handleEmojiSelection}
        onIconActive={handleEmojiActive}
        onOverflowChange={setHasMoreBelow}
        empty={
          can.createEmoji ? (
            <IconButton
              onClick={handleUploadClick}
              aria-label={t("Upload emoji")}
            >
              <PlusIcon />
            </IconButton>
          ) : undefined
        }
      />
      <IconPreview
        icon={activeEmoji ?? firstIcon(templateData)}
        showFade={hasMoreBelow}
      />
    </Flex>
  );
};

/** The first icon shown in the grid, previewed until the user hovers another. */
const firstIcon = (data: DataNode[]): EmojiNode | undefined => {
  const icon = data.find((node) => node.icons.length)?.icons[0];
  return icon && icon.type !== IconType.SVG ? icon : undefined;
};

const getSearchResults = ({
  query,
  skinTone,
  customEmojis,
  localizedTerms,
}: {
  query: string;
  skinTone: EmojiSkinTone;
  customEmojis: EmojiNode[];
  localizedTerms?: Map<string, Set<string>>;
}): DataNode[] => {
  const emojis = search({ query, skinTone, localizedTerms });

  // Search custom emojis by name
  const matchingCustomEmojis = customEmojis.filter((emoji) =>
    emoji.name?.toLowerCase().includes(query.toLowerCase())
  );

  const allResults = [
    ...matchingCustomEmojis,
    ...emojis.map((emoji) => ({
      type: IconType.Emoji as const,
      id: emoji.id,
      value: emoji.value,
      name: emoji.name,
    })),
  ];

  return [
    {
      category: DisplayCategory.Search,
      icons: allResults,
    },
  ];
};

const getAllEmojis = ({
  skinTone,
  freqEmojis,
  customEmojis,
  freqCustomEmojis,
}: {
  skinTone: EmojiSkinTone;
  freqEmojis: string[];
  customEmojis: EmojiNode[];
  freqCustomEmojis: EmojiNode[];
}): DataNode[] => {
  const emojisWithCategory = getEmojisWithCategory({ skinTone });

  const getFrequentIcons = (): DataNode => {
    const emojis = getEmojis({ ids: freqEmojis, skinTone });

    // Combine frequent standard and custom emojis
    const allFrequent = [
      ...emojis.map((emoji) => ({
        type: IconType.Emoji as const,
        id: emoji.id,
        value: emoji.value,
        name: emoji.name,
      })),
      ...freqCustomEmojis,
    ];

    return {
      category: DisplayCategory.Frequent,
      icons: allFrequent,
    };
  };

  const getCategoryData = (emojiCategory: EmojiCategory): DataNode => {
    const emojis = emojisWithCategory[emojiCategory] ?? [];
    return {
      category: emojiCategory,
      icons: emojis.map((emoji) => ({
        type: IconType.Emoji,
        id: emoji.id,
        value: emoji.value,
        name: emoji.name,
      })),
    };
  };

  const allData = concat(
    getFrequentIcons(),
    getCategoryData(EmojiCategory.People),
    getCategoryData(EmojiCategory.Nature),
    getCategoryData(EmojiCategory.Foods),
    getCategoryData(EmojiCategory.Activity),
    getCategoryData(EmojiCategory.Places),
    getCategoryData(EmojiCategory.Objects),
    getCategoryData(EmojiCategory.Symbols),
    getCategoryData(EmojiCategory.Flags)
  );

  if (customEmojis.length) {
    allData.push({
      category: "Custom",
      icons: customEmojis,
    });
  }

  return allData;
};

const toIcon = (emoji: Emoji): EmojiNode => ({
  type: IconType.Custom,
  id: emoji.id,
  value: emoji.id,
  name: emoji.name,
});

export default EmojiPanel;
