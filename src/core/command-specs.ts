import {
	type APIApplicationCommandOption,
	ApplicationCommandOptionType,
	type RESTPostAPIChatInputApplicationCommandsJSONBody,
} from "discord-api-types/v10";
import type { GuardPolicy } from "./guards.ts";
import type { Command, CommandName } from "./model.ts";
import { err, ok, type Result } from "./result.ts";

const COMMAND_SPECS = {
	play: {
		description: "play a track or add it to queue if already playing",
		guard: "new-or-existing-session",
		options: [
			{
				name: "query",
				kind: "string",
				description: "track url or name",
				required: true,
			},
		],
	},
	pause: {
		description: "pause the current playing track",
		guard: "existing-session",
		options: [],
	},
	resume: {
		description: "resume the current playing track",
		guard: "existing-session",
		options: [],
	},
	skip: {
		description: "skip the current track",
		guard: "existing-session",
		options: [],
	},
	shut_the_fuck_up: {
		description: "stop playback and leave the voice channel",
		guard: "existing-session",
		options: [],
	},
	seek: {
		description: "seek to a position in the current track",
		guard: "existing-session",
		options: [
			{
				name: "position",
				kind: "string",
				description: "timestamp (HH:MM:SS, MM:SS, or seconds)",
				required: true,
			},
		],
	},
	now_playing: {
		description: "show the current playing track",
		guard: "existing-session",
		options: [],
	},
	queue: {
		description: "show the queue",
		guard: "existing-session",
		options: [],
	},
	clear: {
		description: "clear the queue (doesn't stop the current track)",
		guard: "existing-session",
		options: [],
	},
	volume: {
		description: "set the playback volume",
		guard: "existing-session",
		options: [
			{
				name: "volume",
				kind: "int",
				description: "volume level (0 to 1000)",
				required: true,
				min: { kind: "gte", value: 0 },
				max: 1000,
			},
		],
	},
	equalizer: {
		description: "adjust equalizer bands",
		guard: "existing-session",
		options: [
			{
				name: "settings",
				kind: "string",
				description:
					"space-separated band:gain pairs (band 0-14, gain -0.25 to 1.0)",
				required: true,
			},
		],
	},
	speed: {
		description: "adjust playback speed and pitch",
		guard: "existing-session",
		options: [
			{
				name: "speed",
				kind: "number",
				description: "playback speed multiplier (> 0)",
				required: true,
				min: { kind: "gt", value: 0 },
			},
			{
				name: "pitch",
				kind: "number",
				description: "playback pitch multiplier (> 0)",
				default: 1.0,
				min: { kind: "gt", value: 0 },
			},
		],
	},
	slowreverb: {
		description: "apply slowed and reverb effect",
		guard: "existing-session",
		options: [
			{
				name: "speed",
				kind: "number",
				description: "playback speed multiplier (0.1 to 2.0)",
				default: 0.85,
				min: { kind: "gte", value: 0.1 },
				max: 2.0,
			},
			{
				name: "pitch",
				kind: "number",
				description: "playback pitch multiplier (0.1 to 2.0)",
				default: 0.85,
				min: { kind: "gte", value: 0.1 },
				max: 2.0,
			},
			{
				name: "echo_length",
				kind: "number",
				description: "echo length (0 to 1)",
				default: 0.15,
				min: { kind: "gte", value: 0 },
				max: 1,
			},
			{
				name: "decay",
				kind: "number",
				description: "echo decay (0 to 1)",
				default: 0.4,
				min: { kind: "gte", value: 0 },
				max: 1,
			},
			{
				name: "cutoff",
				kind: "number",
				description: "low-pass cutoff frequency in Hz (100 to 20000)",
				default: 1500,
				min: { kind: "gte", value: 100 },
				max: 20000,
			},
		],
	},
	reset_filters: {
		description: "reset all audio filters and volume",
		guard: "existing-session",
		options: [],
	},
	outro: {
		description: "play the outro and disconnect everyone",
		guard: "existing-session",
		options: [],
	},
} as const satisfies Record<CommandName, CommandSpec>;

type CommandSpec = {
	readonly description: string;
	readonly guard: GuardPolicy;
	readonly options: readonly OptionSpec[];
};

type OptionSpec = StringOptionSpec | NumberOptionSpec;

type StringOptionSpec = {
	readonly name: string;
	readonly kind: "string";
	readonly description: string;
	readonly required: true;
};

type NumberOptionSpec =
	| {
			readonly name: string;
			readonly kind: "int" | "number";
			readonly description: string;
			readonly required: true;
			readonly min?: MinValue;
			readonly max?: number;
	  }
	| {
			readonly name: string;
			readonly kind: "int" | "number";
			readonly description: string;
			readonly default: number;
			readonly required?: false;
			readonly min?: MinValue;
			readonly max?: number;
	  };

type MinValue = { readonly kind: "gte" | "gt"; readonly value: number };

type OptionError = {
	readonly optionName: string;
	readonly problem: ParseError;
};

type ParseError = "invalid-input" | "out-of-range";

type RawArgs = Readonly<Record<string, unknown>>;

type ParsedCommand =
	| {
			readonly command: Extract<Command, { readonly kind: "play" }>;
			readonly guard: "new-or-existing-session";
	  }
	| {
			readonly command: Exclude<Command, { readonly kind: "play" }>;
			readonly guard: "existing-session";
	  };

