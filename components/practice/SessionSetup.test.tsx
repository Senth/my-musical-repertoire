import { act, fireEvent, render } from "@testing-library/react-native";
import { onSnapshot } from "firebase/firestore";
import { PaperProvider } from "react-native-paper";
import "@/i18n";
import SessionSetupScreen from "@/app/(app)/session/setup";
import type { Piece } from "@/models/piece";
import type { PlannedBlock } from "@/models/session";
import type { PresetLines } from "@/models/session-preset";
import type { TechniqueItem } from "@/models/technique";
import { lightTheme } from "@/theme";
import { writeActiveSession } from "@/utils/session-storage";
import { makePiece } from "@/utils/test-factories";

const mockUser = { uid: "u1" };
let mockPieces: Piece[];
let mockTechniques: TechniqueItem[];
let mockScratch: { id: string; lines: PresetLines };
let watches: Record<
	string,
	{ next: (snap: unknown) => void; fail: (error: Error) => void }
>;

jest.mock("expo-router", () => ({
	useLocalSearchParams: () => ({}),
	useRouter: () => ({ push: jest.fn(), replace: jest.fn() }),
}));
jest.mock("@/config/firebase", () => ({ db: {}, auth: {} }));
jest.mock("firebase/firestore", () => ({
	...jest.requireActual("firebase/firestore"),
	collection: (_db: unknown, ...path: string[]) => path[3],
	onSnapshot: jest.fn(),
	orderBy: jest.fn(),
	query: (pieceId: string) => pieceId,
	where: jest.fn(),
}));
jest.mock("@/contexts/AuthContext", () => ({
	useAuth: () => ({ user: mockUser }),
}));
jest.mock("@/hooks/use-up-navigation", () => ({
	useUpNavigation: () => jest.fn(),
}));
jest.mock("@/hooks/use-session-presets", () => ({
	useSessionPresets: () => ({
		presets: [],
		scratch: mockScratch,
		loading: false,
	}),
}));
jest.mock("@/hooks/use-pieces", () => ({
	usePiecesByState: () => ({ pieces: mockPieces, loading: false }),
}));
jest.mock("@/hooks/use-techniques", () => ({
	useTechniquesByState: () => ({ techniques: mockTechniques, loading: false }),
}));
jest.mock("@/utils/session-storage", () => ({
	writeActiveSession: jest.fn().mockResolvedValue(undefined),
}));

const NO_CONTENT = /No pieces or techniques yet/;
const PRACTICED_TODAY = /practiced today/;

const view = () => (
	<PaperProvider theme={lightTheme}>
		<SessionSetupScreen />
	</PaperProvider>
);

async function deliver(
	pieceId: string,
	states: string[] = [],
	fromCache = false,
) {
	await act(async () =>
		watches[pieceId].next({
			docs: states.map((state, order) => ({
				id: `${pieceId}-${order}`,
				data: () => ({ label: `Passage ${order}`, order, state }),
			})),
			metadata: { fromCache },
		}),
	);
}

async function fail(pieceId: string) {
	await act(async () => watches[pieceId].fail(new Error("permission-denied")));
}

const maintenancePiece = (id: string, minutes: number, daysAgo: number) =>
	makePiece({
		id,
		title: id,
		state: "maintenance",
		durationSeconds: (minutes / 1.2) * 60,
		lastPracticed: new Date(Date.now() - daysAgo * 86_400_000),
	});

const savedBlocks = () =>
	(writeActiveSession as jest.Mock).mock.lastCall[1].plan.blocks.map(
		(block: PlannedBlock) => [block.kind, block.pieceId],
	);

beforeEach(() => {
	jest.clearAllMocks();
	watches = {};
	mockTechniques = [];
	(onSnapshot as jest.Mock).mockImplementation(
		(pieceId, _options, next, failed) => {
			watches[pieceId] = { next, fail: failed };
			return jest.fn();
		},
	);
});

