import { t } from "i18next";
import type { ColorValue } from "@shared/utils/color";

/**
 * Returns the translated label of a palette color.
 *
 * @param value - the value of the color in the palette.
 * @returns the translated label.
 */
export function colorLabel(value: ColorValue): string {
  // Each label is a literal string so that it is extracted for translation.
  const labels: Record<ColorValue, string> = {
    gray: t("Gray"),
    orange: t("Orange"),
    yellow: t("Yellow"),
    green: t("Green"),
    blue: t("Blue"),
    purple: t("Purple"),
    pink: t("Pink"),
    red: t("Red"),
  };
  return labels[value];
}
