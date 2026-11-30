import { describe, expect, expectTypeOf, it, vi } from "vitest";
import { err, foldM, mapM, ok, type Result } from "./result.ts";

const succeeded: Result<number, "boom"> = ok(2);
const failed: Result<number, "boom"> = err("boom");

describe("ok", () => {
	it("wraps the value", () => {
		expect(ok(5)).toEqual({ kind: "ok", value: 5 });
		expectTypeOf(ok(5)).toEqualTypeOf<Result<number, never>>();
	});

	it("is assignable to a result with any error type", () => {
		expectTypeOf(ok(5)).toExtend<Result<number, string>>();
	});
});

describe("err", () => {
	it("wraps the error", () => {
		expect(err(Error("test"))).toEqual({ kind: "error", error: Error("test") });
		expectTypeOf(err(Error("test"))).toEqualTypeOf<Result<never, Error>>();
	});

	it("keeps string literal error types", () => {
		expectTypeOf(err("boom")).toEqualTypeOf<Result<never, "boom">>();
	});
});

describe("narrowing", () => {
	it("exposes value only after isOk", () => {
		// @ts-expect-error value is not available on the error variant
		succeeded.value;

		if (succeeded.isOk()) {
			expectTypeOf(succeeded.value).toEqualTypeOf<number>();
		} else {
			expectTypeOf(succeeded.error).toEqualTypeOf<"boom">();
		}
	});

	it("is readonly", () => {
		const mutate = (r: Result<number, never>) => {
			if (r.isOk()) {
				// @ts-expect-error value is readonly
				r.value = 3;
			}
		};
		expectTypeOf(mutate).toBeFunction();
	});
});

describe("map", () => {
	it("transforms the success value", () => {
		expect(ok(2).map((x) => x * x)).toEqual(ok(4));
	});

	it("can change the value type", () => {
		expect(ok(4).map(String)).toEqual(ok("4"));
		expectTypeOf(succeeded.map(String)).toEqualTypeOf<Result<string, "boom">>();
	});

	it("passes errors through without calling f", () => {
		const f = vi.fn((n: number) => n * 2);

		expect(failed.map(f)).toEqual(err("boom"));
		expect(f).not.toHaveBeenCalled();
	});
});

describe("mapErr", () => {
	it("transforms the error", () => {
		expect(failed.mapErr((e) => e.toUpperCase())).toEqual(err("BOOM"));
	});

	it("can change the error type", () => {
		expectTypeOf(failed.mapErr((e) => ({ reason: e }))).toEqualTypeOf<
			Result<number, { reason: "boom" }>
		>();
	});

	it("passes success values through without calling f", () => {
		const f = vi.fn((e: "boom") => e.length);

		expect(succeeded.mapErr(f)).toEqual(ok(2));
		expect(f).not.toHaveBeenCalled();
	});
});

describe("andThen", () => {
	const positive = (n: number) => (n > 0 ? ok(n) : err("not-positive"));

	it("returns the result of a succeeding step", () => {
		expect(succeeded.andThen(positive)).toEqual(ok(2));
	});

	it("returns the error of a failing step", () => {
		expect(ok(-1).andThen(positive)).toEqual(err("not-positive"));
	});

	it("passes errors through without calling f", () => {
		const f = vi.fn(positive);

		expect(failed.andThen(f)).toEqual(err("boom"));
		expect(f).not.toHaveBeenCalled();
	});

	it("unions the error types of both steps", () => {
		expectTypeOf(succeeded.andThen(positive)).toEqualTypeOf<
			Result<number, "boom" | "not-positive">
		>();
	});

	it("short-circuits on the first failure", () => {
		const next = vi.fn((n: number) => ok(n + 1));

		expect(ok(-1).andThen(positive).andThen(next)).toEqual(err("not-positive"));
		expect(next).not.toHaveBeenCalled();
	});
});

describe("foldM", () => {
	const numbers = Array.from({ length: 10 }, (_, i) => i);

	it("returns a result with the sum", () => {
		expect(foldM(numbers, 0, (acc, value) => ok(acc + value))).toEqual(ok(45));
	});

	it("returns the initial value for an empty array without calling f", () => {
		const f = vi.fn((acc: number, value: number) => ok(acc + value));

		expect(foldM([], 7, f)).toEqual(ok(7));
		expect(f).not.toHaveBeenCalled();
	});

	it("folds from left to right", () => {
		expect(foldM(["a", "b", "c"], "", (acc, value) => ok(acc + value))).toEqual(
			ok("abc"),
		);
	});

	it("can accumulate into a different type", () => {
		const total = foldM(["a", "bb", "ccc"], 0, (acc, value) =>
			ok(acc + value.length),
		);

		expect(total).toEqual(ok(6));
		expectTypeOf(total).toEqualTypeOf<Result<number, never>>();
	});

	const sumBelowThree = (acc: number, value: number) =>
		value < 3 ? ok(acc + value) : err("too-big");

	it("returns the first error and stops calling f", () => {
		const f = vi.fn(sumBelowThree);

		expect(foldM(numbers, 0, f)).toEqual(err("too-big"));
		expect(f).toHaveBeenCalledTimes(4);
	});

	it("infers the error type from f", () => {
		expectTypeOf(foldM(numbers, 0, sumBelowThree)).toEqualTypeOf<
			Result<number, "too-big">
		>();
	});
});

describe("mapM", () => {
	const numbers = Array.from({ length: 10 }, (_, i) => i);

	it("returns the same values when f wraps them in ok", () => {
		expect(mapM(numbers, (value) => ok(value))).toEqual(ok(numbers));
	});

	it("returns an empty array for an empty array without calling f", () => {
		const f = vi.fn((value: number) => ok(value));

		expect(mapM([], f)).toEqual(ok([]));
		expect(f).not.toHaveBeenCalled();
	});

	it("maps values in order and can change their type", () => {
		const lengths = mapM(["a", "bb", "ccc"], (value) => ok(value.length));

		expect(lengths).toEqual(ok([1, 2, 3]));
		expectTypeOf(lengths).toEqualTypeOf<Result<readonly number[], never>>();
	});

	const parseDigits = (value: string) =>
		/^\d+$/.test(value) ? ok(Number(value)) : err("not-a-number");

	it("returns the first error and stops calling f", () => {
		const f = vi.fn(parseDigits);

		expect(mapM(["1", "x", "y"], f)).toEqual(err("not-a-number"));
		expect(f).toHaveBeenCalledTimes(2);
	});

	it("infers the error type from f", () => {
		expectTypeOf(mapM(["1"], parseDigits)).toEqualTypeOf<
			Result<readonly number[], "not-a-number">
		>();
	});
});

describe("laws", () => {
	const double = (n: number) => ok(n * 2);

	it.each([succeeded, failed])("map identity: %o", (r) => {
		expect(r.map((x) => x)).toEqual(r);
	});

	it.each([succeeded, failed])("mapErr identity: %o", (r) => {
		expect(r.mapErr((e) => e)).toEqual(r);
	});

	it("left identity: ok(x).andThen(f) equals f(x)", () => {
		expect(ok(3).andThen(double)).toEqual(double(3));
	});

	it.each([succeeded, failed])("right identity: %o", (r) => {
		expect(r.andThen(ok)).toEqual(r);
	});
});
