type Props = {
  /** The size of the icon, 24px is default to match standard icons */
  size?: number;
  /** The color of the bar below the letter, defaults to the current text color */
  color?: string;
};

/**
 * An icon of the letter "A" above a bar in the given color. The letter is the
 * one from the case sensitive icon.
 *
 * @param props - the icon props.
 * @returns the icon element.
 */
export default function TextColorIcon({
  size = 24,
  color = "currentColor",
}: Props) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor">
      <path
        transform="translate(4 -1)"
        fillRule="evenodd"
        clipRule="evenodd"
        d="M5.50917 5.86489C5.57673 5.3694 5.99993 5 6.5 5H9.5C10.0001 5 10.4233 5.3694 10.4908 5.86489L11.6899 14.6582L11.9889 16.6517C12.0709 17.1978 11.6945 17.707 11.1483 17.7889C10.6022 17.8709 10.093 17.4945 10.0111 16.9483L9.83881 15.8H6.16119L5.98894 16.9483C5.90701 17.4945 5.39783 17.8709 4.85166 17.7889C4.30548 17.707 3.92914 17.1978 4.01106 16.6517L4.31007 14.6583L5.50917 5.86489ZM6.44562 13.8H9.55438L8.62711 7H7.37289L6.44562 13.8Z"
      />
      {/* A style, as presentation attributes do not accept CSS variables. */}
      <rect x="6" y="18" width="12" height="2" rx="1" style={{ fill: color }} />
    </svg>
  );
}
