/** Sending React Email templates */
import { render } from "@react-email/render";
import type { SendMailOptions, Transporter } from "nodemailer";
import type { ReactElement } from "react";

/** The HTML and plain text of a template */
export async function renderEmail(element: ReactElement): Promise<{ html: string; text: string }> {
  const [html, text] = await Promise.all([render(element), render(element, { plainText: true })]);
  return { html, text };
}

export type SendTemplatedMailOptions = Pick<SendMailOptions, "to" | "cc" | "replyTo"> & {
  // Only `sendMail`, so a fake in a test fits
  transport: Pick<Transporter, "sendMail">;
  from: NonNullable<SendMailOptions["from"]>;
  subject: string;
  element: ReactElement;
};

export async function sendTemplatedMail({ transport, element, ...message }: SendTemplatedMailOptions): Promise<void> {
  await transport.sendMail({ ...message, ...(await renderEmail(element)) });
}
