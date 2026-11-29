import { ApplicationCommandOptionType } from "discord-api-types/v10";
import { describe, expect, it, vi } from "vitest";
import {
	COMMAND_SPECS,
	type CommandHandlers,
	parseArgs,
	runCommand,
	toDiscordCommandsJson,
} from "./command-specs.ts";
import { COMMAND_NAMES, type CommandName } from "./model.ts";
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

describe("toDiscordCommandsJson", () => {
	const json = toDiscordCommandsJson(COMMAND_SPECS);
	const byName = new Map(json.map((command) => [command.name, command]));

	it("emits all commands in COMMAND_NAMES order", () => {
		expect(json.map((command) => command.name)).toEqual([...COMMAND_NAMES]);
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
});

describe("parseArgs", () => {
	describe.each(ARGLESS_COMMANDS)("%s", (name) => {
		it("returns empty object for empty rawArgs", () => {
			expect(parseArgs(name, {})).toEqual(ok({}));
		});

		it("ignores unknown extra keys", () => {
			expect(parseArgs(name, { extra: "ignored", count: 1 })).toEqual(ok({}));
		});
	});

	describe.each([
		["play", "query"],
		["seek", "position"],
		["equalizer", "settings"],
	] as const)("%s (%s)", (name, optionName) => {
		it("trims surrounding whitespace", () => {
			expect(parseArgs(name, { [optionName]: "  hello world  " })).toEqual(
				ok({ [optionName]: "hello world" }),
			);
		});

		it("rejects missing option", () => {
			expect(parseArgs(name, {})).toEqual(
				err({ optionName, problem: "invalid-input" }),
			);
		});

		it.each([undefined, "", "   ", 123, null, {}])(
			"rejects %j as invalid-input",
			(value) => {
				expect(parseArgs(name, { [optionName]: value })).toEqual(
					err({ optionName, problem: "invalid-input" }),
				);
			},
		);
	});

	describe("volume", () => {
		it.each([0, 50, 1000])("accepts %d", (volume) => {
			expect(parseArgs("volume", { volume })).toEqual(ok({ volume }));
		});

		it("rejects missing volume", () => {
			expect(parseArgs("volume", {})).toEqual(
				err({ optionName: "volume", problem: "invalid-input" }),
			);
		});

		it.each([
			"50",
			Number.NaN,
			Number.POSITIVE_INFINITY,
			1.5,
			Number.MAX_SAFE_INTEGER + 1,
		])("rejects %j as invalid-input", (volume) => {
			expect(parseArgs("volume", { volume })).toEqual(
				err({ optionName: "volume", problem: "invalid-input" }),
			);
		});

		it.each([-1, 1001])("rejects %d as out-of-range", (volume) => {
			expect(parseArgs("volume", { volume })).toEqual(
				err({ optionName: "volume", problem: "out-of-range" }),
			);
		});
	});

	describe("speed", () => {
		it("defaults pitch to 1.0 when omitted", () => {
			expect(parseArgs("speed", { speed: 1.5 })).toEqual(
				ok({ speed: 1.5, pitch: 1.0 }),
			);
		});

		it("accepts explicit speed and pitch", () => {
			expect(parseArgs("speed", { speed: 1.25, pitch: 0.9 })).toEqual(
				ok({ speed: 1.25, pitch: 0.9 }),
			);
		});

		it("rejects missing speed as invalid-input", () => {
			expect(parseArgs("speed", { pitch: 1.2 })).toEqual(
				err({ optionName: "speed", problem: "invalid-input" }),
			);
		});

		it.each([0, -0.1])("rejects speed=%d as out-of-range", (speed) => {
			expect(parseArgs("speed", { speed })).toEqual(
				err({ optionName: "speed", problem: "out-of-range" }),
			);
		});

		it.each([0, -0.1])("rejects pitch=%d as out-of-range", (pitch) => {
			expect(parseArgs("speed", { speed: 1.0, pitch })).toEqual(
				err({ optionName: "pitch", problem: "out-of-range" }),
			);
		});
	});

	describe("slowreverb", () => {
		it("applies all defaults when rawArgs is empty", () => {
			expect(parseArgs("slowreverb", {})).toEqual(
				ok({
					speed: 0.85,
					pitch: 0.85,
					echo_length: 0.15,
					decay: 0.4,
					cutoff: 1500,
				}),
			);
		});

		it("accepts exact minimum boundaries", () => {
			expect(
				parseArgs("slowreverb", {
					speed: 0.1,
					pitch: 0.1,
					echo_length: 0,
					decay: 0,
					cutoff: 100,
				}),
			).toEqual(
				ok({
					speed: 0.1,
					pitch: 0.1,
					echo_length: 0,
					decay: 0,
					cutoff: 100,
				}),
			);
		});

		it("accepts exact maximum boundaries", () => {
			expect(
				parseArgs("slowreverb", {
					speed: 2.0,
					pitch: 2.0,
					echo_length: 1,
					decay: 1,
					cutoff: 20000,
				}),
			).toEqual(
				ok({
					speed: 2.0,
					pitch: 2.0,
					echo_length: 1,
					decay: 1,
					cutoff: 20000,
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
			expect(parseArgs("slowreverb", { [optionName]: value })).toEqual(
				err({ optionName, problem: "out-of-range" }),
			);
		});

		it("reports the first failing option in declaration order", () => {
			expect(
				parseArgs("slowreverb", {
					cutoff: 99999,
					pitch: 5,
					decay: -1,
				}),
			).toEqual(err({ optionName: "pitch", problem: "out-of-range" }));
		});
	});
});

describe("runCommand", () => {
	const makeHandlers = () => {
		const handlers = {
			play: vi.fn(({ query }: { readonly query: string }) => `play:${query}`),
			pause: vi.fn(() => "pause"),
			resume: vi.fn(() => "resume"),
			skip: vi.fn(() => "skip"),
			shut_the_fuck_up: vi.fn(() => "shut_the_fuck_up"),
			seek: vi.fn(
				({ position }: { readonly position: string }) => `seek:${position}`,
			),
			now_playing: vi.fn(() => "now_playing"),
			queue: vi.fn(() => "queue"),
			clear: vi.fn(() => "clear"),
			volume: vi.fn(
				({ volume }: { readonly volume: number }) => `volume:${volume}`,
			),
			equalizer: vi.fn(
				({ settings }: { readonly settings: string }) =>
					`equalizer:${settings}`,
			),
			speed: vi.fn(
				({
					speed,
					pitch,
				}: {
					readonly speed: number;
					readonly pitch: number;
				}) => `speed:${speed}:${pitch}`,
			),
			slowreverb: vi.fn(
				({
					speed,
					pitch,
					echo_length,
					decay,
					cutoff,
				}: {
					readonly speed: number;
					readonly pitch: number;
					readonly echo_length: number;
					readonly decay: number;
					readonly cutoff: number;
				}) => `slowreverb:${speed}:${pitch}:${echo_length}:${decay}:${cutoff}`,
			),
			reset_filters: vi.fn(() => "reset_filters"),
			outro: vi.fn(() => "outro"),
		} satisfies CommandHandlers<string>;
		return handlers;
	};

	it("dispatches literal commands with parsed and defaulted args", () => {
		const handlers = makeHandlers();

		expect(runCommand("play", { query: "  track  " }, handlers)).toEqual(
			ok("play:track"),
		);
		expect(handlers.play).toHaveBeenCalledTimes(1);
		expect(handlers.play).toHaveBeenCalledWith({ query: "track" });

		expect(runCommand("speed", { speed: 1.5 }, handlers)).toEqual(
			ok("speed:1.5:1"),
		);
		expect(handlers.speed).toHaveBeenCalledTimes(1);
		expect(handlers.speed).toHaveBeenCalledWith({ speed: 1.5, pitch: 1.0 });

		expect(runCommand("pause", {}, handlers)).toEqual(ok("pause"));
		expect(handlers.pause).toHaveBeenCalledTimes(1);
	});

	it("dispatches when given a CommandName union value", () => {
		const handlers = makeHandlers();
		const runDynamic = (name: CommandName, raw: Record<string, unknown>) =>
			runCommand(name, raw, handlers);

		expect(runDynamic("volume", { volume: 80 })).toEqual(ok("volume:80"));
		expect(handlers.volume).toHaveBeenCalledWith({ volume: 80 });

		expect(runDynamic("outro", {})).toEqual(ok("outro"));
		expect(handlers.outro).toHaveBeenCalledTimes(1);
	});

	it("returns err without invoking any handler when parsing fails", () => {
		const handlers = makeHandlers();

		expect(runCommand("volume", { volume: -5 }, handlers)).toEqual(
			err({ optionName: "volume", problem: "out-of-range" }),
		);

		for (const handler of Object.values(handlers)) {
			expect(handler).not.toHaveBeenCalled();
		}
	});
});
