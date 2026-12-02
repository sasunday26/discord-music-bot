import { COMMAND_SPECS, parseCommand } from "./command-specs.ts";
import type { BotConfig } from "./config.ts";
import { guardExistingSession, guardNewOrExistingSession } from "./guards.ts";
import type { BotState, Event, Transition } from "./model.ts";

const step = (state: BotState, event: Event, config: BotConfig) => {
	switch (event.kind) {
		case "cmd/invoked":
			return handleCommand(state, event, config);
	}
};

const handleCommand = (
	state: BotState,
	event: Extract<Event, { readonly kind: "cmd/invoked" }>,
	config: BotConfig,
): Transition => {
	const command = parseCommand(event.name, event.rawArgs);
	const session = undefined;

	if (command.isErr())
		return {
			state,
			effects: [
				{
					kind: "fx/reply",
					interactionId: event.ctx.interactionId,
					content: "fix command",
				},
			],
		};

	switch (command.value.guard) {
		case "existing-session": {
			guardExistingSession(session, event.ctx);
			return { state, effects: [] };
		}

		case "new-or-existing-session": {
			guardNewOrExistingSession(session, event.ctx);
			return { state, effects: [] };
		}
	}

	return { state, effects: [] };
};
