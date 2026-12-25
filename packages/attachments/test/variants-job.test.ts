import { afterAll } from "vitest";
import { pool } from "./db.js";
import { describeVariantsJobContract } from "./variantsJobContract.js";
import { pgHarness } from "./pgHarness.js";

afterAll(() => pool.end());
describeVariantsJobContract(pgHarness);
