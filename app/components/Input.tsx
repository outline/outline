import * as VisuallyHidden from "radix-ui/visually-hidden";
import * as React from "react";
import { mergeRefs } from "react-merge-refs";
import styled from "styled-components";
import { breakpoint } from "@shared/styles/breakpoint";
import { MOBILE_TOUCH_TARGET } from "@shared/constants";
import { s, ellipsis } from "@shared/styles";
import Flex from "~/components/Flex";
import Text from "~/components/Text";
import Fade from "~/components/Fade";
import { undraggableOnDesktop } from "~/styles";

export const NativeTextarea = styled.textarea<{
  hasIcon?: boolean;
  hasPrefix?: boolean;
  $autoSize?: boolean;
  $minHeight?: string;
  $maxHeight?: string;
}>`
  border: 0;
  flex: 1;
  padding: 8px 12px 8px
    ${(props) => (props.hasPrefix ? 0 : props.hasIcon ? "8px" : "12px")};
  outline: none;
  background: none;
  color: ${s("text")};

  ${(props) => props.$autoSize && `field-sizing: content;`}
  ${(props) => props.$minHeight && `min-height: ${props.$minHeight};`}
  ${(props) => props.$maxHeight && `max-height: ${props.$maxHeight};`}

  &:disabled,
  &::placeholder {
    color: ${s("placeholder")};
    opacity: 1;
  }
`;

export const NativeInput = styled.input<{
  hasIcon?: boolean;
  hasPrefix?: boolean;
}>`
  border: 0;
  flex: 1;
  padding: 8px 12px 8px
    ${(props) => (props.hasPrefix ? 0 : props.hasIcon ? "8px" : "12px")};
  outline: none;
  background: none;
  color: ${s("text")};
  height: 30px;
  min-width: 0;
  font-size: 15px;

  ${ellipsis()}
  ${undraggableOnDesktop()}

  &[readOnly] {
    color: ${s("textSecondary")};
  }

  &:disabled,
  &::placeholder {
    color: ${s("placeholder")};
    opacity: 1;
  }

  &:-webkit-autofill,
  &:-webkit-autofill:hover,
  &:-webkit-autofill:focus {
    -webkit-box-shadow: 0 0 0px 1000px ${s("background")} inset;
  }

  &::-webkit-search-cancel-button {
    -webkit-appearance: none;
  }

  ${breakpoint("mobile", "tablet")`
    font-size: 16px;
    height: ${MOBILE_TOUCH_TARGET - 2}px;
  `};
`;

export const Wrapper = styled.div<{
  flex?: boolean;
  short?: boolean;
  minHeight?: number;
  minWidth?: number;
  maxHeight?: number;
}>`
  flex: ${(props) => (props.flex ? "1" : "0")};
  width: ${(props) => (props.short ? "49%" : "auto")};
  max-width: ${(props) => (props.short ? "350px" : "100%")};
  min-width: ${({ minWidth }) => (minWidth ? `${minWidth}px` : "initial")};
  min-height: ${({ minHeight }) => (minHeight ? `${minHeight}px` : "0")};
  max-height: ${({ maxHeight }) => (maxHeight ? `${maxHeight}px` : "initial")};
`;

const IconWrapper = styled.span`
  position: relative;
  inset-inline-start: 4px;
  width: 24px;
  height: 24px;
`;

export const Outline = styled(Flex)<{
  margin?: string | number;
  hasError?: boolean;
  $focused?: boolean;
  $round?: boolean;
}>`
  position: relative;
  flex: 1;
  margin: ${(props) =>
    props.margin !== undefined ? props.margin : "0 0 16px"};
  color: inherit;
  border-width: 1px;
  border-style: solid;
  border-color: ${(props) =>
    props.hasError
      ? props.theme.danger
      : props.$focused
        ? props.theme.inputBorderFocused
        : props.theme.inputBorder};
  border-radius: ${(props) => (props.$round ? "16px" : "4px")};
  font-weight: normal;

  ${breakpoint("mobile", "tablet")`
    ${(props: { $round?: boolean }) =>
      props.$round && `border-radius: ${MOBILE_TOUCH_TARGET / 2}px;`}
  `};
  align-items: center;
  overflow: hidden;
  background: ${s("background")};

  /* Prevents an issue where input placeholder appears in a selected style when double clicking title bar */
  user-select: none;
`;

