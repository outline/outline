import { observer } from "mobx-react";
import { PlusIcon } from "outline-icons";
import * as React from "react";
import { useTranslation, Trans } from "react-i18next";
import { IntegrationService } from "@shared/types";
import { ConnectedButton } from "~/scenes/Settings/components/ConnectedButton";
import { IntegrationScene } from "~/scenes/Settings/components/IntegrationScene";
import { AvatarSize } from "~/components/Avatar";
import Flex from "~/components/Flex";
import Heading from "~/components/Heading";
import List from "~/components/List";
import ListItem from "~/components/List/Item";
import Notice from "~/components/Notice";
import PlaceholderText from "~/components/PlaceholderText";
import TeamLogo from "~/components/TeamLogo";
import Text from "~/components/Text";
import Time from "~/components/Time";
import env from "~/env";
import useQuery from "~/hooks/useQuery";
import useStores from "~/hooks/useStores";
import AsanaIcon from "./Icon";
import { AsanaConnectButton } from "./components/AsanaButton";

function Asana() {
  const { integrations } = useStores();
  const { t } = useTranslation();
  const asanaIntegrations = integrations.filterByService(
    IntegrationService.Asana
  );
  const query = useQuery();
  const error = query.get("error");
  const appName = env.APP_NAME;

  React.useEffect(() => {
    void integrations.fetchAll.ifNeeded({
      service: IntegrationService.Asana,
      withRelations: true,
    });
  }, [integrations]);

  return (
    <IntegrationScene title="Asana" icon={<AsanaIcon />}>
      <Heading>Asana</Heading>

      {error === "access_denied" && (
        <Notice>
          <Trans>
            Whoops, you need to accept the permissions in Asana to connect{" "}
            {{ appName }} to your workspace. Try again?
          </Trans>
        </Notice>
      )}
      {error === "unauthenticated" && (
        <Notice>
          <Trans>
            Something went wrong while authenticating your request. Please try
            logging in again.
          </Trans>
        </Notice>
      )}
      {error === "unknown" && (
        <Notice>
          <Trans>
            Something went wrong while processing your request. Please try
            again.
          </Trans>
        </Notice>
      )}
      {env.ASANA_CLIENT_ID ? (
        <>
          <Text as="p">
            <Trans>
              Enable previews of Asana tasks and projects in documents by
              connecting an Asana account to {{ appName }}. Everyone in your
              workspace can preview what the connected account has access to.
            </Trans>
          </Text>
          {asanaIntegrations.length ? (
            <>
              <Heading as="h2">
                <Flex justify="space-between" auto>
                  {t("Connected")}
                  <AsanaConnectButton icon={<PlusIcon />} />
                </Flex>
              </Heading>
              <List>
                {asanaIntegrations.map((integration) => {
                  const asana = integration.settings?.asana;
                  const workspaceNames = asana?.workspaces
                    .map((workspace) => workspace.name)
                    .join(", ");
                  const integrationCreatedBy = integration.user
                    ? integration.user.name
                    : undefined;

                  return (
                    <ListItem
                      key={integration.id}
                      small
                      title={workspaceNames}
                      subtitle={
                        integrationCreatedBy ? (
                          <>
                            {asana?.user.name} &middot;{" "}
                            <Trans>Enabled by {{ integrationCreatedBy }}</Trans>{" "}
                            &middot;{" "}
                            <Time
                              dateTime={integration.createdAt}
                              relative={false}
                              format={{ en_US: "MMMM d, y" }}
                            />
                          </>
                        ) : (
                          <PlaceholderText />
                        )
                      }
                      image={
                        <TeamLogo
                          model={{
                            id: integration.id,
                            name: workspaceNames,
                            avatarUrl: null,
                          }}
                          size={AvatarSize.Large}
                        />
                      }
                      actions={
                        <ConnectedButton
                          onClick={integration.delete}
                          confirmationMessage={t(
                            "Disconnecting will prevent previewing Asana links from this account in documents. Are you sure?"
                          )}
                        />
                      }
                    />
                  );
                })}
              </List>
            </>
          ) : (
            <p>
              <AsanaConnectButton icon={<AsanaIcon />} />
            </p>
          )}
        </>
      ) : (
        <Notice>
          <Trans>
            The Asana integration is currently disabled. Please set the
            associated environment variables and restart the server to enable
            the integration.
          </Trans>
        </Notice>
      )}
    </IntegrationScene>
  );
}

export default observer(Asana);
