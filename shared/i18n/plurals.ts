import type { i18n } from "i18next";
import { languages } from ".";
import { unicodeCLDRtoBCP47 } from "../utils/date";

/**
 * Makes every language choose between the two forms in the translation files,
 * `key` for one and `key_plural` for other counts. By default, i18next looks for
 * `key_0`, `key_1`, etc in languages that do not have exactly two forms.
 *
 * @param instance The i18n instance, after `init` is called.
 */
export function addPluralRules(instance: i18n) {
  const { pluralResolver } = instance.services;

  for (const language of languages.map(unicodeCLDRtoBCP47)) {
    if (pluralResolver.getRule(language)?.numbers.length !== 2) {
      pluralResolver.addRule(language, {
        numbers: [1, 2],
        plurals: (count: number) => Number(count !== 1),
      });
    }
  }
}