const CharacterCount = styled.span<{ $warning?: boolean }>`
  position: absolute;
  top: 0;
  inset-inline-end: 0;
  font-size: 11px;
  line-height: 1;
  padding: 2px 4px;
  border-start-start-radius: 0;
  border-start-end-radius: 0;
  border-end-end-radius: 0;
  border-end-start-radius: 2px;
  background: ${(props) =>
    props.$warning ? props.theme.warning : props.theme.inputBorder};
  color: ${(props) =>
    props.$warning ? props.theme.white : props.theme.textTertiary};
  pointer-events: none;
`;

export const LabelText = styled.div`
  font-weight: 500;
  padding-bottom: 4px;
  display: inline-block;
`;

export interface Props extends Omit<
  React.InputHTMLAttributes<HTMLInputElement | HTMLTextAreaElement>,
  "prefix"
> {
  type?: "text" | "email" | "checkbox" | "search" | "textarea" | "password";
  labelHidden?: boolean;
  label?: string;
  flex?: boolean;
  short?: boolean;
  margin?: string | number;
  error?: string;
  rows?: number;
  /** Optional component that appears inside the input before the textarea and any icon */
  prefix?: React.ReactNode;
  /** Optional icon that appears inside the input before the textarea */
  icon?: React.ReactNode;
  /** Show a character count near the maxLength limit. Always shown for textareas, opt-in for other types. */
  showCharacterCount?: boolean;
  /** An optional soft limit below maxLength. When the value exceeds this, the character count is shown in a warning color. */
  warningLimit?: number;
  /** For textareas, grow the height to fit content. Use with `maxHeight` to cap the growth. */
  autoSize?: boolean;
  /** Minimum height of the textarea as a CSS length value (e.g. "3lh", "80px"). */
  minHeight?: string;
  /** Maximum height of the textarea as a CSS length value (e.g. "20lh", "400px"). */
  maxHeight?: string;
  /** Whether to use a round border-radius (16px) instead of the default (4px). */
  round?: boolean;
  /** Like autoFocus, but also select any text in the input */
  autoSelect?: boolean;
  /** Callback is triggered with the CMD+Enter keyboard combo */
  onRequestSubmit?: (
    ev: React.KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>
  ) => unknown;
  onFocus?: (ev: React.SyntheticEvent) => unknown;
  onBlur?: (ev: React.SyntheticEvent) => unknown;
}