const parseCommand = (
	name: CommandName,
	rawArgs: RawArgs,
): Result<ParsedCommand, OptionError> => {
	switch (name) {
		case "play": {
			const [queryOption] = COMMAND_SPECS[name].options;

			return parseStringOption(rawArgs, queryOption).map((query) => ({
				guard: COMMAND_SPECS[name].guard,
				command: { kind: name, query },
			}));
		}

		case "seek": {
			const [positionOption] = COMMAND_SPECS[name].options;

			return parseStringOption(rawArgs, positionOption).map((position) => ({
				guard: COMMAND_SPECS[name].guard,
				command: { kind: name, position },
			}));
		}

		case "volume": {
			const [volumeOption] = COMMAND_SPECS[name].options;

			return parseNumberOption(rawArgs, volumeOption).map((volume) => ({
				guard: COMMAND_SPECS[name].guard,
				command: { kind: name, volume },
			}));
		}

		case "equalizer": {
			const [settingsOption] = COMMAND_SPECS[name].options;

			return parseStringOption(rawArgs, settingsOption).map((settings) => ({
				guard: COMMAND_SPECS[name].guard,
				command: { kind: name, settings },
			}));
		}

		case "speed": {
			const [speedOption, pitchOption] = COMMAND_SPECS[name].options;

			const speed = parseNumberOption(rawArgs, speedOption);
			if (speed.isErr()) return err(speed.error);

			const pitch = parseNumberOption(rawArgs, pitchOption);
			if (pitch.isErr()) return err(pitch.error);

			return ok({
				guard: COMMAND_SPECS[name].guard,
				command: {
					kind: name,
					speed: speed.value,
					pitch: pitch.value,
				},
			});
		}

		case "slowreverb": {
			const [
				speedOption,
				pitchOption,
				echoLengthOption,
				decayOption,
				cutoffOption,
			] = COMMAND_SPECS[name].options;

			const speed = parseNumberOption(rawArgs, speedOption);
			if (speed.isErr()) return err(speed.error);

			const pitch = parseNumberOption(rawArgs, pitchOption);
			if (pitch.isErr()) return err(pitch.error);

			const echoLength = parseNumberOption(rawArgs, echoLengthOption);
			if (echoLength.isErr()) return err(echoLength.error);

			const decay = parseNumberOption(rawArgs, decayOption);
			if (decay.isErr()) return err(decay.error);

			const cutoff = parseNumberOption(rawArgs, cutoffOption);
			if (cutoff.isErr()) return err(cutoff.error);

			return ok({
				guard: COMMAND_SPECS[name].guard,
				command: {
					kind: name,
					speed: speed.value,
					pitch: pitch.value,
					echoLength: echoLength.value,
					decay: decay.value,
					cutoff: cutoff.value,
				},
			});
		}

		case "pause":
		case "resume":
		case "skip":
		case "shut_the_fuck_up":
		case "now_playing":
		case "queue":
		case "clear":
		case "reset_filters":
		case "outro":
			return ok({
				guard: COMMAND_SPECS[name].guard,
				command: { kind: name },
			});
	}
};

const parseStringOption = (
	rawArgs: RawArgs,
	option: StringOptionSpec,
): Result<string, OptionError> => {
	const raw = rawArgs[option.name];
	if (typeof raw !== "string")
		return err({ optionName: option.name, problem: "invalid-input" });

	const value = raw.trim();
	return value === ""
		? err({ optionName: option.name, problem: "invalid-input" })
		: ok(value);
};

const parseNumberOption = (
	rawArgs: RawArgs,
	option: NumberOptionSpec,
): Result<number, OptionError> => {
	const raw = rawArgs[option.name];
	if (raw === undefined)
		return "default" in option
			? ok(option.default)
			: err({ optionName: option.name, problem: "invalid-input" });

	return parseNumber(raw)
		.andThen(option.kind === "int" ? requireSafeInteger : ok)
		.andThen((v) => checkMin(v, option.min))
		.andThen((v) => checkMax(v, option.max))
		.mapErr((e) => ({ optionName: option.name, problem: e }));
};

const parseNumber = (raw: unknown): Result<number, ParseError> =>
	typeof raw === "number" && Number.isFinite(raw)
		? ok(raw === 0 ? 0 : raw)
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

const toDiscordCommandsJson = (
	specs: Readonly<Record<CommandName, CommandSpec>>,
): RESTPostAPIChatInputApplicationCommandsJSONBody[] =>
	Object.keys(specs)
		.filter(isCommandName)
		.map((name) => toDiscordCommand(name, specs[name]));

const isCommandName = (name: string): name is CommandName =>
	Object.hasOwn(COMMAND_SPECS, name);

const toDiscordCommand = (
	name: CommandName,
	spec: CommandSpec,
): RESTPostAPIChatInputApplicationCommandsJSONBody => {
	return {
		name,
		description: spec.description,
		...(spec.options.length > 0
			? { options: spec.options.map(toDiscordCommandOption) }
			: {}),
	};
};

const toDiscordCommandOption = (
	option: OptionSpec,
): APIApplicationCommandOption => {
	const base = {
		name: option.name,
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

export {
	COMMAND_SPECS,
	type CommandSpec,
	type OptionError,
	type OptionSpec,
	type ParsedCommand,
	type ParseError,
	parseCommand,
	toDiscordCommandsJson,
};
