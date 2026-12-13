import { md5 } from "@noble/hashes/legacy.js";
import { bytesToHex, utf8ToBytes } from "@noble/hashes/utils.js";
import {
  darken,
  getContrast,
  getLuminance,
  parseToHsl,
  parseToRgb,
} from "polished";
import theme from "../styles/theme";
import type { RgbaColor } from "polished/lib/types/color";

export const palette = [
  theme.brand.red,
  theme.brand.blue,
  theme.brand.purple,
  theme.brand.pink,
  theme.brand.dusk,
  theme.brand.green,
  theme.brand.yellow,
  darken(0.2, theme.brand.red),
  darken(0.2, theme.brand.blue),
  darken(0.2, theme.brand.purple),
  darken(0.2, theme.brand.pink),
  darken(0.2, theme.brand.dusk),
  darken(0.2, theme.brand.green),
  darken(0.2, theme.brand.yellow),
];

export const validateColorHex = (color: string) =>
  /^#(?:[0-9A-F]{3,4}|[0-9A-F]{6}|[0-9A-F]{8})$/i.test(color);

export const stringToColor = (input: string) => {
  const inputAsNumber = parseInt(bytesToHex(md5(utf8ToBytes(input))), 16);
  return palette[inputAsNumber % palette.length];
};

/**
 * Returns the color when it is visible against the theme background, otherwise
 * the fallback. Very dark colors are not visible in the dark theme and very
 * light colors are not visible in the light theme.
 *
 * @param color - the color to check.
 * @param isDark - whether the dark theme is active.
 * @param fallback - the color to use when the color is missing or not visible.
 * @returns the color or the fallback.
 */
export const ensureContrast = (
  color: string | null | undefined,
  isDark: boolean,
  fallback = "currentColor"
): string => {
  if (!color) {
    return fallback;
  }
  if (color === "currentColor") {
    return color;
  }

  const luminance = getLuminance(color);
  const isVisible = isDark ? luminance > 0.09 : luminance < 0.9;
  return isVisible ? color : fallback;
};

/**
 * Whether two colors meet a minimum WCAG contrast ratio. The default ratio of
 * 4.5 is the AA level for normal text, 3 is the AA level for large text and
 * user interface components.
 *
 * @param color - the foreground color.
 * @param background - the background color.
 * @param minimum - the minimum contrast ratio.
 * @returns true if the contrast is sufficient, or if a color cannot be parsed.
 */
export const hasSufficientContrast = (
  color: string,
  background: string,
  minimum = 4.5
): boolean => {
  try {
    return getContrast(color, background) >= minimum;
  } catch {
    return true;
  }
};

const round = (
  number: number,
  digits = 0,
  base = Math.pow(10, digits)
): number => Math.round(base * number) / base;

const toHex = (number: number) => {
  const hex = number.toString(16);
  return hex.length < 2 ? "0" + hex : hex;
};

export const rgbaToHex = ({ red, green, blue, alpha }: RgbaColor): string => {
  const alphaHex = alpha < 1 ? toHex(round(alpha * 255)) : "";
  return "#" + toHex(red) + toHex(green) + toHex(blue) + alphaHex;
};

/**
 * Converts a CSS color in any notation into hex notation.
 *
 * @param color - a color string in any notation understood by polished.
 * @returns the color in hex notation, or null if it is not a color that can be
 * parsed, or is fully transparent.
 */
export const toHexColor = (color: string): string | null => {
  try {
    const rgb = parseToRgb(color);
    const alpha = "alpha" in rgb ? rgb.alpha : 1;
    if (alpha === 0) {
      return null;
    }
    return rgbaToHex({ ...rgb, alpha });
  } catch {
    return null;
  }
};

export interface ColorFormats {
  /** The color in uppercase hex notation, with an alpha pair when translucent. */
  hex: string;
  /** The color in `rgb()` notation, or `rgba()` when translucent. */
  rgb: string;
  /** The color in `hsl()` notation, or `hsla()` when translucent. */
  hsl: string;
}

/**
 * Translates a CSS color into the equivalent hex, rgb, and hsl notations. The
 * notation the color was given in is returned unchanged, so that no precision
 * is lost to a round trip through another color space.
 *
 * @param color - a color string in any notation understood by polished.
 * @returns the same color expressed in each notation.
 * @throws if the string is not a valid CSS color.
 */
