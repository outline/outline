import * as React from "react";
import { useForm } from "react-hook-form";
import { useTranslation, Trans } from "react-i18next";
import { toast } from "sonner";
import { errToString } from "@shared/utils/error";
import Button from "~/components/Button";
import Flex from "~/components/Flex";
import Input from "~/components/Input";
import Text from "~/components/Text";
import useStores from "~/hooks/useStores";
import { client } from "~/utils/ApiClient";

interface FormData {
  apiKey: string;
}

interface Props {
  /** Called after the account is connected. */
  onConnect: () => Promise<unknown>;
}

/**
 * Dialog that connects the current user's Granola account with an API key.
 */
export function GranolaConnectDialog({ onConnect }: Props) {
  const { t } = useTranslation();
  const { dialogs, integrations } = useStores();
  const { register, handleSubmit, formState } = useForm<FormData>({
    defaultValues: { apiKey: "" },
  });

  const handleFormSubmit = React.useCallback(
    async (data: FormData) => {
      try {
        const res = await client.post("/granola.connect", {
          apiKey: data.apiKey.trim(),
        });
        integrations.add(res.data);
        integrations.addPolicies(res.policies);
        dialogs.closeAllModals();
        await onConnect();
      } catch (err) {
        toast.error(errToString(err));
      }
    },
    [dialogs, integrations, onConnect]
  );

  return (
    <form onSubmit={handleSubmit(handleFormSubmit)}>
      <Flex column gap={12}>
        <Text as="p" type="secondary">
          <Trans>
            You can create a personal API key in Granola under Settings →
            Connectors → API keys. API keys are only available on Granola
            Business and Enterprise plans.
          </Trans>
        </Text>
        <Input
          label={t("API key")}
          type="password"
          placeholder="grn_…"
          autoComplete="off"
          {...register("apiKey")}
          required
          autoFocus
        />
        <Flex justify="flex-end">
          <Button type="submit" disabled={formState.isSubmitting}>
            {formState.isSubmitting ? `${t("Connecting")}…` : t("Connect")}
          </Button>
        </Flex>
      </Flex>
    </form>
  );
}
