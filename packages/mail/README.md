# @ballast-js/mail

A [nodemailer](https://nodemailer.com) transport for an app's mail: an SMTP catcher locally, Amazon SES when deployed,
and a catch-all recipient for staging.

```ts
import { createMailTransport } from "@ballast-js/mail";
import { sesDelivery } from "@ballast-js/mail/ses";

export const mailTransport = createMailTransport({
  smtpUrl: env.SMTP_URL,
  delivery: sesDelivery({ region: env.AWS_REGION, configurationSetName: env.SES_CONFIGURATION_SET_NAME }),
  overrideRecipient: env.EMAIL_OVERRIDE_RECIPIENT,
});
```

- `smtpUrl` wins over `delivery`. Set it locally to keep mail on your machine. With neither, creating the transport
  fails.
- `overrideRecipient` sends every message to that address, drops CC and BCC, and puts the intended `to` in the subject.
- `delivery` is a `MailAdapter`: any function returning a nodemailer transport. `sesDelivery` is the one provided; it needs
  `@aws-sdk/client-sesv2`, which an app that only uses SMTP can leave out.

Sending mail on SES also needs `ses:SendEmail` permission on whatever runs this. In a
[Ballast app](../app/README.md), the `sesMail()` plugin gives it to every function:

```ts
// ballast.config.ts
import { sesMail } from "@ballast-js/mail/plugin";

export default defineBallast({ manifest, plugins: [sesMail()] });
```

## React Email

```ts
import { sendTemplatedMail } from "@ballast-js/mail/react-email";

await sendTemplatedMail({ transport: mailTransport, from: "App <noreply@example.com>", to, subject, element: <Welcome /> });
```

Needs `@react-email/render` and `react`. `renderEmail(element)` returns the HTML and plain text on their own.

## Testing

`testAdapter()` is a `delivery` that sends nothing and keeps each message in `.sent`:

```ts
const mail = testAdapter();
const transport = createMailTransport({ delivery: mail });
// ...run the code that sends...
expect(mail.sent[0]).toMatchObject({ to: "member@example.com" });
```
