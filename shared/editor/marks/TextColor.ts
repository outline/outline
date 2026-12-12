import type { MarkSpec } from "prosemirror-model";
import Mark from "./Mark";
import {
  findMatchingPreset,
  findPreset,
  textColorPresets,
} from "@shared/utils/color";

export default class TextColor extends Mark {
  /** Preset text colors, each shown with a value that suits the theme. */
  static presetColors = textColorPresets;

  get name() {
    return "text_color";
  }

  get schema(): MarkSpec {
    return {
      attrs: {
        color: {
          default: null,
          validate: "string|null",
        },
      },
      parseDOM: [
        {
          tag: "span[data-text-color]",
          getAttrs: (dom) => {
            const preset = findPreset(
              TextColor.presetColors,
              dom.getAttribute("data-text-color") || ""
            );
            return preset ? { color: preset.value } : false;
          },
        },
        {
          style: "color",
          getAttrs: (value) => {
            // Any color that is not a preset is styling belonging to the source
            // document, such as black body text.
            const preset = findMatchingPreset(TextColor.presetColors, value);
            return preset ? { color: preset.value } : false;
          },
        },
      ],
      toDOM: (node) => {
        // Only a preset is written into the style attribute.
        const preset = findPreset(
          TextColor.presetColors,
          node.attrs.color ?? ""
        );

        if (!preset) {
          return ["span", {}];
        }

        // The theme value is read from a CSS variable, with the light value as
        // a fallback where the variables are not defined, such as exports.
        return [
          "span",
          {
            "data-text-color": preset.value,
            style: `color: var(${preset.variable}, ${preset.light})`,
          },
        ];
      },
    };
  }

  toMarkdown() {
    // Markdown has no syntax for text color, so the text is kept without it.
    return {
      open: "",
      close: "",
      mixable: true,
      expelEnclosingWhitespace: true,
    };
  }
}
