import { describeImageVariantsContract } from "./imagesContract.js";
import { libsqlHarness } from "./libsqlHarness.js";

describeImageVariantsContract(libsqlHarness());
