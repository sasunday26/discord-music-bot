import { describe, expect, it } from "vitest";
import {
	buildSlowReverb,
	mergeEqualizer,
	mergeTimescale,
	parseEqualizerSettings,
	toLavalinkFilters,
} from "./filters.ts";
import type { FilterState } from "./model.ts";
import { err, ok } from "./result.ts";

const echo = { echoLength: 0.15, decay: 0.4 };
const lowPass = { cutoffFrequency: 1500, boostFactor: 1.0 };

describe("parseEqualizerSettings", () => {
	it.each([
		["0:0.5", { 0: 0.5 }],
		["0:0.5 14:-0.25", { 0: 0.5, 14: -0.25 }],
		["14:1", { 14: 1 }],
		["0:-0.25", { 0: -0.25 }],
		["5:1.0", { 5: 1 }],
		["7:0", { 7: 0 }],
		["01:0.5", { 1: 0.5 }],
		["  3:1 \t 7:0.125\n", { 3: 1, 7: 0.125 }],
	])("parses %j", (input, expected) => {
		expect(parseEqualizerSettings(input)).toEqual(ok(expected));
	});

	it.each(["3:-0", "3:-0.0"])(
		"normalizes negative zero gain in %j",
		(input) => {
			expect(parseEqualizerSettings(input)).toEqual(ok({ 3: 0 }));
		},
	);

	it.each([
		["", "empty-string"],
		["   ", "empty-string"],
		["\t\n", "empty-string"],
		["1", "invalid-format"],
		["1:", "invalid-format"],
		[":0.5", "invalid-format"],
		["1:0.5:2", "invalid-format"],
		["a:0.5", "invalid-format"],
		["-1:0.5", "invalid-format"],
		["1.5:0.5", "invalid-format"],
		["1:abc", "invalid-format"],
		["1:+0.5", "invalid-format"],
		["1:.5", "invalid-format"],
		["1:1.", "invalid-format"],
		["1:1e-1", "invalid-format"],
		["1:Infinity", "invalid-format"],
		["1:NaN", "invalid-format"],
		["15:0", "out-of-range"],
		["99999999999999999999:0", "out-of-range"],
		["0:-0.26", "out-of-range"],
		["0:1.01", "out-of-range"],
		["1:0 1:0.5", "duplicate-bands"],
		["1:0 01:0.5", "duplicate-bands"],
	])("rejects %j with %s", (input, expected) => {
		expect(parseEqualizerSettings(input)).toEqual(err(expected));
	});

	it("reports the first failing band", () => {
		expect(parseEqualizerSettings("x:0 15:0")).toEqual(err("invalid-format"));
		expect(parseEqualizerSettings("15:0 x:0")).toEqual(err("out-of-range"));
	});

	it("validates the index before the gain", () => {
		expect(parseEqualizerSettings("15:x")).toEqual(err("out-of-range"));
	});

	it("reports band errors before duplicates", () => {
		expect(parseEqualizerSettings("1:0 1:0 15:0")).toEqual(err("out-of-range"));
	});
});

describe("mergeEqualizer", () => {
	const current: FilterState = {
		equalizer: { 0: 0.1, 1: 0.2 },
		timescale: { speed: 1.5, pitch: 1 },
		pluginFilters: { echo },
	};

	it("overrides updated bands and keeps the rest", () => {
		expect(mergeEqualizer(current, { 1: 0.5, 2: 0.3 })).toEqual({
			...current,
			equalizer: { 0: 0.1, 1: 0.5, 2: 0.3 },
		});
	});

	it("keeps the state unchanged for an empty update", () => {
		expect(mergeEqualizer(current, {})).toEqual(current);
	});

	it("does not mutate the current state", () => {
		const snapshot = structuredClone(current);
		mergeEqualizer(current, { 0: 1 });
		expect(current).toEqual(snapshot);
	});
});

describe("mergeTimescale", () => {
	it("sets the timescale when none is present", () => {
		expect(
			mergeTimescale({ equalizer: { 3: 0.5 } }, { speed: 2, pitch: 1 }),
		).toStrictEqual({
			equalizer: { 3: 0.5 },
			timescale: { speed: 2, pitch: 1 },
		});
	});

	it("replaces the timescale and keeps the other filters", () => {
		const current: FilterState = {
			equalizer: { 3: 0.5 },
			timescale: { speed: 0.85, pitch: 0.85 },
			pluginFilters: { echo, "low-pass": lowPass },
		};

		expect(mergeTimescale(current, { speed: 1.25, pitch: 1 })).toStrictEqual({
			...current,
			timescale: { speed: 1.25, pitch: 1 },
		});
	});
});

describe("buildSlowReverb", () => {
	it("builds a state with no equalizer, timescale, echo and low-pass", () => {
		expect(
			buildSlowReverb({
				speed: 0.85,
				pitch: 0.9,
				echoLength: 0.15,
				decay: 0.4,
				cutoff: 1500,
			}),
		).toStrictEqual({
			equalizer: {},
			timescale: { speed: 0.85, pitch: 0.9 },
			pluginFilters: { echo, "low-pass": lowPass },
		});
	});
});

describe("toLavalinkFilters", () => {
	it("returns an empty object for empty filters", () => {
		expect(toLavalinkFilters({ equalizer: {} })).toStrictEqual({});
	});

	it("converts the equalizer to bands in ascending order", () => {
		expect(
			toLavalinkFilters({ equalizer: { 14: 0.3, 0: -0.25 } }),
		).toStrictEqual({
			equalizer: [
				{ band: 0, gain: -0.25 },
				{ band: 14, gain: 0.3 },
			],
		});
	});

	it("passes timescale and plugin filters through", () => {
		expect(
			toLavalinkFilters({
				equalizer: { 2: 0.1 },
				timescale: { speed: 1.25, pitch: 1 },
				pluginFilters: { echo },
			}),
		).toStrictEqual({
			equalizer: [{ band: 2, gain: 0.1 }],
			timescale: { speed: 1.25, pitch: 1 },
			pluginFilters: { echo },
		});
	});

	it("omits the equalizer for a slow reverb state", () => {
		expect(
			toLavalinkFilters(
				buildSlowReverb({
					speed: 0.85,
					pitch: 0.85,
					echoLength: 0.15,
					decay: 0.4,
					cutoff: 1500,
				}),
			),
		).toStrictEqual({
			timescale: { speed: 0.85, pitch: 0.85 },
			pluginFilters: { echo, "low-pass": lowPass },
		});
	});
});
