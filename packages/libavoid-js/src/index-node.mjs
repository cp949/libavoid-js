import { createAvoidLibFn, createAvoidLibObj } from "./common.js";
import initAvoid from "./generated/libavoid.mjs";

export const AvoidLib = createAvoidLibObj(initAvoid);
export const createAvoidLib = createAvoidLibFn(initAvoid);
