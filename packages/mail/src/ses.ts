/** Delivery through Amazon SES */
import { SendEmailCommand, SESv2Client } from "@aws-sdk/client-sesv2";
import { createTransport, type SendMailOptions } from "nodemailer";
import type { MailAdapter } from "./index.js";
import type SESTransport from "nodemailer/lib/ses-transport/index.js";

export type SesDeliveryConfig = {
  region: string;
  /** A configuration set to send through, whose settings replace the account's defaults for click and open tracking */
  configurationSetName?: string;
};

export function sesDelivery({ region, configurationSetName }: SesDeliveryConfig): MailAdapter {
  return () => {
    const transport = createTransport({ SES: { sesClient: new SESv2Client({ region }), SendEmailCommand } });
    if (configurationSetName) {
      // nodemailer merges `data.ses` into the SendEmailCommand, but doesn't type it on a plugin's message
      transport.use("compile", (mail, callback) => {
        const data = mail.data as SendMailOptions & SESTransport.MailOptions;
        data.ses = { ...data.ses, ConfigurationSetName: configurationSetName };
        callback();
      });
    }
    return transport;
  };
}
