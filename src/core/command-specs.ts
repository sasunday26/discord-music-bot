import {
	type APIApplicationCommandOption,
	ApplicationCommandOptionType,
	type RESTPostAPIChatInputApplicationCommandsJSONBody,
} from "discord-api-types/v10";
import type { GuardPolicy } from "./guards.ts";
import { COMMAND_NAMES, type CommandName } from "./model.ts";
import { err, ok, type Result } from "./result.ts";

type CommandSpec = {
	readonly description: string;
	readonly guard: GuardPolicy;
	readonly options: OptionSpecs;
};

type OptionSpecs = Readonly<Record<string, OptionSpec>>;

type OptionSpec =
	| {
			readonly kind: "string";
			readonly description: string;
			readonly required: true;
	  }
	| {
			readonly kind: "int" | "number";
			readonly description: string;
			readonly required: true;
			readonly min?: MinValue;
			readonly max?: number;
	  }
	| {
			readonly kind: "int" | "number";
			readonly description: string;
			readonly default: number;
			readonly required?: false;
			readonly min?: MinValue;
			readonly max?: number;
	  };

type MinValue = { readonly kind: "gte" | "gt"; readonly value: number };

type OptionValueMap = {
	readonly string: string;
	readonly int: number;
	readonly number: number;
};

type ArgsOf<O extends OptionSpecs> = {
	readonly [K in keyof O]: OptionValueMap[O[K]["kind"]];
};

type RawArgs = Readonly<Record<string, unknown>>;

type ParseError = "invalid-input" | "out-of-range";

type OptionError = {
	readonly optionName: string;
	readonly problem: ParseError;
};

const parseOptions = <O extends OptionSpecs>(
	options: O,
	rawArgs: RawArgs,
): Result<ArgsOf<O>, OptionError> => {
	const initial: Result<Record<string, unknown>, OptionError> = ok({});
	const parsed = Object.entries(options).reduce(
		(acc, [optionName, spec]) =>
			acc.andThen((obj) =>
				parseOption(spec, rawArgs[optionName])
					.mapErr((problem) => ({ optionName, problem }))
					.map((value) => ({ ...obj, [optionName]: value })),
			),
		initial,
	);
	return parsed as Result<ArgsOf<O>, OptionError>;
};

const parseOption = (
	option: OptionSpec,
	raw: unknown,
): Result<number | string, ParseError> => {
	if (raw === undefined) {
		return "default" in option ? ok(option.default) : err("invalid-input");
	}

	switch (option.kind) {
		case "string":
			return parseStringOption(raw);

		case "int":
			return parseIntOption(option, raw);

		case "number":
			return parseNumberOption(option, raw);
	}
};

const parseStringOption = (raw: unknown): Result<string, ParseError> => {
	if (typeof raw !== "string") return err("invalid-input");
	const value = raw.trim();
	return value === "" ? err("invalid-input") : ok(value);
};

const parseIntOption = (
	option: Extract<OptionSpec, { kind: "int" | "number" }>,
	raw: unknown,
): Result<number, ParseError> =>
	parseNumber(raw)
		.andThen(requireSafeInteger)
		.andThen((v) => checkMin(v, option.min))
		.andThen((v) => checkMax(v, option.max));

const parseNumberOption = (
	option: Extract<OptionSpec, { kind: "int" | "number" }>,
	raw: unknown,
): Result<number, ParseError> =>
	parseNumber(raw)
		.andThen((v) => checkMin(v, option.min))
		.andThen((v) => checkMax(v, option.max));

const parseNumber = (raw: unknown): Result<number, ParseError> =>
	typeof raw === "number" && Number.isFinite(raw)
		? ok(raw)
		: err("invalid-input");

const requireSafeInteger = (value: number): Result<number, ParseError> =>
	Number.isSafeInteger(value) ? ok(value) : err("invalid-input");

const checkMin = (
	value: number,
	min: MinValue | undefined,
): Result<number, ParseError> => {
	if (min === undefined) return ok(value);
	switch (min.kind) {
		case "gte":
			return min.value > value ? err("out-of-range") : ok(value);
		case "gt":
			return min.value >= value ? err("out-of-range") : ok(value);
	}
};

const checkMax = (
	value: number,
	max: number | undefined,
): Result<number, ParseError> => {
	if (max === undefined) return ok(value);
	return value > max ? err("out-of-range") : ok(value);
};

type OptionsByCommand = {
	readonly [K in CommandName]: (typeof COMMAND_SPECS)[K]["options"];
};

type CommandHandlers<R> = {
	readonly [K in CommandName]: (args: ArgsOf<OptionsByCommand[K]>) => R;
};

const runCommand = <K extends CommandName, R>(
	name: K,
	rawArgs: RawArgs,
	handlers: CommandHandlers<R>,
): Result<R, OptionError> =>
	parseArgs(name, rawArgs).map((args) => handlers[name](args));

const parseArgs = <K extends CommandName>(
	name: K,
	rawArgs: RawArgs,
): Result<ArgsOf<OptionsByCommand[K]>, OptionError> => {
	const specs: {
		readonly [C in CommandName]: { readonly options: OptionsByCommand[C] };
	} = COMMAND_SPECS;
	return parseOptions(specs[name].options, rawArgs);
};

