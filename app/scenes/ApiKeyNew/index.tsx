import { endOfDay } from "date-fns";
import * as React from "react";
import { useForm, useWatch } from "react-hook-form";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import styled from "styled-components";
import { errToString } from "@shared/utils/error";
import { ApiKeyValidation } from "@shared/validations";
import Button from "~/components/Button";
import ExpiryDatePicker from "~/components/ExpiryDatePicker";
import Flex from "~/components/Flex";
import Input from "~/components/Input";
import type { Option } from "~/components/InputSelect";
import { InputSelect } from "~/components/InputSelect";
import Text from "~/components/Text";
import useStores from "~/hooks/useStores";
import useUserLocale from "~/hooks/useUserLocale";
import { dateToExpiry } from "~/utils/date";
import { ExpiryType, ExpiryValues, calculateExpiryDate } from "./utils";

type Props = {
  onSubmit: () => void;
};

interface FormData {
  name: string;
  scope: string;
  expiryType: ExpiryType;
  expiresAt?: Date;
}

function ApiKeyNew({ onSubmit }: Props) {
  const [currentDate] = React.useState(() => new Date());
  const { register, handleSubmit, formState, setValue, control } =
    useForm<FormData>({
      mode: "all",
      defaultValues: {
        name: "",
        scope: "",
        expiryType: ExpiryType.Month,
        expiresAt: calculateExpiryDate(currentDate, ExpiryType.Month),
      },
    });
  const [expiryType, expiresAt] = useWatch({
    control,
    name: ["expiryType", "expiresAt"],
  });

  const { apiKeys } = useStores();
  const { t } = useTranslation();
  const userLocale = useUserLocale();

  const submitDisabled =
    formState.isSubmitting ||
    !formState.isValid ||
    (!expiresAt && expiryType !== ExpiryType.NoExpiration);

  const expiryOptions = React.useMemo<Option[]>(
    () =>
      [...ExpiryValues.entries()].map(([expType, { label }]) => ({
        type: "item",
        label,
        value: expType,
      })),
    []
  );

  const handleExpiryTypeChange = React.useCallback(
    (value: string) => {
      const expiry = value as ExpiryType;
      setValue("expiryType", expiry);
      setValue("expiresAt", calculateExpiryDate(currentDate, expiry));
    },
    [currentDate, setValue]
  );

  const handleSelectCustomDate = React.useCallback(
    (date: Date) => {
      setValue("expiresAt", endOfDay(date));
    },
    [setValue]
  );

  const handleFormSubmit = React.useCallback(
    async (data: FormData) => {
      try {
        await apiKeys.create({
          name: data.name,
          expiresAt: data.expiresAt?.toISOString(),
          scope: data.scope
            ? data.scope.split(/[\s,]+/).filter(Boolean)
            : undefined,
        });
        toast.success(
          t(
            "API key created. Please copy the value now as it will not be shown again."
          )
        );
        onSubmit();
      } catch (err) {
        toast.error(errToString(err));
      }
    },
    [t, onSubmit, apiKeys]
  );

  return (
    <form onSubmit={handleSubmit(handleFormSubmit)}>
      <Flex column>
        <Input
          type="text"
          label={t("Name")}
          placeholder={t("Development")}
          {...register("name", { required: true })}
          minLength={ApiKeyValidation.minNameLength}
          maxLength={ApiKeyValidation.maxNameLength}
          required
          autoFocus
          flex
        />
        <Input
          type="text"
          label={t("Scopes")}
          placeholder="documents.info"
          {...register("scope")}
          flex
        />
        <Text type="secondary" size="small" as="p">
          {t(
            "Space-separated scopes restrict the access of this API key to specific parts of the API. Leave blank for full access."
          )}
        </Text>
        <Flex align="center" gap={8}>
          <StyledExpirySelect
            options={expiryOptions}
            value={expiryType}
            onChange={handleExpiryTypeChange}
            label={t("Expiration")}
          />
          {expiryType === ExpiryType.Custom ? (
            <StyledExpiryDatePicker
              selectedDate={expiresAt}
              onSelect={handleSelectCustomDate}
            />
          ) : (
            <StyledExpiryText type="secondary" size="small">
              {expiresAt
                ? `${dateToExpiry(expiresAt.toString(), t, userLocale)}.`
                : `${t("Never expires")}.`}
            </StyledExpiryText>
          )}
        </Flex>
      </Flex>
      <Flex justify="flex-end">
        <Button type="submit" disabled={submitDisabled}>
          {formState.isSubmitting ? `${t("Creating")}…` : t("Create")}
        </Button>
      </Flex>
    </form>
  );
}

const StyledExpirySelect = styled(InputSelect)`
  width: 150px !important;
  margin-bottom: 16px;
`;

const StyledExpiryDatePicker = styled(ExpiryDatePicker)`
  margin-top: 12px;
`;

const StyledExpiryText = styled(Text)`
  position: relative;
  top: 4px;
`;

export default ApiKeyNew;
