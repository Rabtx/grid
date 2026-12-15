export const screens = [
	{
		name: "board",
		title: "Project board",
		body: "See who owns each task, which agents are working, and what’s ready for review.",
	},
	{
		name: "thread",
		title: "Agent threads",
		body: "Follow the commands an agent runs and the files it changes. Reply in the thread to guide the next step.",
	},
	{
		name: "files-edit",
		title: "File editor",
		body: "Browse the project tree and edit files alongside your conversation.",
	},
	{
		name: "terminal",
		title: "Terminal",
		body: "Run a command on the machine that holds the project. Your shell keeps running when your phone locks.",
	},
	{
		name: "inbox",
		title: "Inbox",
		body: "Find the requests that need your attention and jump back into the conversation.",
	},
	{
		name: "agents",
		title: "Agent settings",
		body: "Connect agents with your own accounts and choose when they have to ask for permission.",
	},
] as const;

export const workflow = [
	{
		title: "Pick up the bug",
		body: "An event disappears when the calendar goes offline. Create a card, add the steps to reproduce it, and hand it to Claude Code.",
	},
	{
		title: "Write a regression test",
		body: "While Claude traces the sync issue, ask Codex to write a test that creates an event offline and checks it after reconnecting.",
	},
	{
		title: "Review the fix",
		body: "Open the pull request to see which lines changed. Check that the new test passes before you merge the fix.",
	},
] as const;
