import type { CompactEmoji } from "emojibase";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { unicodeBCP47toCLDR } from "@shared/utils/date";
import { getLocalizedEmojiTerms } from "@shared/utils/emoji";

/**
 * Load emoji search terms in the UI language. Nothing is loaded until the
 * hook is enabled, or for languages without localized emoji data.
 *
 * @param enabled whether to load the terms.
 * @returns the search terms by emoji id, or undefined when not loaded.
 */
export function useLocalizedEmojiTerms(enabled: boolean) {
  const { i18n } = useTranslation();
  const language = i18n.language;
  const [terms, setTerms] = useState<EmojiTerms>();

  useEffect(() => {
    if (!enabled) {
      return;
    }

    let active = true;
    void loadEmojiTerms(language).then((result) => {
      if (active) {
        setTerms(result);
      }
    });
    return () => {
      active = false;
    };
  }, [enabled, language]);

  return terms;
}

type EmojiTerms = Map<string, Set<string>>;

type Loader = () => Promise<{ default: CompactEmoji[] }>;

// Each import is a separate lazy chunk, keyed by UI language. Keep in sync
// with languageOptions in shared/i18n when a language is added.
const loaders: Partial<Record<string, Loader>> = {
  da_DK: () => import("emojibase-data/da/compact.json"),
  de_DE: () => import("emojibase-data/de/compact.json"),
  es_ES: () => import("emojibase-data/es/compact.json"),
  fr_FR: () => import("emojibase-data/fr/compact.json"),
  hu_HU: () => import("emojibase-data/hu/compact.json"),
  it_IT: () => import("emojibase-data/it/compact.json"),
  ja_JP: () => import("emojibase-data/ja/compact.json"),
  ko_KR: () => import("emojibase-data/ko/compact.json"),
  nb_NO: () => import("emojibase-data/nb/compact.json"),
  nl_NL: () => import("emojibase-data/nl/compact.json"),
  pl_PL: () => import("emojibase-data/pl/compact.json"),
  pt_BR: () => import("emojibase-data/pt/compact.json"),
  pt_PT: () => import("emojibase-data/pt/compact.json"),
  sv_SE: () => import("emojibase-data/sv/compact.json"),
  th_TH: () => import("emojibase-data/th/compact.json"),
  uk_UA: () => import("emojibase-data/uk/compact.json"),
  vi_VN: () => import("emojibase-data/vi/compact.json"),
  zh_CN: () => import("emojibase-data/zh/compact.json"),
  zh_TW: () => import("emojibase-data/zh-hant/compact.json"),
};

const cache = new Map<string, Promise<EmojiTerms | undefined>>();

function loadEmojiTerms(language: string) {
  const loader = loaders[unicodeBCP47toCLDR(language)];
  if (!loader) {
    return Promise.resolve(undefined);
  }

  let promise = cache.get(language);
  if (!promise) {
    promise = loader()
      .then(({ default: data }) => getLocalizedEmojiTerms(data, language))
      .catch(() => {
        // Allow a retry, search falls back to English meanwhile.
        cache.delete(language);
        return undefined;
      });
    cache.set(language, promise);
  }
  return promise;
}
