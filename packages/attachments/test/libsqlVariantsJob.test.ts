import { describeVariantsJobContract } from "./variantsJobContract.js";
import { libsqlHarness } from "./libsqlHarness.js";

describeVariantsJobContract(libsqlHarness());
