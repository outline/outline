import type { BaseIconProps } from ".";
import { checkMarkIcon, closeIcon } from "./WorkflowStatusIcon";

/**
 * A status icon for task managers. Tasks are a circle and milestones a diamond,
 * which is outlined until the task is done.
 *
 * @param props the task state and display options.
 * @returns the icon.
 */
export function TaskStatusIcon(props: BaseIconProps) {
  const { state, size = 16 } = props;
  const isDone = state.name !== "incomplete" && state.name !== "pending";
  const shapeProps = {
    fill: isDone ? state.color : "none",
    stroke: state.color,
    strokeWidth: 1.25,
  };
  const glyphColor = isDone ? "white" : state.color;

  return (
    <svg width={size} height={size} viewBox="0 0 14 14" fill="none">
      {state.type === "milestone" ? (
        <rect
          x={2.75}
          y={2.75}
          width={8.5}
          height={8.5}
          rx={1.25}
          transform="rotate(45 7 7)"
          {...shapeProps}
        />
      ) : (
        <circle cx={7} cy={7} r={6.25} {...shapeProps} />
      )}
      {state.name === "changes_requested" ? (
        <path
          d="M6 4.25L4.25 6L6 7.75M4.5 6H8.25A1.75 1.75 0 0 1 8.25 9.5H6.5"
          stroke={glyphColor}
          strokeWidth={1.25}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      ) : (
        <path
          d={state.name === "rejected" ? closeIcon : checkMarkIcon}
          fill={glyphColor}
          transform="translate(7 7) scale(0.75) translate(-7 -7)"
        />
      )}
    </svg>
  );
}
