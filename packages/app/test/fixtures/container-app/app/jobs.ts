import { createJobQueue } from "@ballast-js/jobs";
import pg from "pg";

export const jobs = createJobQueue({ context: () => ({}) });

const greet = jobs.defineJob({
  name: "greet",
  handler: async ({ name }: { name: string }) => {
  const client = new pg.Client({ connectionString: process.env["DATABASE_URL"] });
  await client.connect();
  try {
    await client.query("insert into greetings (name) values ($1)", [name]);
  } finally {
    await client.end();
  }
  },
});

// Queues another job from inside the worker
jobs.defineJob({ name: "relay", handler: (payload: { name: string }) => greet.perform(payload) });
