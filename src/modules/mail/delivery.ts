import { createHmac } from "node:crypto";

import { type DeliveryCategory } from "./types.js";
export type { DeliveryCategory } from "./types.js";

/**
 * Convert a trusted bounce to a delivery category after the adapter has verified its
 * source and original attempt. Keep raw SMTP replies and recipient addresses on the site.
 */
export function deliveryBounce(status: string): {
  delivery_status: string;
  delivery_category: DeliveryCategory;
} {
  if (typeof status !== "string" || !/^[45]\.[0-7]\.[0-9]{1,3}$/.test(status)) {
    throw new TypeError("mail_bounce_code");
  }
  let category: DeliveryCategory;
  if (status === "5.1.1") {
    category = "invalid_recipient";
  } else if (status === "4.2.2" || status === "5.2.2") {
    category = "mailbox_full";
  } else if (status[2] === "7") {
    category = "policy";
  } else if (status[2] === "4") {
    category = "routing";
  } else {
    category = status[0] === "4" ? "temporary" : "other_bounce";
  }
  return { delivery_status: status, delivery_category: category };
}

/**
 * Derive a pair of stable references for the sender and template used by
 * one dispatch. Attach them together to email.sent. The service can group
 * delivery outcomes without receiving the original routing identifiers.
 */
export function deliveryReferences(
  secret: string,
  project: string,
  sender: string,
  template: string,
): {
  sender_ref: string;
  template_ref: string;
} {
  if (typeof secret !== "string" || Buffer.byteLength(secret) < 32) {
    throw new TypeError("mail_secret");
  }
  for (const value of [project, sender, template]) {
    if (
      typeof value !== "string" ||
      !value ||
      value.includes("\0") ||
      Buffer.byteLength(value) > 256
    ) {
      throw new TypeError("mail_route");
    }
  }
  const context = "shield.delivery.v1\0" + project + "\0";

  /**
   * Include the field name and project in the input so a template and
   * a sender with the same local identifier produce distinct references.
   * The event format retains 32 lowercase hexadecimal characters per tag.
   */
  const tag = (key: string, value: string): string =>
    createHmac("sha256", secret)
      .update(context + key + "\0" + value)
      .digest("hex")
      .slice(0, 32);
  return {
    sender_ref: "sr_" + tag("sender", sender),
    template_ref: "tpl_" + tag("template", template),
  };
}

/**
 * Validate the relationship between a detailed cause and its delivery category. Reject
 * unsupported combinations before the event enters the queue.
 */
export function validDelivery(event: Record<string, unknown>): boolean {
  const { sender_ref, template_ref, type, delivery_status, delivery_category } = event;
  if (sender_ref !== undefined || template_ref !== undefined) {
    if (
      type !== "email.sent" ||
      typeof sender_ref !== "string" ||
      typeof template_ref !== "string" ||
      !/^sr_[a-f0-9]{32}$/.test(sender_ref) ||
      !/^tpl_[a-f0-9]{32}$/.test(template_ref)
    ) {
      return false;
    }
  }
  if (type !== "email.bounced") {
    return delivery_status === undefined && delivery_category === undefined;
  }
  if (delivery_status === undefined) {
    return (
      typeof delivery_category === "string" &&
      ["spf", "dkim", "dmarc", "reputation", "policy", "routing", "other_bounce"].includes(
        delivery_category,
      )
    );
  }
  if (typeof delivery_status !== "string") return false;
  let expected: DeliveryCategory;
  try {
    expected = deliveryBounce(delivery_status).delivery_category;
  } catch {
    return false;
  }
  return delivery_category === undefined || delivery_category === expected;
}
