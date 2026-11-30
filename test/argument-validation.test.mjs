// libavoid가 assert로 module을 abort시키거나 조용히 틀리게 동작하는 인자를
// JS에서 거부하는지 확인한다.
import { describe, expect } from "vitest";
import { BUILDS, bindingTest } from "./helpers.mjs";

describe.each(BUILDS)("$name build: Router flags", (build) => {
  const it = bindingTest(build);

  it.for([0, 4, 8, -1, 1.5, NaN, undefined, "2"])("flags %s는 거부한다", (flags, { Avoid }) => {
    expect(() => new Avoid.Router(flags)).toThrow(RangeError);
    expect(() => new Avoid.Router(flags)).toThrow(/Router: flags must be an integer from 1 to 3/);
  });

  it.for([1, 2, 3])("flags %s로 만들 수 있다", (flags, { Avoid }) => {
    const router = new Avoid.Router(flags);
    expect(router).toBeInstanceOf(Avoid.Router);
    router.delete();
  });
});
