import { createTransport, type Transporter } from "nodemailer";
import { createElement } from "react";
import { beforeEach, describe, expect, test, vi } from "vitest";
import { createMailTransport, testAdapter } from "../src/index";
import { sendTemplatedMail } from "../src/react-email";
import { sesDelivery } from "../src/ses";

const send = vi.fn(async (_command: { input: Record<string, unknown> }) => ({ MessageId: "abc" }));

vi.mock("@aws-sdk/client-sesv2", () => ({
  SESv2Client: class {
    send = send;
  },
  SendEmailCommand: class {
    constructor(public input: Record<string, unknown>) {}
  },
}));

const message = { from: "a@example.com", to: "b@example.com", subject: "Hi", text: "Hello" };
const captured = () => createTransport({ jsonTransport: true });
const sent = async (transport: Transporter, mail: object) => {
  const info = await transport.sendMail({ ...message, ...mail });
  return JSON.parse(String("message" in info ? info.message : undefined));
};

beforeEach(() => send.mockClear());

describe("createMailTransport", () => {
  test("uses the delivery when there's no SMTP URL", async () => {
    expect((await sent(createMailTransport({ delivery: captured }), {})).subject).toBe("Hi");
  });

  test("an SMTP URL wins over the delivery", () => {
    const delivery = vi.fn(captured);
    createMailTransport({ smtpUrl: "smtp://localhost:1025", delivery });
    expect(delivery).not.toHaveBeenCalled();
  });

  test("fails with neither", () => {
    expect(() => createMailTransport({})).toThrow("nowhere to go");
  });

  test("redirects every recipient to the override, naming them in the subject", async () => {
    const transport = createMailTransport({ delivery: captured, overrideRecipient: "catch@example.com" });
    const mail = await sent(transport, {
      to: [{ name: "B", address: "b@example.com" }, "c@example.com"],
      cc: "d@example.com",
      bcc: "e@example.com",
    });
    expect(mail.to).toEqual([{ address: "catch@example.com", name: "" }]);
    expect(mail.subject).toBe("[to: b@example.com, c@example.com] Hi");
    expect(mail.cc).toBeUndefined();
    expect(mail.bcc).toBeUndefined();
  });
});

describe("testAdapter", () => {
  test("keeps what was sent, in order, and sends nothing", async () => {
    const adapter = testAdapter();
    const transport = createMailTransport({ delivery: adapter });
    await transport.sendMail(message);
    await transport.sendMail({ ...message, subject: "Again" });
    expect(adapter.sent.map((mail) => mail.subject)).toEqual(["Hi", "Again"]);
    expect(adapter.sent[0]).toMatchObject({ to: "b@example.com", text: "Hello" });
  });

  test("shows the override recipient, as the message would have left", async () => {
    const adapter = testAdapter();
    await createMailTransport({ delivery: adapter, overrideRecipient: "catch@example.com" }).sendMail(message);
    expect(adapter.sent[0]).toMatchObject({ to: "catch@example.com", subject: "[to: b@example.com] Hi" });
  });
});

describe("sesDelivery", () => {
  test.each([["transactional"], [undefined]])("sends with configuration set %s", async (configurationSetName) => {
    const delivery = sesDelivery({ region: "us-west-2", configurationSetName });
    await createMailTransport({ delivery }).sendMail(message);
    expect(send.mock.calls[0]?.[0].input.ConfigurationSetName).toBe(configurationSetName);
  });
});

test("sendTemplatedMail sends the template as HTML and text", async () => {
  const sendMail = vi.fn();
  const element = createElement("p", null, "Welcome");
  await sendTemplatedMail({ transport: { sendMail }, from: "a@example.com", to: "b@example.com", subject: "Hi", element });
  expect(sendMail.mock.calls[0]?.[0]).toMatchObject({ subject: "Hi", text: "Welcome" });
  expect(sendMail.mock.calls[0]?.[0].html).toContain("<p>Welcome</p>");
});
