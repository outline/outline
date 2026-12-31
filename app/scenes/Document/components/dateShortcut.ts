import {
  getCurrentDateAsString,
  getCurrentDateTimeAsString,
  getCurrentTimeAsString,
} from "@shared/utils/date";

// The characters allowed before the slash are the same as for the block menu.
// "/date" needs a trailing space, otherwise "/datetime" could never match.
const shortcutRegex =
  /(?:^|[\s(+\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}])(\/date\s|\/time|\/datetime)$/u;

/**
 * Finds a date or time shortcut at the end of the given text.
 *
 * @param text the text before the caret.
 * @returns the shortcut as typed and the text to replace it with, or undefined
 * if the text does not end with a shortcut.
 */
export function matchDateShortcut(text: string) {
  const shortcut = shortcutRegex.exec(text)?.[1];

  switch (shortcut) {
    case undefined:
      return undefined;
    case "/time":
      return { shortcut, replacement: getCurrentTimeAsString() };
    case "/datetime":
      return { shortcut, replacement: getCurrentDateTimeAsString() };
    default:
      return { shortcut, replacement: `${getCurrentDateAsString()} ` };
  }
}
