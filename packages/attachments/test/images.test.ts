import { afterAll } from "vitest";
import { pool } from "./db.js";
import { describeImageVariantsContract } from "./imagesContract.js";
import { pgHarness } from "./pgHarness.js";

afterAll(() => pool.end());
describeImageVariantsContract(pgHarness);
