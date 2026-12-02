import { ApplicationCommandOptionType } from "discord-api-types/v10";
import { describe, expect, it } from "vitest";
import {
	COMMAND_SPECS,
	parseCommand,
	toDiscordCommandsJson,
} from "./command-specs.ts";
import type { CommandName } from "./model.ts";
import { err, ok } from "./result.ts";

const ARGLESS_COMMANDS = [
	"pause",
	"resume",
	"skip",
	"shut_the_fuck_up",
	"now_playing",
	"queue",
	"clear",
	"reset_filters",
	"outro",
] as const satisfies readonly CommandName[];

describe("COMMAND_SPECS", () => {
	it("lets only play start a new session", () => {
		const guards = Object.fromEntries(
			Object.entries(COMMAND_SPECS).map(([name, spec]) => [name, spec.guard]),
		);

		expect(guards).toEqual({
			play: "new-or-existing-session",
			pause: "existing-session",
			resume: "existing-session",
			skip: "existing-session",
			shut_the_fuck_up: "existing-session",
			seek: "existing-session",
			now_playing: "existing-session",
			queue: "existing-session",
			clear: "existing-session",
			volume: "existing-session",
			equalizer: "existing-session",
			speed: "existing-session",
			slowreverb: "existing-session",
			reset_filters: "existing-session",
			outro: "existing-session",
		});
	});
});

describe("toDiscordCommandsJson", () => {
	const json = toDiscordCommandsJson(COMMAND_SPECS);
	const byName = new Map(json.map((command) => [command.name, command]));

	it("emits every command in declaration order", () => {
		expect(json.map((command) => command.name)).toEqual([
			"play",
			"pause",
			"resume",
			"skip",
			"shut_the_fuck_up",
			"seek",
			"now_playing",
			"queue",
			"clear",
			"volume",
			"equalizer",
			"speed",
			"slowreverb",
			"reset_filters",
			"outro",
		]);
	});

	it.each(ARGLESS_COMMANDS)("omits options for %s", (name) => {
		const command = byName.get(name);
		expect(command).toEqual({
			name,
			description: COMMAND_SPECS[name].description,
		});
		expect(command).not.toHaveProperty("options");
	});

	it("emits exact option definitions in order for commands with options", () => {
		expect(byName.get("play")?.options).toEqual([
			{
				name: "query",
				description: "track url or name",
				required: true,
				type: ApplicationCommandOptionType.String,
			},
		]);

		expect(byName.get("seek")?.options).toEqual([
			{
				name: "position",
				description: "timestamp (HH:MM:SS, MM:SS, or seconds)",
				required: true,
				type: ApplicationCommandOptionType.String,
			},
		]);

		expect(byName.get("volume")?.options).toEqual([
			{
				name: "volume",
				description: "volume level (0 to 1000)",
				required: true,
				type: ApplicationCommandOptionType.Integer,
				min_value: 0,
				max_value: 1000,
			},
		]);

		expect(byName.get("equalizer")?.options).toEqual([
			{
				name: "settings",
				description:
					"space-separated band:gain pairs (band 0-14, gain -0.25 to 1.0)",
				required: true,
				type: ApplicationCommandOptionType.String,
			},
		]);

		expect(byName.get("speed")?.options).toEqual([
			{
				name: "speed",
				description: "playback speed multiplier (> 0)",
				required: true,
				type: ApplicationCommandOptionType.Number,
				min_value: 0,
			},
			{
				name: "pitch",
				description: "playback pitch multiplier (> 0)",
				required: false,
				type: ApplicationCommandOptionType.Number,
				min_value: 0,
			},
		]);

		expect(byName.get("slowreverb")?.options).toEqual([
			{
				name: "speed",
				description: "playback speed multiplier (0.1 to 2.0)",
				required: false,
				type: ApplicationCommandOptionType.Number,
				min_value: 0.1,
				max_value: 2.0,
			},
			{
				name: "pitch",
				description: "playback pitch multiplier (0.1 to 2.0)",
				required: false,
				type: ApplicationCommandOptionType.Number,
				min_value: 0.1,
				max_value: 2.0,
			},
			{
				name: "echo_length",
				description: "echo length (0 to 1)",
				required: false,
				type: ApplicationCommandOptionType.Number,
				min_value: 0,
				max_value: 1,
			},
			{
				name: "decay",
				description: "echo decay (0 to 1)",
				required: false,
				type: ApplicationCommandOptionType.Number,
				min_value: 0,
				max_value: 1,
			},
			{
				name: "cutoff",
				description: "low-pass cutoff frequency in Hz (100 to 20000)",
				required: false,
				type: ApplicationCommandOptionType.Number,
				min_value: 100,
				max_value: 20000,
			},
		]);
	});

	it.each([
		["int", ApplicationCommandOptionType.Integer],
		["number", ApplicationCommandOptionType.Number],
	] as const)("omits bounds for an unbounded %s option", (kind, type) => {
		const json = toDiscordCommandsJson({
			...COMMAND_SPECS,
			volume: {
				description: "unbounded",
				guard: "existing-session",
				options: [
					{ name: "value", kind, description: "any value", required: true },
				],
			},
		});

		expect(json.find((command) => command.name === "volume")?.options).toEqual([
			{ name: "value", description: "any value", required: true, type },
		]);
	});
});

