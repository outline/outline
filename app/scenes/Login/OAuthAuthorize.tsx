import { useState, useRef, useEffect } from "react";
import { Trans, useTranslation } from "react-i18next";
import styled from "styled-components";
import Flex from "@shared/components/Flex";
import { s } from "@shared/styles";
import { getHostname, isLoopbackUri } from "@shared/utils/urls";
import { isAppRootDomain } from "~/utils/urls";
import type { ResourceAccessGrant } from "@shared/types";
import { OAuthClientValidation } from "@shared/validations";
import type OAuthClient from "~/models/oauth/OAuthClient";
import ButtonLarge from "~/components/ButtonLarge";
import ChangeLanguage from "~/components/ChangeLanguage";
import Heading from "~/components/Heading";
import LoadingIndicator from "~/components/LoadingIndicator";
import PageTitle from "~/components/PageTitle";
import Text from "~/components/Text";
import env from "~/env";
import useCurrentTeam from "~/hooks/useCurrentTeam";
import { useWorkspaceSessions } from "~/hooks/useWorkspaceSessions";
import useQuery from "~/hooks/useQuery";
import useRequest from "~/hooks/useRequest";
import { client } from "~/utils/ApiClient";
import {
  AuthorizationError,
  BadRequestError,
  NotFoundError,
  UnprocessableEntityError,
} from "~/utils/errors";
import isCloudHosted from "~/utils/isCloudHosted";
import { detectLanguage } from "~/utils/language";
import Login from "./Login";
import { OAuthScopeHelper } from "./OAuthScopeHelper";
import { Background } from "./components/Background";
import { Centered } from "./components/Centered";
import { ConnectHeader } from "./components/ConnectHeader";
import {
  isValidResourceAccess,
  ResourceAccessPicker,
} from "./components/ResourceAccessPicker";
import { TeamSwitcher } from "./components/TeamSwitcher";
import { Form } from "~/components/primitives/Form";

export default function OAuthAuthorize() {
  const { t } = useTranslation();
  const team = useCurrentTeam({ rejectOnEmpty: false });
  const sessions = useWorkspaceSessions();

  // We're self-hosted or on a team subdomain already, just show the authorize screen.
  if (team) {
    return <Authorize />;
  }

  // Cloud hosted and on root domain – show the workspace switcher.
  const hasRememberedWorkspaces = Object.keys(sessions).length > 0;
  if (isCloudHosted && hasRememberedWorkspaces && isAppRootDomain()) {
    return (
      <TeamSwitcher
        sessions={sessions}
        description={t(
          "Choose an {{ appName }} workspace or log in to continue connecting this app",
          { appName: env.APP_NAME }
        )}
      />
    );
  }

  return <Login />;
}

function inputScopes(scope?: string): string[] {
  const defaultScopes = ["read", "write"];

  // Some clients don't send the scope parameter if it's empty, so we default to "read write".
  if (!scope) {
    return defaultScopes;
  }

  // Handle invalid "claudeai" scope sent by Claude:
  // https://github.com/modelcontextprotocol/modelcontextprotocol/issues/653
  if (scope === "claudeai") {
    return defaultScopes;
  }

  return scope.split(" ").filter(Boolean);
}

/**
 * Returns the hostname of a client ID metadata document URL.
 *
 * @param clientId the OAuth client_id parameter.
 * @returns the punycode hostname, or undefined if the client does not use a metadata document.
 */
function metadataDocumentHost(clientId: string) {
  if (
    !clientId.startsWith(OAuthClientValidation.metadataDocumentClientIdPrefix)
  ) {
    return undefined;
  }

  return getHostname(clientId);
}

/**
 * Authorize component is responsible for handling the OAuth authorization process.
 * It retrieves the OAuth client information, displays the authorization request,
 * and allows the user to either authorize or cancel the request.
 */
