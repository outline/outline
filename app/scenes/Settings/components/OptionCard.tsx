import type { LocationDescriptor } from "history";
import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import styled, { css } from "styled-components";
import { s, ellipsis, hover } from "@shared/styles";
import Flex from "~/components/Flex";
import { VStack } from "~/components/primitives/VStack";
import Text from "~/components/Text";

interface Props {
  /** The name of the option. */
  title: string;
  /** Auxiliary text displayed below the title. */
  subtitle?: ReactNode;
  /** An icon representing the option. */
  icon: ReactNode;
  /** Content displayed in the top corner of the card. */
  actions?: ReactNode;
  /** Content displayed directly below the title. */
  children?: ReactNode;
  /** Whether the option cannot be chosen, a disabled card is not interactive. */
  disabled?: boolean;
  /** A location to navigate to, if provided the card is a link. */
  to?: LocationDescriptor;
  /** Called when the option is chosen. */
  onClick?: () => void;
}

/**
 * A card that represents one of several options, the whole card is the click
 * target.
 *
 * @param props The content of the card, and its location or click handler.
 * @returns a link or button styled as a card.
 */
export function OptionCard({
  title,
  subtitle,
  icon,
  actions,
  children,
  disabled,
  to,
  onClick,
}: Props) {
  const content = (
    <>
      <Flex justify="space-between" align="flex-start">
        <VStack align="flex-start">
          <Icon>{icon}</Icon>
          <VStack spacing={2} align="flex-start">
            <Name>{title}</Name>
            {children}
          </VStack>
        </VStack>
        {actions}
      </Flex>
      {subtitle && <Description>{subtitle}</Description>}
    </>
  );

  if (to) {
    return (
      <Card as={Link} to={to}>
        {content}
      </Card>
    );
  }

  if (disabled) {
    return <Card $disabled>{content}</Card>;
  }

  return (
    <Card as="button" type="button" onClick={onClick}>
      {content}
    </Card>
  );
}

/** A responsive grid of option cards. */
export const OptionGrid = styled.div`
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(240px, 1fr));
  gap: 16px;
  margin: 20px 0;
`;

const Icon = styled.span`
  display: flex;

  svg,
  img {
    width: 32px;
    height: 32px;
  }
`;

const Card = styled.div<{ $disabled?: boolean }>`
  display: flex;
  flex-direction: column;
  padding: 20px;
  background: ${s("background")};
  border: 1px solid ${s("inputBorder")};
  color: ${s("text")};
  border-radius: 8px;
  font: inherit;
  text-align: start;
  transition: box-shadow 200ms ease;

  &:focus-visible {
    outline: 2px solid ${s("accent")};
    outline-offset: 2px;
  }

  ${(props) =>
    props.$disabled
      ? css`
          order: 1;

          ${Icon} {
            opacity: 0.5;
          }
        `
      : css`
          cursor: var(--pointer);

          &:${hover} {
            box-shadow:
              rgba(0, 0, 0, 0.08) 0px 2px 4px,
              rgba(0, 0, 0, 0.06) 0px 4px 8px;
          }
        `}
`;

const Name = styled(Text)`
  margin: 0 0 -4px;
  font-size: 16px;
  font-weight: 600;
  color: ${s("text")};
  ${ellipsis()}
`;

const Description = styled(Text)`
  margin: 12px 0 0;
  font-size: 15px;
  max-width: 100%;
  color: ${s("textTertiary")};
`;
