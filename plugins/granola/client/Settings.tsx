import { observer } from "mobx-react";
import { EditIcon, PlusIcon, TrashIcon } from "outline-icons";
import { useCallback, useState } from "react";
import { useForm } from "react-hook-form";
import { useTranslation, Trans } from "react-i18next";
import { toast } from "sonner";
import { IntegrationService, IntegrationType } from "@shared/types";
import { errToString } from "@shared/utils/error";
import { Avatar, AvatarSize } from "~/components/Avatar";
import Button from "~/components/Button";
import Flex from "~/components/Flex";
import Heading from "~/components/Heading";
import Input from "~/components/Input";
import List from "~/components/List";
import ListItem from "~/components/List/Item";
import NudeButton from "~/components/NudeButton";
import Text from "~/components/Text";
import Time from "~/components/Time";
import Tooltip from "~/components/Tooltip";
import useCurrentUser from "~/hooks/useCurrentUser";
import useRequest from "~/hooks/useRequest";
import useStores from "~/hooks/useStores";
import type Integration from "~/models/Integration";
import type Policy from "~/models/Policy";
import type User from "~/models/User";
import { ConnectedButton } from "~/scenes/Settings/components/ConnectedButton";
import { IntegrationScene } from "~/scenes/Settings/components/IntegrationScene";
import type { PartialExcept } from "~/types";
import { client } from "~/utils/ApiClient";
import type { GranolaRule } from "../shared/types";
import GranolaIcon from "./Icon";
import RuleDialog from "./components/RuleDialog";

interface Connection {
  id: string;
  userId: string;
  createdAt: string;
}

interface ListResponse {
  data: Connection[];
  users: PartialExcept<User, "id">[];
  policies: Policy[];
}

function Granola() {
  const { integrations, users } = useStores();
  const user = useCurrentUser();
  const { t } = useTranslation();

  const integration = integrations.find({
    type: IntegrationType.LinkedAccount,
    service: IntegrationService.Granola,
    userId: user.id,
  }) as Integration<IntegrationType.LinkedAccount> | undefined;
  const settings = integration?.settings?.granola;

  const fetchConnections = useCallback(async () => {
    const res = await client.post<ListResponse>("/granola.list");
    res.users.forEach((item) => users.add(item));
    // The rules come from the store, and another tab can change the connection.
    res.data
      .filter((item) => item.userId === user.id)
      .forEach((item) => integrations.add(item));
    integrations.addPolicies(res.policies);
    return res.data;
  }, [users, integrations, user.id]);
  const { data: connections, request: refresh } = useRequest(
    fetchConnections,
    true
  );

  const handleDisconnect = useCallback(
    async (id: string) => {
      await client.post("/integrations.delete", { id });
      if (integrations.get(id)) {
        integrations.remove(id);
      }
      await refresh();
    },
    [integrations, refresh]
  );

  return (
    <IntegrationScene title="Granola" icon={<GranolaIcon />}>
      <Heading>Granola</Heading>
      <Text as="p">
        <Trans>
          Publish your Granola meeting notes as documents automatically. Each
          person connects their own Granola account and chooses where their
          notes go for each Granola folder.
        </Trans>
      </Text>

      {connections?.length ? (
        <>
          <Heading as="h2">{t("Connected")}</Heading>
          <List>
            {connections.map((connection) => (
              <ConnectionItem
                key={connection.id}
                connection={connection}
                onDisconnect={handleDisconnect}
              />
            ))}
          </List>
        </>
      ) : null}

      {integration && settings ? (
        <Rules integration={integration} rules={settings.rules} />
      ) : (
        <ConnectForm onConnect={refresh} />
      )}
    </IntegrationScene>
  );
}

interface ConnectionItemProps {
  connection: Connection;
  onDisconnect: (id: string) => Promise<void>;
}

const ConnectionItem = observer(function ConnectionItem({
  connection,
  onDisconnect,
}: ConnectionItemProps) {
  const { t } = useTranslation();
  const { users, policies } = useStores();
  const user = useCurrentUser();
  const owner = users.get(connection.userId);
  const canDelete = policies.abilities(connection.id).delete;
  const isOwn = connection.userId === user.id;

  return (
    <ListItem
      small
      title={
        isOwn
          ? t("{{ userName }} (you)", { userName: owner?.name })
          : (owner?.name ?? t("Unknown user"))
      }
      subtitle={
        <>
          <Trans>Connected on</Trans>{" "}
          <Time
            dateTime={connection.createdAt}
            relative={false}
            format={{ en_US: "MMMM d, y" }}
          />
        </>
      }
      image={owner ? <Avatar model={owner} size={AvatarSize.Large} /> : null}
      actions={
        canDelete ? (
          <ConnectedButton
            onClick={() => onDisconnect(connection.id)}
            confirmationMessage={
              isOwn
                ? t(
                    "Disconnecting will stop publishing your new Granola notes. Are you sure?"
                  )
                : t(
                    "Disconnecting will stop publishing new Granola notes from {{ userName }}. Are you sure?",
                    { userName: owner?.name }
                  )
            }
          />
        ) : null
      }
    />
  );
});