function Authorize() {
  const team = useCurrentTeam({ rejectOnEmpty: false });
  const params = useQuery();
  const { t } = useTranslation();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isReady, setIsReady] = useState(false);
  const [resourceAccess, setResourceAccess] =
    useState<ResourceAccessGrant | null>(null);
  const timeoutRef = useRef<number | undefined>(undefined);
  const {
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: responseType,
    code_challenge: codeChallenge,
    code_challenge_method: rawCodeChallengeMethod,
    state,
    scope,
  } = Object.fromEntries(params);
  const codeChallengeMethod = rawCodeChallengeMethod?.trim();
  const [scopes] = useState(() => inputScopes(scope));
  const { error: clientError, data: response } = useRequest<{
    data: OAuthClient;
  }>(() => client.post("/oauthClients.info", { clientId, redirectUri }), true);

  const handleCancel = () => {
    if (redirectUri && !clientError) {
      const url = new URL(redirectUri);
      url.searchParams.set("error", "access_denied");
      if (state) {
        url.searchParams.set("state", state);
      }
      window.location.href = url.toString();
      return;
    }
    if (window.history.length) {
      window.history.back();
    } else {
      window.location.href = "/";
    }
  };

  const handleSubmit = () => {
    setIsSubmitting(true);
    timeoutRef.current = window.setTimeout(() => setIsSubmitting(false), 5000);
  };

  useEffect(() => {
    const readyTimeout = window.setTimeout(() => setIsReady(true), 1000);
    return () => {
      window.clearTimeout(readyTimeout);
      if (timeoutRef.current) {
        window.clearTimeout(timeoutRef.current);
      }
    };
  }, []);

  const missingParams = [
    !clientId && "client_id",
    !redirectUri && "redirect_uri",
    !responseType && "response_type",
    !state && "state",
  ].filter(Boolean);

  if (missingParams.length || clientError || !team) {
    return (
      <Background>
        <Centered>
          <StyledHeading>{t("An error occurred")}</StyledHeading>
          {clientError instanceof NotFoundError ? (
            <Text as="p" type="secondary">
              {t(
                "The OAuth client could not be found – please check the provided client ID"
              )}
              <Pre>{clientId}</Pre>
            </Text>
          ) : clientError instanceof BadRequestError ? (
            <Text as="p" type="secondary">
              {t(
                "The OAuth client could not be loaded – please check that the redirect URI is valid"
              )}
              <Pre>{redirectUri}</Pre>
            </Text>
          ) : clientError instanceof UnprocessableEntityError ? (
            <Text as="p" type="secondary">
              {t(
                "The OAuth client could not be loaded from its metadata document"
              )}
              <Pre>{clientError.message}</Pre>
            </Text>
          ) : clientError instanceof AuthorizationError ? (
            <Text as="p" type="secondary">
              {t(
                "The OAuth client could not be loaded – please check that your workspace subdomain is correct"
              )}
              <Pre>{clientError.message}</Pre>
            </Text>
          ) : (
            <Text as="p" type="secondary">
              {t("Required OAuth parameters are missing")}
              <Pre>
                {missingParams.map((param: string) => (
                  <span key={param}>
                    {param}
                    <br />
                  </span>
                ))}
              </Pre>
            </Text>
          )}
        </Centered>
      </Background>
    );
  }

  if (!response) {
    return <LoadingIndicator />;
  }

  const { name, developerName, developerUrl } = response.data;
  const clientHost = metadataDocumentHost(response.data.clientId);
  const isLoopback = isLoopbackUri(redirectUri);

  return (
    <Background>
      <ChangeLanguage locale={detectLanguage()} />
      <PageTitle title={t("Authorize")} />
      <ConsentContent gap={12}>
        <ConnectHeader team={team} oauthClient={response.data} />
        <StyledHeading>
          {t(`{{ appName }} wants to access {{ teamName }}`, {
            appName: name,
            teamName: team.name,
          })}
        </StyledHeading>
        {developerName && (
          <Text type="secondary" as="p" style={{ marginTop: -12 }}>
            <Trans
              defaults="By <em>{{ developerName }}</em>"
              values={{
                developerName,
              }}
              components={{
                em: developerUrl ? (
                  <Text
                    as="a"
                    type="secondary"
                    weight="bold"
                    href={developerUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                  />
                ) : (
                  <strong />
                ),
              }}
            />
          </Text>
        )}
        {clientHost && (
          <Text type="secondary" as="p" style={{ marginTop: -12 }}>
            <Trans
              defaults="App details from <em>{{ clientHost }}</em>"
              values={{ clientHost }}
              components={{ em: <strong /> }}
            />
          </Text>
        )}
        <Text type="secondary" as="p">
          {t(
            "{{ appName }} will be able to access your account and perform the following actions",
            {
              appName: name,
            }
          )}
          :
        </Text>
        <ul style={{ width: "100%", paddingLeft: "1em", marginTop: 0 }}>
          {OAuthScopeHelper.normalizeScopes(scopes, t, {
            isLimited: !!resourceAccess,
          }).map((item) => (
            <li key={item}>
              <Text type="secondary">{item}</Text>
            </li>
          ))}
        </ul>
        <ResourceAccessPicker
          value={resourceAccess}
          onChange={setResourceAccess}
        />
        <Text type="tertiary" as="p">
          {isLoopback && clientHost ? (
            <Trans
              defaults="You will be redirected to a local application that <em>{{ clientHost }}</em> cannot verify. Only continue if you started this connection."
              values={{ clientHost }}
              components={{ em: <strong /> }}
            />
          ) : isLoopback ? (
            <Trans>
              You will be redirected to a local application after authorizing.
            </Trans>
          ) : (
            <Trans
              defaults="You will be redirected to <em>{{ redirectUri }}</em> after authorizing. Make sure you trust this URL."
              values={{
                redirectUri,
              }}
              components={{
                em: <RedirectUri />,
              }}
            />
          )}
        </Text>
        <Form
          method="POST"
          action="/oauth/authorize"
          style={{ width: "100%" }}
          onSubmit={handleSubmit}
        >
          <input type="hidden" name="client_id" value={clientId ?? ""} />
          <input type="hidden" name="redirect_uri" value={redirectUri ?? ""} />
          <input
            type="hidden"
            name="response_type"
            value={responseType ?? ""}
          />
          <input type="hidden" name="state" value={state ?? ""} />
          <input type="hidden" name="scope" value={scopes.join(" ")} />
          {resourceAccess && (
            <input
              type="hidden"
              name="resource_access"
              value={JSON.stringify(resourceAccess)}
            />
          )}
          {codeChallenge && (
            <input type="hidden" name="code_challenge" value={codeChallenge} />
          )}
          {codeChallengeMethod && (
            <input
              type="hidden"
              name="code_challenge_method"
              value={codeChallengeMethod}
            />
          )}
          <Flex gap={8} justify="space-between">
            <Button type="button" onClick={handleCancel} neutral>
              {t("Cancel")}
            </Button>
            <Button
              type="submit"
              disabled={
                !isReady ||
                isSubmitting ||
                !isValidResourceAccess(resourceAccess)
              }
            >
              {t("Authorize")}
            </Button>
          </Flex>
        </Form>
      </ConsentContent>
    </Background>
  );
}

// The height follows the content, as the document list can exceed the viewport.
const ConsentContent = styled(Centered)`
  max-width: 420px;
  height: auto;
  min-height: 100%;
  padding: 48px 0;
`;

const Button = styled(ButtonLarge)`
  width: calc(50% - 4px);
`;

const StyledHeading = styled(Heading).attrs({
  as: "h2",
  centered: true,
})`
  margin-top: 0;
`;

// Only the URL may break mid-word, so long URLs wrap without splitting prose.
const RedirectUri = styled.strong`
  word-break: break-all;
`;

const Pre = styled.pre`
  background: ${s("backgroundSecondary")};
  padding: 16px;
  border-radius: 4px;
  font-size: 12px;
  white-space: pre-wrap;
`;