const toDiscordCommandsJson = (
	specs: Readonly<Record<CommandName, CommandSpec>>,
): RESTPostAPIChatInputApplicationCommandsJSONBody[] =>
	COMMAND_NAMES.map((n) => toDiscordCommand(n, specs[n]));

const toDiscordCommand = (
	name: CommandName,
	spec: CommandSpec,
): RESTPostAPIChatInputApplicationCommandsJSONBody => {
	const entries = Object.entries(spec.options);
	return {
		name,
		description: spec.description,
		...(entries.length > 0
			? {
					options: entries.map(([optionName, option]) =>
						toDiscordCommandOption(optionName, option),
					),
				}
			: {}),
	};
};

const toDiscordCommandOption = (
	name: string,
	option: OptionSpec,
): APIApplicationCommandOption => {
	const base = {
		name,
		description: option.description,
		required: option.required ?? false,
	};

	switch (option.kind) {
		case "string":
			return { ...base, type: ApplicationCommandOptionType.String };

		case "int":
			return {
				...base,
				type: ApplicationCommandOptionType.Integer,
				...(option.min !== undefined ? { min_value: option.min.value } : {}),
				...(option.max !== undefined ? { max_value: option.max } : {}),
			};

		case "number":
			return {
				...base,
				type: ApplicationCommandOptionType.Number,
				...(option.min !== undefined ? { min_value: option.min.value } : {}),
				...(option.max !== undefined ? { max_value: option.max } : {}),
			};
	}
};

const COMMAND_SPECS = {
	play: {
		description: "play a track or add it to queue if already playing",
		guard: "new-or-existing-session",
		options: {
			query: {
				kind: "string",
				description: "track url or name",
				required: true,
			},
		},
	},
	pause: {
		description: "pause the current playing track",
		guard: "existing-session",
		options: {},
	},
	resume: {
		description: "resume the current playing track",
		guard: "existing-session",
		options: {},
	},
	now_playing: {
		description: "show the current playing track",
		guard: "existing-session",
		options: {},
	},
	queue: {
		description: "show the queue",
		guard: "existing-session",
		options: {},
	},
	clear: {
		description: "clear the queue (doesn't stop the current track)",
		guard: "existing-session",
		options: {},
	},
	skip: {
		description: "skip the current track",
		guard: "existing-session",
		options: {},
	},
	shut_the_fuck_up: {
		description: "stop playback and leave the voice channel",
		guard: "existing-session",
		options: {},
	},
	seek: {
		description: "seek to a position in the current track",
		guard: "existing-session",
		options: {
			position: {
				kind: "string",
				description: "timestamp (HH:MM:SS, MM:SS, or seconds)",
				required: true,
			},
		},
	},
	volume: {
		description: "set the playback volume",
		guard: "existing-session",
		options: {
			volume: {
				kind: "int",
				description: "volume level (0 to 1000)",
				required: true,
				min: { kind: "gte", value: 0 },
				max: 1000,
			},
		},
	},
	equalizer: {
		description: "adjust equalizer bands",
		guard: "existing-session",
		options: {
			settings: {
				kind: "string",
				description:
					"space-separated band:gain pairs (band 0-14, gain -0.25 to 1.0)",
				required: true,
			},
		},
	},
	speed: {
		description: "adjust playback speed and pitch",
		guard: "existing-session",
		options: {
			speed: {
				kind: "number",
				description: "playback speed multiplier (> 0)",
				required: true,
				min: { kind: "gt", value: 0 },
			},
			pitch: {
				kind: "number",
				description: "playback pitch multiplier (> 0)",
				default: 1.0,
				min: { kind: "gt", value: 0 },
			},
		},
	},
	slowreverb: {
		description: "apply slowed and reverb effect",
		guard: "existing-session",
		options: {
			speed: {
				kind: "number",
				description: "playback speed multiplier (0.1 to 2.0)",
				default: 0.85,
				min: { kind: "gte", value: 0.1 },
				max: 2.0,
			},
			pitch: {
				kind: "number",
				description: "playback pitch multiplier (0.1 to 2.0)",
				default: 0.85,
				min: { kind: "gte", value: 0.1 },
				max: 2.0,
			},
			echo_length: {
				kind: "number",
				description: "echo length (0 to 1)",
				default: 0.15,
				min: { kind: "gte", value: 0 },
				max: 1,
			},
			decay: {
				kind: "number",
				description: "echo decay (0 to 1)",
				default: 0.4,
				min: { kind: "gte", value: 0 },
				max: 1,
			},
			cutoff: {
				kind: "number",
				description: "low-pass cutoff frequency in Hz (100 to 20000)",
				default: 1500,
				min: { kind: "gte", value: 100 },
				max: 20000,
			},
		},
	},
	reset_filters: {
		description: "reset all audio filters and volume",
		guard: "existing-session",
		options: {},
	},
	outro: {
		description: "play the outro and disconnect everyone",
		guard: "existing-session",
		options: {},
	},
} as const satisfies Record<CommandName, CommandSpec>;

export {
	type ArgsOf,
	COMMAND_SPECS,
	type CommandHandlers,
	type CommandSpec,
	type OptionError,
	type OptionSpec,
	type OptionSpecs,
	type OptionsByCommand,
	type ParseError,
	parseArgs,
	type RawArgs,
	runCommand,
	toDiscordCommandsJson,
};