interface FormData {
  apiKey: string;
}

interface ConnectFormProps {
  onConnect: () => Promise<unknown>;
}

const ConnectForm = observer(function ConnectForm({
  onConnect,
}: ConnectFormProps) {
  const { t } = useTranslation();
  const { integrations } = useStores();
  const { register, handleSubmit } = useForm<FormData>({
    defaultValues: { apiKey: "" },
  });
  const [saving, setSaving] = useState(false);

  const handleConnect = async (data: FormData) => {
    setSaving(true);
    try {
      const res = await client.post("/granola.connect", {
        apiKey: data.apiKey.trim(),
      });
      integrations.add(res.data);
      integrations.addPolicies(res.policies);
      await onConnect();
    } catch (err) {
      toast.error(errToString(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={handleSubmit(handleConnect)}>
      <Heading as="h2">{t("Connect your account")}</Heading>
      <Text as="p" type="secondary">
        <Trans>
          Create a personal API key in Granola under Settings, Connectors, API
          keys. API keys are available on the Granola Business and Enterprise
          plans.
        </Trans>
      </Text>
      <Input
        label={t("API key")}
        type="password"
        placeholder="grn_…"
        autoComplete="off"
        {...register("apiKey")}
        required
      />
      <Button type="submit" disabled={saving}>
        {saving ? `${t("Connecting")}…` : t("Connect")}
      </Button>
    </form>
  );
});

interface RulesProps {
  integration: Integration<IntegrationType.LinkedAccount>;
  rules: GranolaRule[];
}

const Rules = observer(function Rules({ integration, rules }: RulesProps) {
  const { t } = useTranslation();
  const { collections, documents, dialogs, integrations } = useStores();

  const save = useCallback(
    async (next: GranolaRule[]) => {
      try {
        const res = await client.post("/granola.update", {
          id: integration.id,
          rules: next,
        });
        integrations.add(res.data);
      } catch (err) {
        toast.error(errToString(err));
        throw err;
      }
    },
    [integration.id, integrations]
  );

  const openDialog = (index?: number) => {
    const rule = index === undefined ? undefined : rules[index];
    dialogs.openModal({
      title: rule ? t("Edit rule") : t("Add rule"),
      content: (
        <RuleDialog
          integrationId={integration.id}
          rule={rule}
          usedFolderIds={rules
            .filter((_, i) => i !== index)
            .map((other) => other.folderId)}
          onSubmit={async (updated) => {
            await save(
              index === undefined
                ? [...rules, updated]
                : rules.map((other, i) => (i === index ? updated : other))
            );
            dialogs.closeAllModals();
          }}
        />
      ),
    });
  };

  const locationName = (rule: GranolaRule) =>
    (rule.documentId && documents.get(rule.documentId)?.title) ||
    (rule.collectionId && collections.get(rule.collectionId)?.name) ||
    rule.locationName ||
    t("Unknown location");

  return (
    <>
      <Heading as="h2">
        <Flex justify="space-between" auto>
          {t("Rules")}
          <Button icon={<PlusIcon />} onClick={() => openDialog()} neutral>
            {t("Add rule")}
          </Button>
        </Flex>
      </Heading>
      {rules.length ? (
        <List>
          {rules.map((rule, index) => (
            <ListItem
              key={rule.folderId ?? "*"}
              small
              title={
                rule.folderId === null
                  ? t("All other notes")
                  : (rule.folderName ?? rule.folderId)
              }
              subtitle={locationName(rule)}
              actions={
                <Flex gap={4}>
                  <Tooltip content={t("Edit")}>
                    <NudeButton
                      aria-label={t("Edit")}
                      onClick={() => openDialog(index)}
                    >
                      <EditIcon />
                    </NudeButton>
                  </Tooltip>
                  <Tooltip content={t("Remove")}>
                    <NudeButton
                      aria-label={t("Remove")}
                      onClick={() =>
                        save(rules.filter((_, i) => i !== index)).catch(
                          () => undefined
                        )
                      }
                    >
                      <TrashIcon />
                    </NudeButton>
                  </Tooltip>
                </Flex>
              }
            />
          ))}
        </List>
      ) : (
        <Text as="p" type="secondary">
          <Trans>
            Add a rule to choose where notes go. Notes that match no rule are
            not published.
          </Trans>
        </Text>
      )}
    </>
  );
});

export default observer(Granola);
