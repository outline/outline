import i18n from "i18next";
import { languages } from "@shared/i18n";
import { unicodeCLDRtoBCP47 } from "@shared/utils/date";
import en_US from "@shared/i18n/locales/en_US/translation.json";
import { initI18n } from "./i18n";

const pluralKeys = Object.keys(en_US).filter((key) => key.endsWith("_plural"));

describe("initI18n", () => {
  beforeAll(async () => {
    await initI18n();
  });

  it.each(languages.map(unicodeCLDRtoBCP47))(
    "should use the singular for one and the plural above one in %s",
    (lng) => {
      const forms = (count: number) =>
        pluralKeys.map((key) =>
          i18n.t(key.replace(/_plural$/, ""), {
            lng,
            count,
            skipInterpolation: true,
          })
        );
      const resources = (keys: string[]) =>
        keys.map((key) => i18n.getResource(lng, "translation", key));

      expect(forms(1)).toEqual(
        resources(pluralKeys.map((key) => key.replace(/_plural$/, "")))
      );
      for (const count of [2, 5, 22]) {
        expect(forms(count)).toEqual(resources(pluralKeys));
      }
    }
  );
});