export const toColorFormats = (color: string): ColorFormats => {
  const rgb = parseToRgb(color);
  const hsl = parseToHsl(color);
  const alpha = "alpha" in rgb && rgb.alpha !== undefined ? rgb.alpha : 1;

  const hue = round(hsl.hue);
  const saturation = round(hsl.saturation * 100);
  const lightness = round(hsl.lightness * 100);
  const opacity = round(alpha, 2);

  const formats: ColorFormats = {
    hex: rgbaToHex({ ...rgb, alpha }).toUpperCase(),
    rgb:
      alpha < 1
        ? `rgba(${rgb.red}, ${rgb.green}, ${rgb.blue}, ${opacity})`
        : `rgb(${rgb.red}, ${rgb.green}, ${rgb.blue})`,
    hsl:
      alpha < 1
        ? `hsla(${hue}, ${saturation}%, ${lightness}%, ${opacity})`
        : `hsl(${hue}, ${saturation}%, ${lightness}%)`,
  };

  if (validateColorHex(color)) {
    formats.hex = color.toUpperCase();
  } else if (/^rgba?\(/i.test(color)) {
    formats.rgb = color;
  } else if (/^hsla?\(/i.test(color)) {
    formats.hsl = color;
  }

  return formats;
};

/** The colors in the palette, as the values that are stored in documents. */
export type ColorValue =
  | "gray"
  | "orange"
  | "yellow"
  | "green"
  | "blue"
  | "purple"
  | "pink"
  | "red";

/** A preset color that is shown with a different value in light and dark themes. */
export interface ThemedPresetColor {
  /** The stored value, which identifies the color in the palette. */
  value: ColorValue;
  /** The hex value that earlier versions stored for the preset, if any. */
  legacy?: string;
  /** The CSS variable that holds the value for the current theme. */
  variable: string;
  /** The value in light themes. */
  light: string;
  /** The value in dark themes. */
  dark: string;
  /** A CSS color that shows the preset in menus. */
  swatch: string;
  /**
   * The highlight and text colors of the hue, shown as the two halves of the
   * swatch in menus, if any.
   */
  splitSwatch?: [string, string];
}

interface ThemedValue {
  light: string;
  dark: string;
}

/**
 * The color palette. All the values of a color share one OKLCH hue and differ
 * only in lightness and chroma, so a color looks the same in each use and
 * theme. Text has at least 4.5:1 contrast against the theme background, and
 * theme text has at least 4.5:1 contrast on highlights and cells. The values
 * are stored in documents, so they must not change. The legacy values are the
 * hex colors that earlier versions stored, which still identify a preset.
 */
const colorPalette: {
  value: ColorValue;
  text: ThemedValue;
  highlight: ThemedValue & { legacy: string };
  cell: ThemedValue;
}[] = [
  {
    value: "gray",
    text: { light: "#545F6B", dark: "#B2BCC6" },
    highlight: { legacy: "#B4BCC8", light: "#DCE2E9", dark: "#3B4046" },
    cell: { light: "#EBEFF2", dark: "#292C2F" },
  },
  {
    value: "orange",
    text: { light: "#8F4700", dark: "#F6A56D" },
    highlight: { legacy: "#FED46A", light: "#FFD7BB", dark: "#613106" },
    cell: { light: "#FEEADD", dark: "#3D2514" },
  },
  {
    value: "yellow",
    text: { light: "#755900", dark: "#DBB658" },
    highlight: { legacy: "#FDEA9B", light: "#FCDE94", dark: "#503D01" },
    cell: { light: "#FAEED1", dark: "#352A0E" },
  },
  {
    value: "green",
    text: { light: "#007132", dark: "#7FD091" },
    highlight: { legacy: "#B4DC19", light: "#BFF0C7", dark: "#1E4B2A" },
    cell: { light: "#DCF7E1", dark: "#1A321F" },
  },
  {
    value: "blue",
    text: { light: "#0060A6", dark: "#83C0FF" },
    highlight: { legacy: "#3CBEFC", light: "#CBE4FF", dark: "#1D4266" },
    cell: { light: "#E3F0FE", dark: "#192D41" },
  },
  {
    value: "purple",
    text: { light: "#6D41A9", dark: "#C6A9FC" },
    highlight: { legacy: "#C8AFF0", light: "#E6DAFF", dark: "#463661" },
    cell: { light: "#F1EBFE", dark: "#2F263E" },
  },
  {
    value: "pink",
    text: { light: "#9A2B6B", dark: "#F59AC5" },
    highlight: { legacy: "#FF8FC0", light: "#FFD3E6", dark: "#5D2E45" },
    cell: { light: "#FEE7F1", dark: "#3C222E" },
  },
  {
    value: "red",
    text: { light: "#A52A2B", dark: "#FE9B93" },
    highlight: { legacy: "#FA551E", light: "#FED6D2", dark: "#612E2B" },
    cell: { light: "#FEE9E6", dark: "#3F2220" },
  },
];

const swatch = (value: ColorValue, light: string) =>
  `var(--text-color-${value}, ${light})`;

const splitSwatch = (
  color: (typeof colorPalette)[number]
): [string, string] => [
  `var(--highlight-${color.value}, ${color.highlight.light})`,
  swatch(color.value, color.text.light),
];

/** Preset text colors. */
export const textColorPresets: ThemedPresetColor[] = colorPalette.map(
  (color) => ({
    ...color.text,
    value: color.value,
    variable: `--text-color-${color.value}`,
    swatch: swatch(color.value, color.text.light),
    splitSwatch: splitSwatch(color),
  })
);

/** Preset highlight colors. */
export const highlightPresets: ThemedPresetColor[] = colorPalette.map(
  (color) => ({
    ...color.highlight,
    value: color.value,
    variable: `--highlight-${color.value}`,
    swatch: `var(--highlight-${color.value}, ${color.highlight.light})`,
    splitSwatch: splitSwatch(color),
  })
);

/**
 * Preset table cell backgrounds, lighter than highlights in light themes and
 * darker in dark themes as they cover a larger area. The legacy value is the
 * highlight hex at 70% opacity, which earlier versions stored.
 */
export const cellBackgroundPresets: ThemedPresetColor[] = colorPalette.map(
  (color) => ({
    ...color.cell,
    legacy: rgbaToHex({ ...parseToRgb(color.highlight.legacy), alpha: 0.7 }),
    value: color.value,
    variable: `--cell-background-${color.value}`,
    swatch: swatch(color.value, color.text.light),
  })
);

/**
 * Finds the preset that a stored color belongs to: the value of the preset, or
 * the hex value that earlier versions stored for it.
 *
 * @param presets the presets to search.
 * @param color the stored color.
 * @returns the preset, or undefined when the color is not a preset.
 */
export const findPreset = (
  presets: ThemedPresetColor[],
  color: string
): ThemedPresetColor | undefined =>
  presets.find(
    (p) => p.value === color || p.legacy?.toLowerCase() === color.toLowerCase()
  );

/**
 * Returns the CSS color to show for a stored color in menus: the swatch of a
 * preset, or the color itself when it is not a preset.
 *
 * @param presets the presets the color can belong to.
 * @param color the stored color.
 * @returns a CSS color.
 */
export const presetSwatch = (
  presets: ThemedPresetColor[],
  color: string
): string => findPreset(presets, color)?.swatch ?? color;

/**
 * Returns CSS declarations that set the variable of each themed preset color.
 *
 * @param isDark whether the current theme is dark.
 * @returns the CSS declarations.
 */
export const presetColorVariables = (isDark: boolean): string =>
  [...textColorPresets, ...highlightPresets, ...cellBackgroundPresets]
    .map(
      (preset) => `${preset.variable}: ${isDark ? preset.dark : preset.light};`
    )
    .join("\n");

/**
 * Finds the preset that a CSS color belongs to, such as a color in pasted
 * content. The theme values of each preset match, as does the value that
 * earlier versions stored. Opacity is ignored.
 *
 * @param presets the presets to search.
 * @param cssColor a CSS color value (hex, rgb, rgba, etc.).
 * @returns the matching preset, or undefined if none match.
 */
export const findMatchingPreset = (
  presets: ThemedPresetColor[],
  cssColor: string
): ThemedPresetColor | undefined => {
  const rgb = (color: string) => {
    try {
      const { red, green, blue } = parseToRgb(color);
      return `${red},${green},${blue}`;
    } catch {
      return undefined;
    }
  };
  const target = rgb(cssColor);
  if (!target) {
    return undefined;
  }

  return presets.find((preset) =>
    [preset.legacy, preset.light, preset.dark].some(
      (c) => c && rgb(c) === target
    )
  );
};

export const hexToRgba = (hex: string): RgbaColor => {
  if (hex[0] === "#") {
    hex = hex.substring(1);
  }

  if (hex.length < 6) {
    return {
      red: parseInt(hex[0] + hex[0], 16),
      green: parseInt(hex[1] + hex[1], 16),
      blue: parseInt(hex[2] + hex[2], 16),
      alpha:
        hex.length === 4 ? round(parseInt(hex[3] + hex[3], 16) / 255, 2) : 1,
    };
  }

  return {
    red: parseInt(hex.substring(0, 2), 16),
    green: parseInt(hex.substring(2, 4), 16),
    blue: parseInt(hex.substring(4, 6), 16),
    alpha:
      hex.length === 8 ? round(parseInt(hex.substring(6, 8), 16) / 255, 2) : 1,
  };
};

/**
 * Blends a color onto an opaque backdrop with a multiply or screen blend mode.
 * Multiply darkens the backdrop, screen lightens it. The alpha of the color
 * controls how much of the blend is applied.
 *
 * @param color the color to blend.
 * @param backdrop the color below.
 * @param mode the blend mode to use.
 * @returns the blended color as a hex string.
 */
export const blendColors = (
  color: string,
  backdrop: string,
  mode: "multiply" | "screen"
): string => {
  const source = parseToRgb(color);
  const base = parseToRgb(backdrop);
  const alpha = "alpha" in source ? source.alpha : 1;
  const blend = (a: number, b: number) => {
    const blended = mode === "multiply" ? (a * b) / 255 : a + b - (a * b) / 255;
    return Math.round(alpha * blended + (1 - alpha) * b);
  };

  return rgbaToHex({
    red: blend(source.red, base.red),
    green: blend(source.green, base.green),
    blue: blend(source.blue, base.blue),
    alpha: 1,
  });
};
