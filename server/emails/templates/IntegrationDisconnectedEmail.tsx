import * as React from "react";
import type { ChatIntegrationService } from "@shared/types";
import { ChatUtils } from "@shared/utils/ChatUtils";
import { Collection } from "@server/models";
import type { EmailProps } from "./BaseEmail";
import BaseEmail, { EmailMessageCategory } from "./BaseEmail";
import Body from "./components/Body";
import Button from "./components/Button";
import EmailTemplate from "./components/EmailLayout";
import EmptySpace from "./components/EmptySpace";
import Footer from "./components/Footer";
import Header from "./components/Header";
import Heading from "./components/Heading";

type InputProps = EmailProps & {
  collectionId: string;
  teamUrl: string;
  /** The chat platform of the integration. */
  service: ChatIntegrationService;
  /** The display name of the chat platform. */
  serviceName: string;
};

type BeforeSend = {
  collection: Collection;
};

type Props = InputProps & BeforeSend;

/**
 * Email sent to the user that connected a collection to a chat channel, when
 * the channel can no longer receive messages.
 */
export default class IntegrationDisconnectedEmail extends BaseEmail<
  InputProps,
  BeforeSend
> {
  protected get category() {
    return EmailMessageCategory.Notification;
  }

  protected async beforeSend({ collectionId }: InputProps) {
    const collection = await Collection.findByPk(collectionId);
    return collection ? { collection } : false;
  }

  protected subject({ serviceName }: Props) {
    return this.t("{{ serviceName }} channel disconnected", { serviceName });
  }

  protected preview({ serviceName, collection }: Props) {
    return this.t(
      "Updates to {{ collectionName }} are no longer posted to {{ serviceName }}",
      { collectionName: collection.name, serviceName }
    );
  }

  protected renderAsText(props: Props): string {
    return `
${this.message(props)}

${this.t("Integration settings")}: ${this.settingsUrl(props)}
`;
  }

  protected render(props: Props) {
    return (
      <EmailTemplate previewText={this.preview(props)}>
        <Header />

        <Body>
          <Heading>{this.subject(props)}</Heading>
          <p>{this.message(props)}</p>
          <EmptySpace height={10} />
          <p>
            <Button href={this.settingsUrl(props)}>
              {this.t("Integration settings")}
            </Button>
          </p>
        </Body>

        <Footer />
      </EmailTemplate>
    );
  }

  private settingsUrl({ teamUrl, service }: Props) {
    return `${teamUrl}${ChatUtils.settingsPath(service)}`;
  }

  private message({ serviceName, collection }: Props) {
    return this.t(
      "Updates to the {{ collectionName }} collection can no longer be posted to {{ serviceName }}, because the channel was archived or the connection was removed in {{ serviceName }}. You can connect the collection to a channel again in settings.",
      { collectionName: collection.name, serviceName }
    );
  }
}
