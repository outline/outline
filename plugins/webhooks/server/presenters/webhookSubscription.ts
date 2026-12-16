import type { WebhookSubscription } from "@server/models";
import presentUser from "@server/presenters/user";

/**
 * Presents a webhook subscription.
 *
 * @param webhook the webhook subscription to present.
 * @param options.includeSecret whether to include the signing secret.
 * @returns the presented webhook subscription.
 */
export default function presentWebhookSubscription(
  webhook: WebhookSubscription,
  { includeSecret = false }: { includeSecret?: boolean } = {}
) {
  return {
    id: webhook.id,
    name: webhook.name,
    url: webhook.url,
    ...(includeSecret && { secret: webhook.secret }),
    events: webhook.events,
    enabled: webhook.enabled,
    createdBy: webhook.createdBy ? presentUser(webhook.createdBy) : undefined,
    createdById: webhook.createdById,
    createdAt: webhook.createdAt,
    updatedAt: webhook.updatedAt,
  };
}
