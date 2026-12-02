import {
  CollectionIcon as CollectionIconComponent,
  HomeIcon,
  PrivateCollectionIcon,
} from "outline-icons";
import { observer } from "mobx-react";
import React, { useEffect } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import Icon from "@shared/components/Icon";
import { colorPalette } from "@shared/constants";
import useContrastColor from "@shared/hooks/useContrastColor";
import type { Option } from "~/components/InputSelect";
import { InputSelect } from "~/components/InputSelect";
import { useListQuery } from "~/hooks/useListQuery";
import useRequest from "~/hooks/useRequest";
import useStores from "~/hooks/useStores";

type DefaultCollectionInputSelectProps = {
  onSelectCollection: (collection: string) => void;
  defaultCollectionId: string | null;
};

const DefaultCollectionInputSelect = observer(
  ({
    onSelectCollection,
    defaultCollectionId,
  }: DefaultCollectionInputSelectProps) => {
    const { t } = useTranslation();
    const { collections } = useStores();
    const contrastColor = useContrastColor();
    const { isComplete } = useListQuery(collections.fetchPage);
    const { loading, error } = useRequest(
      collections.fetchAllIfNeeded,
      !isComplete
    );

    useEffect(() => {
      if (error) {
        toast.error(
          t("Collections could not be loaded – please reload the app")
        );
      }
    }, [error, t]);

    if (loading) {
      return null;
    }

    // Eagerly resolve collection icon properties within this observer context
    // to avoid MobX warnings when Radix Select clones elements for the trigger.
    const options: Option[] = collections.nonPrivate.reduce(
      (acc, collection) => {
        const collectionIcon = collection.icon;
        const color = contrastColor(collection.color ?? colorPalette[0]);

        let icon: React.ReactElement;
        if (!collectionIcon || collectionIcon === "collection") {
          const Component = collection.isPrivate
            ? PrivateCollectionIcon
            : CollectionIconComponent;
          icon = <Component color={color} />;
        } else {
          icon = (
            <Icon
              value={collectionIcon}
              color={color}
              initial={collection.initial}
              forceColor
            />
          );
        }

        return [
          ...acc,
          {
            type: "item" as const,
            label: collection.displayName,
            value: collection.id,
            icon,
          },
        ];
      },
      [
        {
          type: "item",
          label: t("Home"),
          value: "home",
          icon: <HomeIcon />,
        },
      ] satisfies Option[]
    );

    return (
      <InputSelect
        options={options}
        value={defaultCollectionId ?? "home"}
        onChange={onSelectCollection}
        label={t("Start view")}
        labelHidden
        short
      />
    );
  }
);

export default DefaultCollectionInputSelect;
