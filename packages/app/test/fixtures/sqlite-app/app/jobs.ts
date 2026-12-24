import { createClient } from "@libsql/client";
import { createJobQueue } from "@ballast-js/jobs";

export const jobs = createJobQueue({ context: () => ({}) });

jobs.defineJob({
  name: "greet",
  handler: async ({ name }: { name: string }) => {
    const client = createClient({ url: process.env["DATABASE_URL"]! });
    try {
      await client.execute({ sql: "insert into greetings (name) values (?)", args: [name] });
    } finally {
      client.close();
    }
  },
});
