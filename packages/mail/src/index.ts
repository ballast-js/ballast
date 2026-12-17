import { createTransport, type SendMailOptions, type SentMessageInfo, type Transporter } from "nodemailer";

/** How mail leaves when there's no SMTP server: a function that makes the nodemailer transport. `sesDelivery()` from `@ballast-js/mail/ses` is one. */
export type MailAdapter = () => Transporter;

export type TestMailAdapter = MailAdapter & {
  /** Every message sent so far, in order, as it would have left (after any `overrideRecipient`) */
  sent: SendMailOptions[];
};

/** Keeps messages for a test to look at, sending nothing */
export function testAdapter(): TestMailAdapter {
  const sent: SendMailOptions[] = [];
  const transport = createTransport<SentMessageInfo>({
    name: "ballast-test",
    version: "1",
    send: (mail, callback) => {
      sent.push(mail.data);
      callback(null, {
        messageId: `test-${sent.length}`,
        envelope: { from: false, to: [] },
        accepted: [],
        rejected: [],
        pending: [],
        response: "kept by testAdapter",
      });
    },
  });
  return Object.assign(() => transport, { sent });
}

export type MailTransportConfig = {
  /** An SMTP server, which wins over `delivery`. Local development points it at a catcher such as Mailpit. */
  smtpUrl?: string;
  /** How to send when there's no `smtpUrl`, such as `sesDelivery()` from `@ballast-js/mail/ses` */
  delivery?: MailAdapter;
  /** Send every message here instead, with the intended recipients in the subject. For staging. */
  overrideRecipient?: string;
};

type Recipient = NonNullable<SendMailOptions["to"]>;

function formatRecipient(recipient: Recipient): string {
  if (typeof recipient === "string") return recipient;
  if (Array.isArray(recipient)) return recipient.map(formatRecipient).join(", ");
  if (recipient.address) return recipient.address;
  if (recipient.group) return recipient.group.map(formatRecipient).join(", ");
  return recipient.name ?? "(unknown recipient)";
}

/** A nodemailer transport built from plain values, so the app decides where they come from */
export function createMailTransport({ smtpUrl, delivery, overrideRecipient }: MailTransportConfig): Transporter {
  const transport = smtpUrl ? createTransport({ url: smtpUrl }) : delivery?.();
  if (!transport) throw new Error("Mail has nowhere to go: give an smtpUrl or a delivery");

  if (overrideRecipient) {
    transport.use("compile", (mail, callback) => {
      const to = mail.data.to ? formatRecipient(mail.data.to) : "(no recipient)";
      mail.data.subject = `[to: ${to}] ${mail.data.subject ?? ""}`;
      mail.data.to = overrideRecipient;
      delete mail.data.cc;
      delete mail.data.bcc;
      callback();
    });
  }
  return transport;
}
