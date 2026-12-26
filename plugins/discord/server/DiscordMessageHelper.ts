import type {
  APIActionRowComponent,
  APIComponentInMessageActionRow,
  APIEmbed,
  RESTPostAPIWebhookWithTokenJSONBody,
} from "discord-api-types/v10";
import { ChatMessageHelper } from "@server/chat/ChatMessageHelper";
import type {
  ChatAction,
  ChatCard,
  ChatMarkdown,
  ChatMessage,
} from "@server/chat/types";

/** Limits of the Discord message format. */
const limits = {
  content: 2000,
  embeds: 10,
  embedTitle: 256,
  embedDescription: 4096,
  embedFooter: 2048,
  embedsTotal: 6000,
  buttonLabel: 80,
  buttons: 5,
  selectPlaceholder: 150,
  selectOption: 100,
};

/** Values of the Discord enums used here, which are not available at runtime. */
const ComponentType = { ActionRow: 1, Button: 2, StringSelect: 3 } as const;
const ButtonStyle = { Primary: 1 } as const;
const MessageFlags = { Ephemeral: 64 } as const;

/** The chat actions, which are also the custom IDs of Discord components. */
const actionIds: ChatAction["id"][] = ["postDocument", "postAnswer"];

/** A message payload for interaction responses and webhooks. */
export type DiscordMessagePayload = RESTPostAPIWebhookWithTokenJSONBody & {
  flags?: number;
};

/**
 * Converts neutral chat messages to Discord message payloads.
 */
export class DiscordMessageHelper {
  /**
   * Returns the chat action and value of a component interaction.
   *
   * @param customId the custom ID of the component.
   * @param values the selected values, for select menus.
   * @returns the chat action and value, if known.
   */
  public static actionFromComponent(
    customId: string,
    values?: string[]
  ): { action: ChatAction["id"]; value: string } | undefined {
    const separator = customId.indexOf(":");
    const id = separator === -1 ? customId : customId.slice(0, separator);
    const value =
      separator === -1 ? values?.[0] : customId.slice(separator + 1);
    const action = actionIds.find((actionId) => actionId === id);

    if (!action || !value) {
      return undefined;
    }
    return { action, value };
  }

  /**
   * Converts a message to a Discord message payload. Mentions never notify,
   * because the text can come from documents.
   *
   * @param message the message.
   * @param options set components to false where the platform does not allow them.
   * @returns the Discord payload.
   */
  public static toPayload(
    message: ChatMessage,
    { components = true }: { components?: boolean } = {}
  ): DiscordMessagePayload {
    const content = [
      message.context
        ? `-# ${ChatMessageHelper.escape(message.context)}`
        : undefined,
      message.text || undefined,
    ]
      .filter(Boolean)
      .join("\n");
    const cards = message.cards.slice(0, limits.embeds);

    return {
      content: this.truncate(content, limits.content),
      embeds: cards.length ? this.toEmbeds(cards) : undefined,
      components: components ? this.toComponents(message, cards) : undefined,
      flags:
        message.visibility === "ephemeral" ? MessageFlags.Ephemeral : undefined,
      allowed_mentions: { parse: [] },
    };
  }

  /**
   * Shortens Markdown to a maximum length. The cut never leaves a broken link
   * or a trailing escape character.
   *
   * @param markdown the Markdown.
   * @param limit the maximum length.
   * @returns the Markdown, shortened with an ellipsis if needed.
   */
  public static truncate(markdown: ChatMarkdown, limit: number): ChatMarkdown {
    if (markdown.length <= limit) {
      return markdown;
    }

    let end = limit - 1;
    const linkStart = markdown.lastIndexOf("[", end - 1);
    if (linkStart !== -1 && markdown.lastIndexOf(")", end - 1) < linkStart) {
      end = linkStart;
    }

    let text = markdown.slice(0, end);
    const trailingEscapes = text.length - text.replace(/\\+$/, "").length;
    if (trailingEscapes % 2 === 1) {
      text = text.slice(0, -1);
    }
    return `${text.trimEnd()}…`;
  }

  private static toEmbeds(cards: ChatCard[]): APIEmbed[] {
    const fixedLength = cards.reduce(
      (total, card) =>
        total +
        Math.min(card.title.length, limits.embedTitle) +
        Math.min(card.footer?.length ?? 0, limits.embedFooter),
      0
    );
    const descriptionLimit = Math.min(
      limits.embedDescription,
      Math.floor(Math.max(limits.embedsTotal - fixedLength, 0) / cards.length)
    );

    return cards.map((card) => ({
      title: this.truncate(card.title, limits.embedTitle),
      url: card.url,
      description:
        card.text && descriptionLimit > 1
          ? this.truncate(card.text, descriptionLimit)
          : undefined,
      color: this.toColor(card.color),
      footer: card.footer
        ? { text: this.truncate(card.footer, limits.embedFooter) }
        : undefined,
      timestamp: card.timestamp?.toISOString(),
    }));
  }

  /**
   * Discord embeds cannot hold components, so the card actions become one
   * select menu per action, and the message actions become buttons.
   */
  private static toComponents(
    message: ChatMessage,
    cards: ChatCard[]
  ): APIActionRowComponent<APIComponentInMessageActionRow>[] | undefined {
    const rows: APIActionRowComponent<APIComponentInMessageActionRow>[] = [];

    for (const id of actionIds) {
      const options = cards.flatMap((card) =>
        (card.actions ?? [])
          .filter((action) => action.id === id)
          .map((action) => ({ card, action }))
      );
      if (!options.length) {
        continue;
      }

      rows.push({
        type: ComponentType.ActionRow,
        components: [
          {
            type: ComponentType.StringSelect,
            custom_id: id,
            placeholder: this.truncate(
              options[0].action.label,
              limits.selectPlaceholder
            ),
            options: options.map(({ card, action }) => ({
              label: this.truncate(card.title, limits.selectOption),
              description: card.footer
                ? this.truncate(card.footer, limits.selectOption)
                : undefined,
              value: action.value,
            })),
          },
        ],
      });
    }

    if (message.actions?.length) {
      rows.push({
        type: ComponentType.ActionRow,
        components: message.actions.slice(0, limits.buttons).map((action) => ({
          type: ComponentType.Button,
          style: ButtonStyle.Primary,
          label: this.truncate(action.label, limits.buttonLabel),
          custom_id: `${action.id}:${action.value}`,
        })),
      });
    }

    return rows.length ? rows : undefined;
  }

  private static toColor(color?: string) {
    const match = color?.match(/^#?([0-9a-f]{6})$/i);
    return match ? parseInt(match[1], 16) : undefined;
  }
}
