import * as React from "react";
import { CollectionPermission, NotificationEventType } from "@shared/types";
import { Collection, GroupMembership, UserMembership } from "@server/models";
import NotificationSettingsHelper from "@server/models/helpers/NotificationSettingsHelper";
import type { EmailProps } from "./BaseEmail";
import BaseEmail, { EmailMessageCategory } from "./BaseEmail";
import Body from "./components/Body";
import Button from "./components/Button";
import EmailTemplate from "./components/EmailLayout";
import Footer from "./components/Footer";
import Header from "./components/Header";
import Heading from "./components/Heading";

type InputProps = EmailProps & {
  userId: string;
  collectionId: string;
  membershipId?: string;
  actorName: string;
  teamUrl: string;
};

type BeforeSend = {
  collection: Collection;
  membership: UserMembership | GroupMembership;
};

type Props = InputProps & BeforeSend;

/**
 * Email sent to a user when someone adds them to a collection.
 */
export default class CollectionSharedEmail extends BaseEmail<
  InputProps,
  BeforeSend
> {
  protected get category() {
    return EmailMessageCategory.Notification;
  }

  protected async beforeSend({
    userId,
    collectionId,
    membershipId,
  }: InputProps) {
    const collection = await Collection.findByPk(collectionId);
    if (!collection) {
      return false;
    }

    // Older notifications have no membershipId.
    const membership = membershipId
      ? ((await UserMembership.findByPk(membershipId)) ??
        (await GroupMembership.findByPk(membershipId)))
      : await UserMembership.findOne({
          where: {
            collectionId,
            userId,
          },
        });
    if (!membership) {
      return false;
    }

    return { collection, membership };
  }

  protected unsubscribeUrl({ userId }: InputProps) {
    return NotificationSettingsHelper.unsubscribeUrl(
      userId,
      NotificationEventType.AddUserToCollection
    );
  }

  protected subject({ actorName, collection }: Props) {
    return this.t(
      "{{ actorName }} invited you to the “{{ collectionName }}” collection",
      { actorName, collectionName: collection.name }
    );
  }

  protected preview({ actorName }: Props): string {
    return this.t("{{ actorName }} invited you to a collection", { actorName });
  }

  protected fromName({ actorName }: Props) {
    return actorName;
  }

  protected renderAsText({ actorName, teamUrl, collection }: Props): string {
    return `
${this.t("{{ actorName }} invited you to the “{{ collectionName }}” collection.", { actorName, collectionName: collection.name })}

${this.t("View Collection")}: ${teamUrl}${collection.path}
`;
  }

  protected render(props: Props) {
    const { collection, membership, actorName, teamUrl } = props;
    const collectionUrl = `${teamUrl}${collection.path}?ref=notification-email`;

    const permission =
      membership.permission === CollectionPermission.ReadWrite
        ? this.t("view and edit")
        : membership.permission === CollectionPermission.Admin
          ? this.t("manage")
          : this.t("view");

    return (
      <EmailTemplate
        previewText={this.preview(props)}
        goToAction={{
          url: collectionUrl,
          name: this.t("View Collection"),
        }}
      >
        <Header />

        <Body>
          <Heading>{collection.name}</Heading>
          <p>
            {this.t(
              "{{ actorName }} invited you to {{ permission }} documents in the",
              { actorName, permission }
            )}{" "}
            <a href={collectionUrl}>{collection.name}</a> {this.t("collection")}
            .
          </p>
          <p>
            <Button href={collectionUrl}>{this.t("View Collection")}</Button>
          </p>
        </Body>

        <Footer
          unsubscribeUrl={this.unsubscribeUrl(props)}
          unsubscribeText={this.t("Unsubscribe from these emails")}
        />
      </EmailTemplate>
    );
  }
}