function Input(
  props: Props & { ref?: React.Ref<HTMLInputElement | HTMLTextAreaElement> }
) {
  const internalRef = React.useRef<
    HTMLInputElement | HTMLTextAreaElement | null
  >(null);
  const generatedId = React.useId();
  const [focused, setFocused] = React.useState(false);
  const [charCount, setCharCount] = React.useState(() => {
    if (typeof props.value === "string") {
      return props.value.length;
    }
    if (typeof props.defaultValue === "string") {
      return props.defaultValue.length;
    }
    return 0;
  });

  React.useEffect(() => {
    if (typeof props.value === "string") {
      setCharCount(props.value.length);
    }
  }, [props.value]);

  // Uncontrolled inputs, such as react-hook-form fields, get their value through the ref.
  React.useEffect(() => {
    if (internalRef.current) {
      setCharCount(internalRef.current.value.length);
    }
  }, []);

  const handleBlur = (ev: React.SyntheticEvent) => {
    setFocused(false);

    if (props.onBlur) {
      props.onBlur(ev);
    }
  };

  const handleFocus = (ev: React.SyntheticEvent) => {
    setFocused(true);

    if (props.onFocus) {
      props.onFocus(ev);
    }
  };

  const handleChange = (
    ev: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>
  ) => {
    setCharCount(ev.target.value.length);
    if (props.onChange) {
      props.onChange(ev);
    }
  };

  const handleKeyDown = (
    ev: React.KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>
  ) => {
    if (ev.key === "Enter" && ev.metaKey) {
      if (props.onRequestSubmit) {
        props.onRequestSubmit(ev);
        return;
      }
    }

    if (props.onKeyDown) {
      props.onKeyDown(ev);
    }
  };

  React.useEffect(() => {
    if (props.autoSelect && internalRef.current) {
      internalRef.current.select();
    }
  }, [props.autoSelect, internalRef]);

  const {
    type = "text",
    icon,
    label,
    margin,
    error,
    className,
    short,
    flex,
    prefix,
    round,
    labelHidden,
    maxLength,
    showCharacterCount,
    warningLimit,
    autoSize,
    minHeight,
    maxHeight,
    onFocus,
    onBlur,
    onChange,
    onRequestSubmit,
    children,
    ref,
    id = generatedId,
    ...rest
  } = props;

  const showCharCount =
    (type === "textarea" || showCharacterCount) &&
    maxLength !== undefined &&
    (charCount >= maxLength * 0.9 ||
      (warningLimit !== undefined && charCount >= warningLimit));

  const overWarningLimit =
    warningLimit !== undefined && charCount > warningLimit;

  const wrappedLabel = <LabelText>{label}</LabelText>;

  // Ensure the control always has an accessible name. When no visible or
  // visually-hidden label is provided, fall back to the placeholder text so
  // that screen readers announce a persistent name for the field. A caller
  // supplied aria-label/aria-labelledby (spread via rest) still takes
  // precedence over this fallback.
  const fallbackAriaLabel =
    !label && typeof props.placeholder === "string"
      ? props.placeholder
      : undefined;

  return (
    <Wrapper className={className} short={short} flex={flex}>
      <label htmlFor={id}>
        {label &&
          (labelHidden ? (
            <VisuallyHidden.Root>{wrappedLabel}</VisuallyHidden.Root>
          ) : (
            wrappedLabel
          ))}
        <Outline $focused={focused} $round={round} margin={margin}>
          {prefix}
          {icon && <IconWrapper>{icon}</IconWrapper>}
          {type === "textarea" ? (
            <NativeTextarea
              ref={mergeRefs([
                internalRef as React.Ref<HTMLTextAreaElement>,
                ref as React.Ref<HTMLTextAreaElement>,
              ])}
              onBlur={handleBlur}
              onFocus={handleFocus}
              hasIcon={!!icon}
              hasPrefix={!!prefix}
              $autoSize={autoSize}
              $minHeight={minHeight}
              $maxHeight={maxHeight}
              aria-label={fallbackAriaLabel}
              {...rest}
              id={id}
              // set it after "rest" to override props from spread.
              maxLength={maxLength}
              onKeyDown={handleKeyDown}
              onChange={handleChange}
            />
          ) : (
            <NativeInput
              ref={mergeRefs([
                internalRef as React.Ref<HTMLInputElement>,
                ref as React.Ref<HTMLInputElement>,
              ])}
              onBlur={handleBlur}
              onFocus={handleFocus}
              hasIcon={!!icon}
              hasPrefix={!!prefix}
              type={type}
              aria-label={fallbackAriaLabel}
              {...rest}
              id={id}
              // set it after "rest" to override "onKeyDown" and "onChange" from prop.
              maxLength={maxLength}
              onKeyDown={handleKeyDown}
              onChange={handleChange}
            />
          )}
          {showCharCount && (
            <Fade>
              <CharacterCount $warning={overWarningLimit}>
                {charCount}/{maxLength}
              </CharacterCount>
            </Fade>
          )}
          {children}
        </Outline>
      </label>
      {error && (
        <TextWrapper>
          <Text type="danger" size="xsmall">
            {error}
          </Text>
        </TextWrapper>
      )}
    </Wrapper>
  );
}

export const TextWrapper = styled.span`
  min-height: 16px;
  display: block;
  margin-top: -16px;
`;

export default Input;