describe("the oversized-piece offer", () => {
	const short = maintenancePiece("Short", 24, 5);
	const long = maintenancePiece("Long", 34, 60);
	const stabilizing = (id: string) =>
		makePiece({ id, title: id, state: "stabilizing" });
	const box = (screen: Awaited<ReturnType<typeof render>>, title: string) =>
		screen.getByRole("checkbox", { name: new RegExp(title) });

	it("applies a tick only to the offered piece and minutes the user saw", async () => {
		mockScratch = {
			id: "custom",
			lines: { repertoireStabilizing: 10, repertoireMaintenance: 10 },
		};
		mockPieces = [short, stabilizing("Etude")];
		const screen = await render(view());
		await deliver("Short");
		await deliver("Etude");
		await fireEvent.press(box(screen, "Short"));
		expect(box(screen, "Short")).toBeChecked();

		mockPieces = [short, stabilizing("Prelude")];
		await screen.rerender(view());
		expect(box(screen, "Short")).not.toBeChecked();
		await fireEvent.press(screen.getByText("Start session"));
		expect(writeActiveSession).not.toHaveBeenCalled();
	});

	it("shows a different piece's offer unticked and leaves it out of the session", async () => {
		mockScratch = {
			id: "custom",
			lines: { sightReading: 5, repertoireMaintenance: 10 },
		};
		mockPieces = [short];
		const screen = await render(view());
		await deliver("Short");
		await fireEvent.press(box(screen, "Short"));
		await fireEvent.press(screen.getByText("Start session"));
		expect(savedBlocks()).toEqual([
			["sight-reading", undefined],
			["repertoire-maintenance", "Short"],
		]);

		mockPieces = [short, long];
		await screen.rerender(view());
		expect(box(screen, "Short")).toBeChecked();
		await deliver("Long");
		expect(box(screen, "Long")).not.toBeChecked();
		await fireEvent.press(screen.getByText("Start session"));
		expect(savedBlocks()).toEqual([["sight-reading", undefined]]);

		await fireEvent.press(box(screen, "Long"));
		expect(box(screen, "Long")).toBeChecked();
		await fireEvent.press(screen.getByText("Start session"));
		expect(savedBlocks()).toEqual([
			["sight-reading", undefined],
			["repertoire-maintenance", "Long"],
		]);
		await fireEvent.press(box(screen, "Long"));
		expect(box(screen, "Long")).not.toBeChecked();
	});

	it("starts unticked after the preset changes", async () => {
		mockScratch = { id: "custom", lines: { repertoireMaintenance: 10 } };
		mockPieces = [short];
		const screen = await render(view());
		await deliver("Short");
		await fireEvent.press(box(screen, "Short"));

		mockScratch = {
			id: "custom",
			lines: { sightReading: 5, repertoireMaintenance: 10 },
		};
		await screen.rerender(view());
		expect(box(screen, "Short")).not.toBeChecked();
	});
});

describe("the empty and practiced-today texts", () => {
	it("wait until a Maintenance piece's passages are read on a Stabilizing-only preset", async () => {
		mockScratch = { id: "custom", lines: { repertoireStabilizing: 10 } };
		mockPieces = [
			maintenancePiece("Invention", 5, 5),
			makePiece({
				id: "Etude",
				state: "stabilizing",
				lastPracticed: new Date(),
			}),
		];
		const screen = await render(view());
		await deliver("Etude");
		await deliver("Invention");
		expect(screen.getByText(NO_CONTENT)).toBeTruthy();
		expect(screen.getByText(PRACTICED_TODAY)).toBeTruthy();

		await deliver("Invention", ["learning"]);
		expect(screen.queryByText(NO_CONTENT)).toBeNull();
		expect(screen.getByText(/Passage 0/)).toBeTruthy();

		await deliver("Invention");
		mockPieces = [...mockPieces, maintenancePiece("Added", 5, 5)];
		await screen.rerender(view());
		expect(screen.queryByText(NO_CONTENT)).toBeNull();
		expect(screen.queryByText(PRACTICED_TODAY)).toBeNull();

		await fail("Added");
		expect(screen.queryByText(NO_CONTENT)).toBeNull();
		expect(screen.queryByText(PRACTICED_TODAY)).toBeNull();
		expect(
			screen.getByRole("button", { name: "Start session" }),
		).toBeDisabled();
	});

	it("wait when the cache is missing passages the piece is known to have", async () => {
		mockScratch = { id: "custom", lines: { repertoireStabilizing: 10 } };
		mockPieces = [{ ...maintenancePiece("Invention", 5, 5), sectionCount: 1 }];
		const screen = await render(view());
		await deliver("Invention", [], true);
		expect(screen.queryByText(NO_CONTENT)).toBeNull();

		mockPieces = [{ ...mockPieces[0], sectionCount: 0 }];
		await screen.rerender(view());
		expect(screen.getByText(NO_CONTENT)).toBeTruthy();
	});

	it("never says technique minutes moved to repertoire that could not be read", async () => {
		mockScratch = {
			id: "custom",
			lines: { technique: 5, repertoireLearning: 10 },
		};
		mockTechniques = [
			{
				id: "scale",
				userId: "u1",
				title: "C major scale",
				state: "active",
				type: "scale",
				dateIntroduced: new Date(),
				lastPracticedAt: new Date(),
			},
		];
		mockPieces = [makePiece({ id: "Etude", state: "learning" })];
		const screen = await render(view());
		await fail("Etude");
		expect(screen.queryByText(PRACTICED_TODAY)).toBeNull();
	});

	it("keep a due run-through startable when its passages cannot be read", async () => {
		mockScratch = { id: "custom", lines: { repertoireMaintenance: 10 } };
		mockPieces = [maintenancePiece("Invention", 5, 5)];
		const screen = await render(view());
		await fail("Invention");
		await fireEvent.press(screen.getByText("Start session"));
		expect(savedBlocks()).toEqual([["repertoire-maintenance", "Invention"]]);
	});
});
