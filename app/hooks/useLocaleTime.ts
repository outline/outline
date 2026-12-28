import { useState, useRef, useEffect } from "react";
import type { AbsoluteDateStyle } from "@shared/utils/date";
import {
  dateLocale,
  dateToAbsolute,
  dateToRelative,
  parseISODate,
} from "@shared/utils/date";
import useUserLocale from "~/hooks/useUserLocale";

let callbacks: (() => void)[] = [];

// This is a shared timer that fires every minute, used for
// updating all Time components across the page all at once.
setInterval(() => {
  callbacks.forEach((cb) => cb());
}, 1000 * 60);

function eachMinute(fn: () => void) {
  callbacks.push(fn);

  return () => {
    callbacks = callbacks.filter((cb) => cb !== fn);
  };
}

export type Props = {
  dateTime: string;
  addSuffix?: boolean;
  shorten?: boolean;
  relative?: boolean;
  format?: AbsoluteDateStyle;
};

export const useLocaleTime = ({
  addSuffix,
  dateTime,
  shorten,
  format = "dateTime",
  relative,
}: Props) => {
  const userLocale = useUserLocale();
  const [, setMinutesMounted] = useState(0);
  const callback = useRef<(() => void) | undefined>(undefined);

  useEffect(() => {
    callback.current = eachMinute(() => {
      setMinutesMounted((state) => ++state);
    });
    return () => {
      if (callback.current) {
        callback.current?.();
      }
    };
  }, []);

  // Date-only values are local calendar dates, not UTC midnight.
  const date = parseISODate(dateTime) ?? new Date(Date.parse(dateTime));
  const locale = dateLocale(userLocale);
  const relativeContent = dateToRelative(date, {
    addSuffix,
    locale,
    shorten,
  });

  const tooltipContent = dateToAbsolute(date, "dateTime", userLocale);
  const content =
    relative !== false
      ? relativeContent
      : dateToAbsolute(date, format, userLocale);

  return {
    content,
    tooltipContent,
  };
};
