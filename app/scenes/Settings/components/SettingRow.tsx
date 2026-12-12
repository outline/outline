import { observer } from "mobx-react";
import { PadlockIcon } from "outline-icons";
import { transparentize } from "polished";
import * as React from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import styled from "styled-components";
import { Plan } from "@shared/types";
import type { PlanFeature } from "@shared/types";
import { breakpoint } from "@shared/styles/breakpoint";
import { PlanHelper } from "@shared/utils/PlanHelper";
import { UrlHelper } from "@shared/utils/UrlHelper";
import Flex from "~/components/Flex";
import Text from "~/components/Text";
import useCurrentTeam from "~/hooks/useCurrentTeam";
import { usePlanName } from "~/hooks/usePlanName";
import isCloudHosted from "~/utils/isCloudHosted";

type Props = {
  children?: React.ReactNode;
  label: React.ReactNode;
  description?: React.ReactNode;
  name: string;
  visible?: boolean;
  border?: boolean;
  compact?: boolean;
  /** The plan feature needed for this setting. Without it, the row shows an upsell. */
  entitlement?: PlanFeature;
};

const Row = styled(Flex)<{ $border?: boolean; $compact?: boolean }>`
  padding: ${(props) => (props.$compact ? "12px 0" : "22px 0")};
  align-items: ${(props) => (props.$compact ? "center" : "initial")};
  border-bottom: 1px solid
    ${(props) =>
      props.$border === false
        ? "transparent"
        : transparentize(0.5, props.theme.divider)};

  &:last-child {
    border-bottom: 0;
  }

  /* Center switches, unless the text column also holds a field. */
  &:has(> :last-child > [role="switch"]):not(
      :has(> :first-child :is(input, textarea))
    ) {
    align-items: center;
  }

  /* A switch column is only as wide as the switch. */
  &:has(> :last-child > [role="switch"]) > :last-child {
    flex: 0 0 auto;
  }

  ${breakpoint("mobile", "tablet")`
    &:has([role="switch"]) {
      gap: 16px;

      > :first-child {
        min-width: 0;
      }

      > :last-child {
        flex: 0 0 auto;
      }
    }

    &:not(:has([role="switch"])) {
      flex-direction: column;
      gap: 12px;

      > :last-child > * {
        align-self: stretch;
      }
    }
  `};
`;

const Column = styled.div`
  display: flex;
  flex-direction: column;
  flex-basis: 100%;
  flex: 1;

  &:first-child {
    min-width: 50%;

    ${breakpoint("tablet")`
      min-width: 65%;
    `}
  }

  &:last-child {
    min-width: 0;

    > * {
      align-self: flex-end;
    }

    /* Text fields and selects fill the column. */
    > :has(input:not([type="file"]), textarea, [role="combobox"]) {
      align-self: stretch;
    }
  }

  ${breakpoint("tablet")`
    p {
      margin-bottom: 0;
    }
  `};
`;

const Label = styled(Text)`
  margin-bottom: 4px;
`;

const SettingRow: React.FC<Props> = ({
  visible,
  description,
  compact,
  name,
  label,
  border,
  entitlement,
  children,
}: Props) => {
  if (visible === false) {
    return null;
  }

  return (
    <Row gap={32} $border={border} $compact={compact}>
      <Column>
        <Label as="h3">
          <label htmlFor={name}>{label}</label>
        </Label>
        {description && (
          <Text as="p" type="secondary">
            {description}
          </Text>
        )}
        {entitlement && <Upsell feature={entitlement} />}
      </Column>
      <Column>{children}</Column>
    </Row>
  );
};

const Upsell = observer(function Upsell({ feature }: { feature: PlanFeature }) {
  const { t } = useTranslation();
  const team = useCurrentTeam();
  const plan = PlanHelper.getMinimumPlan(feature) ?? Plan.Enterprise;
  const planName = usePlanName(plan);

  if (team.hasEntitlement(feature)) {
    return null;
  }

  return (
    <UpsellText as="p" type="tertiary" size="small">
      <PadlockIcon size={18} />
      {t("Available on {{ planName }}", { planName })}
      {" · "}
      {isCloudHosted ? (
        <Link to="/settings/billing">{t("View plans")}</Link>
      ) : (
        <a href={UrlHelper.pricing} target="_blank" rel="noopener noreferrer">
          {t("View plans")}
        </a>
      )}
    </UpsellText>
  );
});

const UpsellText = styled(Text)`
  display: flex;
  align-items: center;
  gap: 2px;
  margin-top: 4px;

  > svg {
    flex-shrink: 0;
    margin-inline-start: -3px;
  }

  a {
    color: inherit;
    text-decoration: underline;
  }
`;

export default SettingRow;
