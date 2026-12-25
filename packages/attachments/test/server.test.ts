import { afterAll } from "vitest";
import { pool } from "./db.js";
import { describeAttachmentsContract } from "./serverContract.js";
import { pgHarness } from "./pgHarness.js";

afterAll(() => pool.end());
describeAttachmentsContract(pgHarness);
