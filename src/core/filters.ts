import type {
	Equalizer,
	FilterState,
	PluginFilters,
	Timescale,
} from "./model.ts";
import { err, ok, type Result } from "./result.ts";

type Band = { readonly index: number; readonly gain: number };
type ParseError = "empty-string" | BandParseError | "duplicate-bands";
type BandParseError = "invalid-format" | "out-of-range";

const parseEqualizerSettings = (raw: string): Result<Equalizer, ParseError> => {
	return splitBands(raw).andThen(parseBands).andThen(toEqualizer);
};

const splitBands = (
	value: string,
): Result<readonly string[], "empty-string"> => {
	const clean = value.trim();
	if (clean === "") return err("empty-string");

	return ok(clean.split(/\s+/));
};

const parseBands = (
	rawBands: readonly string[],
): Result<readonly Band[], BandParseError> => {
	const initial: Result<readonly Band[], BandParseError> = ok([]);
	return rawBands.reduce(
		(acc, rawBand) =>
			acc.andThen((list) => {
				return parseBand(rawBand).map((band) => [...list, band]);
			}),
		initial,
	);
};

const parseBand = (rawBand: string): Result<Band, BandParseError> => {
	const [rawIndex, rawGain, ...rest] = rawBand.split(":");
	if (rawIndex === undefined || rawGain === undefined || rest.length > 0)
		return err("invalid-format");

	return parseBandIndex(rawIndex).andThen((index) =>
		parseBandGain(rawGain).map((gain) => ({ index, gain })),
	);
};

const BAND_INDEX_PATTERN = /^\d+$/;
const BAND_GAIN_PATTERN = /^-?\d+(?:\.\d+)?$/;

const parseBandIndex = (rawIndex: string): Result<number, BandParseError> => {
	if (!BAND_INDEX_PATTERN.test(rawIndex)) return err("invalid-format");

	const index = Number(rawIndex);
	return index >= 0 && index <= 14 ? ok(index) : err("out-of-range");
};

const parseBandGain = (rawGain: string): Result<number, BandParseError> => {
	if (!BAND_GAIN_PATTERN.test(rawGain)) return err("invalid-format");

	const gain = Number(rawGain);
	return Number.isFinite(gain) && gain >= -0.25 && gain <= 1
		? ok(gain === 0 ? 0 : gain)
		: err("out-of-range");
};

const toEqualizer = (
	bands: readonly Band[],
): Result<Equalizer, "duplicate-bands"> => {
	const initial: Result<Equalizer, "duplicate-bands"> = ok({});
	return bands.reduce(
		(acc, band) =>
			acc.andThen((eq) => {
				if (Object.hasOwn(eq, band.index)) return err("duplicate-bands");
				return ok({ ...eq, [band.index]: band.gain });
			}),
		initial,
	);
};

const mergeEqualizer = (
	current: FilterState,
	updated: Equalizer,
): FilterState => ({
	...current,
	equalizer: { ...current.equalizer, ...updated },
});

const mergeTimescale = (
	current: FilterState,
	timescale: Timescale,
): FilterState => ({ ...current, timescale });

type SlowReverbParams = {
	readonly speed: number;
	readonly pitch: number;
	readonly echoLength: number;
	readonly decay: number;
	readonly cutoff: number;
};

const buildSlowReverb = (params: SlowReverbParams): FilterState => ({
	equalizer: {},
	timescale: { speed: params.speed, pitch: params.pitch },
	pluginFilters: {
		echo: { echoLength: params.echoLength, decay: params.decay },
		"low-pass": { cutoffFrequency: params.cutoff, boostFactor: 1.0 },
	},
});

type LavalinkFilters = {
	readonly equalizer?: readonly LavalinkBand[];
	readonly timescale?: Timescale;
	readonly pluginFilters?: PluginFilters;
};

type LavalinkBand = {
	readonly band: number;
	readonly gain: number;
};

const toLavalinkFilters = (filters: FilterState): LavalinkFilters => {
	const equalizer = Object.entries(filters.equalizer).map(([index, gain]) => ({
		band: Number(index),
		gain: gain,
	}));

	return {
		...(equalizer.length > 0 ? { equalizer } : {}),
		...(filters.timescale !== undefined
			? { timescale: filters.timescale }
			: {}),
		...(filters.pluginFilters !== undefined
			? { pluginFilters: filters.pluginFilters }
			: {}),
	};
};

export {
	buildSlowReverb,
	type LavalinkBand,
	type LavalinkFilters,
	mergeEqualizer,
	mergeTimescale,
	type ParseError,
	parseEqualizerSettings,
	type SlowReverbParams,
	toLavalinkFilters,
};
