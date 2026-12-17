import { actions } from "./actions";
import { auth } from "./auth";
import { common } from "./common";
import { institution } from "./institution";
import { library } from "./library";
import { master } from "./master";
import { papers } from "./papers";
import { primary } from "./primary";
import { results } from "./results";
import { shell } from "./shell";

/**
 * English source text is the key, so a string the catalog has not translated
 * yet is visible in review and a typed call site fails `tsc`.
 */
export const bn = {
  ...common,
  ...shell,
  ...auth,
  ...institution,
  ...library,
  ...papers,
  ...primary,
  ...results,
  ...master,
  ...actions,
};
