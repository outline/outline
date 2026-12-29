import type { NodeSelection } from "prosemirror-state";
import * as Toolbar from "radix-ui/toolbar";
import * as VisuallyHidden from "radix-ui/visually-hidden";
import { clamp } from "es-toolkit";
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import styled from "styled-components";
import Flex from "@shared/components/Flex";
import Text from "@shared/components/Text";
import { embedDefaultHeight } from "@shared/editor/components/Embed";
import { contentWidth } from "@shared/editor/lib/contentWidth";
import { isAspectRatioLocked } from "@shared/editor/queries/isAspectRatioLocked";
import {
  pdfNaturalHeight,
  pdfNaturalWidth,
  resolvePDFDimensions,
} from "@shared/editor/lib/pdf";
import { EditorStyleHelper } from "@shared/editor/styles/EditorStyleHelper";
import { extraArea } from "@shared/styles";
import Input, { NativeInput, Outline } from "~/components/Input";
import { useEditor } from "./EditorContext";
import { AspectRatioLockButton } from "./AspectRatioLockButton";
import Tooltip from "./Tooltip";
import { useTranslation } from "react-i18next";

type Dimension = {
  width: string;
  height: string;
  changed: "width" | "height" | "none";
};

interface DimensionError {
  type: "width" | "height";
  min: number;
  max: number;
}

interface Props {
  /** Tooltip shown when the dimension inputs are hovered. */
  tooltip?: string;
}

/**
 * Toolbar inputs to change the width and height of the selected media node.
 *
 * @param props - the component props.
 * @returns the dimension inputs.
 */
