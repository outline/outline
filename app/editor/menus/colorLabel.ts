import { t } from "i18next";
import type { ColorName } from "@shared/utils/color";

/**
 * Returns the translated label of a palette color.
 *
 * @param name - the name of the color in the palette.
 * @returns the translated label.
 */
export function colorLabel(name: ColorName): string {
  // Each label is a literal string so that it is extracted for translation.
  const labels: Record<ColorName, string> = {
    Gray: t("Gray"),
    Orange: t("Orange"),
    Yellow: t("Yellow"),
    Green: t("Green"),
    Blue: t("Blue"),
    Purple: t("Purple"),
    Pink: t("Pink"),
    Red: t("Red"),
  };
  return labels[name];
}