describe("parseCommand", () => {
	describe.each(ARGLESS_COMMANDS)("%s", (name) => {
		it("parses empty rawArgs", () => {
			expect(parseCommand(name, {})).toEqual(
				ok({ guard: "existing-session", command: { kind: name } }),
			);
		});

		it("ignores unknown extra keys", () => {
			expect(parseCommand(name, { extra: "ignored", count: 1 })).toEqual(
				ok({ guard: "existing-session", command: { kind: name } }),
			);
		});
	});

	describe.each([
		["play", "query", "new-or-existing-session"],
		["seek", "position", "existing-session"],
		["equalizer", "settings", "existing-session"],
	] as const)("%s (%s)", (name, optionName, guard) => {
		it("trims surrounding whitespace and keeps inner whitespace", () => {
			expect(parseCommand(name, { [optionName]: "  hello world  " })).toEqual(
				ok({ guard, command: { kind: name, [optionName]: "hello world" } }),
			);
		});

		it("rejects a missing option", () => {
			expect(parseCommand(name, {})).toEqual(
				err({ optionName, problem: "invalid-input" }),
			);
		});

		it.each([undefined, "", "   ", "\t\n", 123, null, true, {}, ["a"]])(
			"rejects %j as invalid-input",
			(value) => {
				expect(parseCommand(name, { [optionName]: value })).toEqual(
					err({ optionName, problem: "invalid-input" }),
				);
			},
		);
	});

	describe("volume", () => {
		it.each([0, 50, 1000])("accepts %d", (volume) => {
			expect(parseCommand("volume", { volume })).toEqual(
				ok({ guard: "existing-session", command: { kind: "volume", volume } }),
			);
		});

		it("rejects a missing volume", () => {
			expect(parseCommand("volume", {})).toEqual(
				err({ optionName: "volume", problem: "invalid-input" }),
			);
		});

		it.each([
			"50",
			null,
			true,
			Number.NaN,
			Number.POSITIVE_INFINITY,
			Number.NEGATIVE_INFINITY,
			1.5,
			Number.MAX_SAFE_INTEGER + 1,
		])("rejects %j as invalid-input", (volume) => {
			expect(parseCommand("volume", { volume })).toEqual(
				err({ optionName: "volume", problem: "invalid-input" }),
			);
		});

		it.each([-1, 1001])("rejects %d as out-of-range", (volume) => {
			expect(parseCommand("volume", { volume })).toEqual(
				err({ optionName: "volume", problem: "out-of-range" }),
			);
		});

		it("normalizes negative zero", () => {
			expect(parseCommand("volume", { volume: -0 })).toEqual(
				ok({
					guard: "existing-session",
					command: { kind: "volume", volume: 0 },
				}),
			);
		});

		it.each([-0.5, 1000.5])(
			"checks integrality before range for %d",
			(volume) => {
				expect(parseCommand("volume", { volume })).toEqual(
					err({ optionName: "volume", problem: "invalid-input" }),
				);
			},
		);
	});

	describe("speed", () => {
		it("defaults pitch to 1.0 when omitted", () => {
			expect(parseCommand("speed", { speed: 1.5 })).toEqual(
				ok({
					guard: "existing-session",
					command: { kind: "speed", speed: 1.5, pitch: 1.0 },
				}),
			);
		});

		it("defaults pitch to 1.0 when explicitly undefined", () => {
			expect(parseCommand("speed", { speed: 1.5, pitch: undefined })).toEqual(
				ok({
					guard: "existing-session",
					command: { kind: "speed", speed: 1.5, pitch: 1.0 },
				}),
			);
		});

		it("accepts explicit speed and pitch", () => {
			expect(parseCommand("speed", { speed: 1.25, pitch: 0.9 })).toEqual(
				ok({
					guard: "existing-session",
					command: { kind: "speed", speed: 1.25, pitch: 0.9 },
				}),
			);
		});

		it("accepts values just above zero and has no upper bound", () => {
			expect(
				parseCommand("speed", { speed: Number.MIN_VALUE, pitch: 1e6 }),
			).toEqual(
				ok({
					guard: "existing-session",
					command: { kind: "speed", speed: Number.MIN_VALUE, pitch: 1e6 },
				}),
			);
		});

		it("rejects a missing speed as invalid-input", () => {
			expect(parseCommand("speed", { pitch: 1.2 })).toEqual(
				err({ optionName: "speed", problem: "invalid-input" }),
			);
		});

		it.each([0, -0.1])("rejects speed=%d as out-of-range", (speed) => {
			expect(parseCommand("speed", { speed })).toEqual(
				err({ optionName: "speed", problem: "out-of-range" }),
			);
		});

		it.each([0, -0.1])("rejects pitch=%d as out-of-range", (pitch) => {
			expect(parseCommand("speed", { speed: 1.0, pitch })).toEqual(
				err({ optionName: "pitch", problem: "out-of-range" }),
			);
		});

		it.each(["1", null, Number.NaN])(
			"rejects pitch=%j as invalid-input",
			(pitch) => {
				expect(parseCommand("speed", { speed: 1.0, pitch })).toEqual(
					err({ optionName: "pitch", problem: "invalid-input" }),
				);
			},
		);

		it("reports speed before pitch", () => {
			expect(parseCommand("speed", { speed: 0, pitch: 0 })).toEqual(
				err({ optionName: "speed", problem: "out-of-range" }),
			);
		});
	});

	describe("slowreverb", () => {
		it("applies all defaults when rawArgs is empty", () => {
			expect(parseCommand("slowreverb", {})).toEqual(
				ok({
					guard: "existing-session",
					command: {
						kind: "slowreverb",
						speed: 0.85,
						pitch: 0.85,
						echoLength: 0.15,
						decay: 0.4,
						cutoff: 1500,
					},
				}),
			);
		});

		it("reads echo_length and ignores a camelCase echoLength key", () => {
			expect(
				parseCommand("slowreverb", { echo_length: 0.5, echoLength: 0.9 }),
			).toEqual(
				ok({
					guard: "existing-session",
					command: {
						kind: "slowreverb",
						speed: 0.85,
						pitch: 0.85,
						echoLength: 0.5,
						decay: 0.4,
						cutoff: 1500,
					},
				}),
			);
		});

		it("accepts exact minimum boundaries", () => {
			expect(
				parseCommand("slowreverb", {
					speed: 0.1,
					pitch: 0.1,
					echo_length: 0,
					decay: 0,
					cutoff: 100,
				}),
			).toEqual(
				ok({
					guard: "existing-session",
					command: {
						kind: "slowreverb",
						speed: 0.1,
						pitch: 0.1,
						echoLength: 0,
						decay: 0,
						cutoff: 100,
					},
				}),
			);
		});

		it("accepts exact maximum boundaries", () => {
			expect(
				parseCommand("slowreverb", {
					speed: 2.0,
					pitch: 2.0,
					echo_length: 1,
					decay: 1,
					cutoff: 20000,
				}),
			).toEqual(
				ok({
					guard: "existing-session",
					command: {
						kind: "slowreverb",
						speed: 2.0,
						pitch: 2.0,
						echoLength: 1,
						decay: 1,
						cutoff: 20000,
					},
				}),
			);
		});

		it("normalizes negative zero", () => {
			expect(
				parseCommand("slowreverb", { echo_length: -0, decay: -0 }),
			).toEqual(
				ok({
					guard: "existing-session",
					command: {
						kind: "slowreverb",
						speed: 0.85,
						pitch: 0.85,
						echoLength: 0,
						decay: 0,
						cutoff: 1500,
					},
				}),
			);
		});

		it.each([
			["speed", 0.09],
			["speed", 2.01],
			["pitch", 0.09],
			["pitch", 2.01],
			["echo_length", -0.01],
			["echo_length", 1.01],
			["decay", -0.01],
			["decay", 1.01],
			["cutoff", 99],
			["cutoff", 20001],
		] as const)("rejects %s=%d as out-of-range", (optionName, value) => {
			expect(parseCommand("slowreverb", { [optionName]: value })).toEqual(
				err({ optionName, problem: "out-of-range" }),
			);
		});

		it.each(["speed", "pitch", "echo_length", "decay", "cutoff"])(
			"rejects a non-number %s as invalid-input",
			(optionName) => {
				expect(parseCommand("slowreverb", { [optionName]: "1" })).toEqual(
					err({ optionName, problem: "invalid-input" }),
				);
			},
		);

		it("reports the first failing option in declaration order", () => {
			expect(
				parseCommand("slowreverb", {
					cutoff: 99999,
					pitch: 5,
					decay: -1,
				}),
			).toEqual(err({ optionName: "pitch", problem: "out-of-range" }));
		});
	});
});
