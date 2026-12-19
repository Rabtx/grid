export type View = "graph" | "pulse";
export const views: readonly View[] = ["graph", "pulse"];
export const stepInfo = [
	{
		key: "scope",
		title: "Confirm scope",
		seq: "01",
		short: "Requirement revision",
	},
	{
		key: "work",
		title: "Implement fix",
		seq: "02",
		short: "Contributor",
	},
	{
		key: "mobile",
		title: "Mobile check",
		seq: "03A",
		short: "Phone recording",
	},
	{
		key: "api",
		title: "API check",
		seq: "03B",
		short: "Server assertion",
	},
	{
		key: "review",
		title: "Human review",
		seq: "04",
		short: "Independent reviewer",
	},
	{
		key: "integration",
		title: "Integration",
		seq: "05",
		short: "Needs acceptance",
	},
] as const;
export const graphEdges = [
	"ApprovalImplementation",
	"CandidateMobileCheck",
	"CandidateApiCheck",
	"MobileEvidenceHumanReview",
	"ApiEvidenceHumanReview",
	"AcceptIntegration",
	"RequestChangesImplementation",
] as const;
export const examplePull = 184;
export const pullLabel = (number: number) => `PR #${number}`;
export const asset = (name: string) => "/grid2/blueprints/" + name + ".svg";
export const sampleStatus = [
	"approved",
	"submitted",
	"passed",
	"passed",
	"waiting",
	"blocked",
] as const;