export function MediaDimension({ tooltip }: Props) {
  const isDraggingRef = useRef(false);
  const isSteppingRef = useRef(false);
  const { t } = useTranslation();
  const { view, commands } = useEditor();
  const { state } = view;
  const { selection } = state;

  // This component will be rendered for specific media nodes like image, video or pdfs (NodeSelection types).
  const node = (selection as NodeSelection).node;
  const nodeType = node.type.name;
  const nodeWidth = node.attrs.width as number | null | undefined;
  const nodeHeight = node.attrs.height as number | null | undefined;
  const [maxWidth] = useState(() => contentWidth(view.dom));

  // Embeds without a stored size fill the editor width at their default height.
  const { width, height } =
    nodeType === "attachment"
      ? resolvePDFDimensions(nodeWidth, nodeHeight)
      : nodeType === "embed"
        ? {
            width: nodeWidth || maxWidth,
            height: nodeHeight ?? embedDefaultHeight,
          }
        : { width: nodeWidth ?? 0, height: nodeHeight ?? 0 };

  // Only PDFs and embeds can be unlocked, images and videos keep their natural aspect ratio.
  const canUnlock = nodeType === "attachment" || nodeType === "embed";
  const isLocked = !canUnlock || isAspectRatioLocked(node);

  // Full-width images store their natural width, so the editor width gives their
  // aspect ratio. PDFs and embeds always store dimensions with a matching ratio.
  const ratioWidth = canUnlock ? width : Math.min(width, maxWidth);

  const [localDimension, setLocalDimension] = useState<Dimension>(() => ({
    width: width ? String(width) : "",
    height: height ? String(height) : "",
    changed: "none",
  }));
  const [error, setError] = useState<DimensionError>();
  const [isTooltipOpen, setTooltipOpen] = useState(false);
  const hintId = useId();

  // Read when needed, as the media may load after the toolbar is shown.
  const getSize = useCallback(() => {
    if (width && height) {
      return { width: ratioWidth, height };
    }

    // Media without a complete stored size keeps the ratio of the loaded file.
    const element = view.nodeDOM(selection.from);
    const media =
      element instanceof HTMLElement
        ? element.querySelector<HTMLImageElement | HTMLVideoElement>(
            `img.${EditorStyleHelper.imageHandle}, video`
          )
        : null;
    const [naturalWidth, naturalHeight] =
      media instanceof HTMLVideoElement
        ? [media.videoWidth, media.videoHeight]
        : [media?.naturalWidth, media?.naturalHeight];

    if (!naturalWidth || !naturalHeight) {
      return undefined;
    }

    const renderedWidth = Math.min(width || naturalWidth, maxWidth);
    return {
      width: renderedWidth,
      height: renderedWidth * (naturalHeight / naturalWidth),
    };
  }, [view, selection.from, width, height, ratioWidth, maxWidth]);

  const getBounds = useCallback(
    (type: "width" | "height") => {
      const max = Math.floor(maxWidth);
      if (type === "width") {
        return { min: 50, max };
      }

      // Unlocked height does not change the width, so limit it to a full-width page.
      const size = (isLocked && getSize()) || {
        width: pdfNaturalWidth,
        height: pdfNaturalHeight,
      };

      // Round down, so that the width for the largest height is also in range.
      const maxHeight = Math.floor((max * size.height) / size.width);

      return { min: Math.min(50, maxHeight), max: maxHeight };
    },
    [getSize, maxWidth, isLocked]
  );

  const reset = useCallback(() => {
    setLocalDimension({
      width: width ? String(width) : "",
      height: height ? String(height) : "",
      changed: "none",
    });
    setError(undefined);
  }, [width, height]);

  const getError = useCallback(
    ({ changed, ...dimension }: Dimension): DimensionError | undefined => {
      if (changed === "none") {
        return undefined;
      }

      const value = Number(dimension[changed]);
      const stored = changed === "width" ? width : height;
      const { min, max } = getBounds(changed);
      return value && value !== stored && (value < min || value > max)
        ? { type: changed, min, max }
        : undefined;
    },
    [getBounds, width, height]
  );

  const handleChange = useCallback(
    (type: "width" | "height") => (e: React.ChangeEvent<HTMLInputElement>) => {
      const { value } = e.target;
      const isNumber = /^\d+$/.test(value);

      if (value && (!isNumber || value === "0")) {
        return;
      }

      setError(undefined);

      setLocalDimension((prev) => {
        if (type === "width") {
          return {
            ...prev,
            width: value,
            changed: "width",
          };
        }
        return {
          ...prev,
          height: value,
          changed: "height",
        };
      });
    },
    []
  );

  const commit = useCallback(
    (dimension: Dimension) => {
      const localWidth = Number(dimension.width);
      const localHeight = Number(dimension.height);
      const isWidth = dimension.changed === "width";

      const isUnchanged =
        dimension.changed === "none" ||
        !Number(dimension[dimension.changed]) ||
        (localWidth === width && localHeight === height);
      const size = getSize();

      // Check bounds here since the 'onChange' error checker is debounced.
      if (isUnchanged || !size || getError(dimension)) {
        reset();
        return;
      }

      const isIndependent = canUnlock && !isLocked;
      const finalWidth =
        isIndependent || isWidth
          ? localWidth
          : Math.round((size.width / size.height) * localHeight);
      const finalHeight =
        isIndependent || !isWidth
          ? localHeight
          : Math.round((size.height / size.width) * localWidth);

      if (nodeType === "image") {
        commands["resizeImage"]({
          width: finalWidth,
          height: finalHeight,
        });
      } else if (nodeType === "attachment") {
        commands["resizeAttachment"]({
          width: finalWidth,
          height: finalHeight,
        });
      } else if (nodeType === "video") {
        commands["resizeVideo"]({
          width: finalWidth,
          height: finalHeight,
        });
      } else if (nodeType === "embed") {
        commands["resizeEmbed"]({
          width: finalWidth,
          height: finalHeight,
        });
      }
    },
    [
      commands,
      width,
      height,
      nodeType,
      reset,
      getSize,
      getError,
      canUnlock,
      isLocked,
    ]
  );

  const handleBlur = useCallback(
    ({ nativeEvent }: React.SyntheticEvent) => {
      if (isSteppingRef.current) {
        return;
      }
      commit(localDimension);

      // Editor commands focus the editor, so return focus to where it was moving.
      const target =
        nativeEvent instanceof FocusEvent ? nativeEvent.relatedTarget : null;
      if (target instanceof HTMLElement) {
        target.focus();
      }

      // The other input shows its new value on the next render, which loses the
      // selection that the browser makes on Tab.
      if (target instanceof HTMLInputElement) {
        requestAnimationFrame(() => target.select());
      }
    },
    [commit, localDimension]
  );

  const handleToggleLock = useCallback(() => {
    commands[
      nodeType === "embed"
        ? "toggleEmbedAspectRatioLock"
        : "toggleAttachmentAspectRatioLock"
    ]();
    setError(undefined);
  }, [commands, nodeType]);

  const handleKeyDown = useCallback(
    (type: "width" | "height") =>
      (e: React.KeyboardEvent<HTMLInputElement>) => {
        if (e.key === "Enter") {
          const rangeError = getError(localDimension);
          if (rangeError) {
            setError(rangeError);
            return;
          }
          commit(localDimension);
        } else if (e.key === "Escape") {
          reset();
        } else if (e.key === "ArrowUp" || e.key === "ArrowDown") {
          e.preventDefault();

          // Shift steps by 10, like number inputs in design tools.
          const step = (e.shiftKey ? 10 : 1) * (e.key === "ArrowUp" ? 1 : -1);
          const current =
            parseInt(localDimension[type], 10) ||
            Math.round(getSize()?.[type] ?? 0);
          const { min, max } = getBounds(type);
          const next = clamp(current + step, min, max);
          const dimension: Dimension = {
            ...localDimension,
            [type]: String(next),
            changed: type,
          };

          setError(undefined);
          setLocalDimension(dimension);

          // Editor commands focus the editor, so return focus to keep stepping.
          const input = e.currentTarget;
          isSteppingRef.current = true;
          commit(dimension);
          input.focus();
          isSteppingRef.current = false;
        }
      },
    [reset, commit, localDimension, getSize, getBounds, getError]
  );

  // Sync dimension changes from outside, without clobbering in-progress edits
  // to the inputs (which also change `localDimension`).
  const prevSizeRef = useRef({ width, height });
  useLayoutEffect(() => {
    const prev = prevSizeRef.current;
    prevSizeRef.current = { width, height };

    if (isDraggingRef.current) {
      return;
    }
    if (prev.width !== width || prev.height !== height) {
      reset();
    }
  }, [width, height, reset]);

  // Listen to drag resize updates in real-time.
  useEffect(() => {
    const handleDragResize = (event: Event) => {
      const customEvent = event as CustomEvent<{
        width: number;
        height?: number;
        isDragging?: boolean;
      }>;
      const {
        width: newWidth,
        height: newHeight,
        isDragging,
      } = customEvent.detail;

      if (isDragging !== undefined) {
        isDraggingRef.current = isDragging;
      }

      const dimensions =
        nodeType === "attachment"
          ? resolvePDFDimensions(newWidth, newHeight)
          : { width: newWidth, height: newHeight };

      setLocalDimension({
        width: dimensions.width ? String(dimensions.width) : "",
        height: dimensions.height ? String(dimensions.height) : "",
        changed: "none",
      });
    };

    window.addEventListener("media-drag-resize", handleDragResize);
    return () => {
      window.removeEventListener("media-drag-resize", handleDragResize);
    };
  }, [nodeType]);

  // Debounce validation so errors are not shown while typing.
  useEffect(() => {
    const timeout = setTimeout(() => {
      const rangeError = getError(localDimension);
      if (rangeError) {
        setError(rangeError);
      }
    }, 200);

    return () => clearTimeout(timeout);
  }, [localDimension, getError]);

  const hint = error
    ? error.type === "width"
      ? t("Width must be between {{ min }} and {{ max }} pixels", error)
      : isLocked
        ? t(
            "Height must be between {{ min }} and {{ max }} pixels to keep the aspect ratio",
            error
          )
        : t("Height must be between {{ min }} and {{ max }} pixels", error)
    : undefined;

  return (
    <StyledFlex align="center">
      <Tooltip
        content={hint ?? tooltip}
        open={!!hint || isTooltipOpen}
        onOpenChange={setTooltipOpen}
      >
        <Flex align="center">
          <StyledInput
            label={t("Image width")}
            labelHidden
            placeholder={t("Width")}
            value={localDimension.width}
            onChange={handleChange("width")}
            onBlur={handleBlur}
            onKeyDown={handleKeyDown("width")}
            aria-invalid={error?.type === "width"}
            aria-describedby={error?.type === "width" ? hintId : undefined}
            $error={error?.type === "width"}
          />
          <Text size="xsmall" type="tertiary">
            ×
          </Text>
          <StyledInput
            label={t("Image height")}
            labelHidden
            placeholder={t("Height")}
            value={localDimension.height}
            onChange={handleChange("height")}
            onBlur={handleBlur}
            onKeyDown={handleKeyDown("height")}
            aria-invalid={error?.type === "height"}
            aria-describedby={error?.type === "height" ? hintId : undefined}
            $error={error?.type === "height"}
          />
        </Flex>
      </Tooltip>
      <VisuallyHidden.Root id={hintId} role="alert">
        {hint}
      </VisuallyHidden.Root>
      {canUnlock && (
        <Tooltip
          content={
            isLocked ? t("Aspect ratio locked") : t("Aspect ratio unlocked")
          }
        >
          <Toolbar.Button asChild>
            <AspectRatioLockButton
              isLocked={isLocked}
              onClick={handleToggleLock}
            />
          </Toolbar.Button>
        </Tooltip>
      )}
    </StyledFlex>
  );
}

const StyledFlex = styled(Flex)`
  pointer-events: all;
  position: relative;

  ${extraArea(4)}
`;

const StyledInput = styled(Input)<{ $error?: boolean }>`
  width: 50px;
  z-index: 1;

  ${Outline} {
    margin: 0;
    background: transparent;
    border-color: transparent;
  }

  ${NativeInput} {
    height: 22px;
    padding: 0;
    text-align: center;

    ${(props) => props.$error && `color: ${props.theme.danger}`};
  }
`;
