import { Suspense } from "react";
import { dateToRelative, parseISODate } from "@shared/utils/date";
import type { Props as LocaleTimeProps } from "~/components/LocaleTime";
import lazyWithRetry from "@shared/utils/lazyWithRetry";

const LocaleTime = lazyWithRetry(() => import("~/components/LocaleTime"));

type Props = LocaleTimeProps & {
  onClick?: () => void;
};

function Time({ onClick, ...props }: Props) {
  // Date-only values are local calendar dates, not UTC midnight.
  const date = parseISODate(props.dateTime) ?? Date.parse(props.dateTime);
  const content = dateToRelative(date, {
    addSuffix: props.addSuffix,
    shorten: props.shorten,
  });

  return (
    <span onClick={onClick}>
      <Suspense
        fallback={
          <time dateTime={props.dateTime}>{props.children || content}</time>
        }
      >
        <LocaleTime {...props} />
      </Suspense>
    </span>
  );
}

export default Time;
