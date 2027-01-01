import { act, fireEvent, render } from "@testing-library/react-native";
import { PaperProvider } from "react-native-paper";
import "@/i18n";
import CoachScreen from "@/app/(app)/session/coach";
import SessionSetupScreen from "@/app/(app)/session/setup";
import SessionSummaryScreen from "@/app/(app)/session/summary";
import type { Piece } from "@/models/piece";
import type { ActiveSession, PlannedBlock } from "@/models/session";
import { lightTheme } from "@/theme";
import { writeActiveSession } from "@/utils/session-storage";
import { makePiece, makeSection } from "@/utils/test-factories";

const mockReplace = jest.fn();
const mockUsePiece = jest.fn();
const mockUsePiecesById = jest.fn();
const mockUsePiecesByState = jest.fn();
const mockUseAllSections = jest.fn();
const mockUser = { uid: "u1" };
let mockSession: ActiveSession;
let mockPieces: Record<string, Piece>;

jest.mock("expo-router", () => ({
	useFocusEffect: jest.fn(),
	useLocalSearchParams: () => ({}),
	useRouter: () => ({ push: jest.fn(), replace: mockReplace }),
}));
jest.mock("@/contexts/AuthContext", () => ({
	useAuth: () => ({ user: mockUser }),
}));
jest.mock("@/hooks/use-up-navigation", () => ({
	useUpNavigation: () => jest.fn(),
}));
jest.mock("@/hooks/use-session-presets", () => {
	const scratch = { id: "custom", lines: { repertoireLearning: 10 } };
	return {
		useSessionPresets: () => ({ presets: [], scratch, loading: false }),
	};
});
jest.mock("@/hooks/use-active-session", () => {
	const { useState } = require("react");
	return {
		useActiveSession: () => {
			const [session, setSession] = useState(mockSession);
			return { session, setSession, loaded: true };
		},
	};
});
jest.mock("@/hooks/use-coach-exit-guard", () => ({
	useCoachExitGuard: () => ({
		confirmVisible: false,
		dismissConfirm: jest.fn(),
	}),
}));
jest.mock("@/hooks/use-session-pause", () => ({ useSessionPause: jest.fn() }));
jest.mock("@/hooks/use-wake-lock", () => ({ useWakeLock: jest.fn() }));
jest.mock("@/hooks/use-section-state", () => ({
	useChangeSectionState: () => ({}),
}));
jest.mock("@/hooks/use-pieces", () => ({
	usePiece: (id: string) => mockUsePiece(id),
	usePiecesById: (ids: string[]) => mockUsePiecesById(ids),
	usePiecesByState: () => mockUsePiecesByState(),
	useUpdatePiece: () => ({ updatePiece: jest.fn() }),
}));
jest.mock("@/hooks/use-sections", () => ({
	useAllSections: (pieces: Piece[], loading: boolean) => ({
		plannablePieces: pieces,
		completePieces: pieces,
		sectionsRead: true,
		...mockUseAllSections(pieces, loading),
	}),
}));
jest.mock("@/hooks/use-techniques", () => ({
	useTechniquesByState: () => ({ techniques: [], loading: false }),
	useCurriculumTechniques: () => ({ techniques: [], failed: false }),
}));
jest.mock("@/hooks/use-last-practice-log", () => ({
	useTechniqueLogs: () => ({}),
}));
jest.mock("@/utils/session-storage", () => ({
	writeActiveSession: jest.fn().mockResolvedValue(undefined),
	clearActiveSession: jest.fn(),
}));
jest.mock("@/utils/session-cue", () => ({ playBlockEndCue: jest.fn() }));
jest.mock("@/components/practice/CoachShell", () => ({
	CoachShell: ({ children }: { children: React.ReactNode }) => children,
	formatMMSS: () => "0:00",
}));
jest.mock("@/components/practice/SightReadingBlockBody", () => ({
	SightReadingBlockBody: () => null,
}));
jest.mock("@/app/(app)/technique/[id]/practice", () => ({
	TechniquePracticeContent: () => null,
}));
jest.mock("@/components/technique/TechniqueCurriculumCard", () => ({
	TechniqueCurriculumCard: () => null,
}));
jest.mock("@/app/(app)/piece/[id]/practice", () => {
	const { Text } = require("react-native");
	const { useCoach } = require("@/contexts/CoachContext");
	return {
		PiecePracticeContent: ({ pieceId }: { pieceId: string }) => (
			<Text onPress={useCoach().saveAndNext}>{`Save ${pieceId}`}</Text>
		),
	};
});

function sessionOf(blocks: PlannedBlock[]): ActiveSession {
	const now = new Date().toISOString();
	return {
		plan: { totalMinutes: 10, blocks, generatedAt: now },
		startedAt: now,
		sessionId: "s1",
		currentBlockIndex: 0,
		blockStates: blocks.map((_, index) => ({
			index,
			status: "pending",
			elapsedSeconds: 0,
			extendMinutes: 0,
		})),
		sessionElapsedSeconds: 0,
		currentBlockStartedAt: now,
	};
}

const maintenance = (pieceId: string): PlannedBlock => ({
	kind: "repertoire-maintenance",
	allocatedMinutes: 5,
	pieceId,
});

beforeEach(() => {
	jest.useFakeTimers();
	jest.clearAllMocks();
	mockPieces = {
		first: makePiece({ id: "first", title: "Nocturne", durationSeconds: 240 }),
		second: makePiece({ id: "second", title: "Ballade" }),
	};
	mockUsePiece.mockImplementation((id: string) => ({
		piece: mockPieces[id],
		loading: false,
	}));
	mockUsePiecesById.mockImplementation((ids: string[]) => ({
		pieces: ids.map((id) => mockPieces[id]),
		loading: false,
	}));
	mockUseAllSections.mockReturnValue({ sections: [], loading: false });
});
afterEach(() => jest.useRealTimers());

it("asks for the current block's unknown duration, never the previous block's", async () => {
	mockSession = sessionOf([maintenance("first"), maintenance("second")]);
	const screen = await render(
		<PaperProvider theme={lightTheme}>
			<CoachScreen />
		</PaperProvider>,
	);

	expect(mockUsePiece).toHaveBeenLastCalledWith("first");
	await fireEvent.press(screen.getByText("Save first"));
	await act(async () => {});
	expect(screen.queryByText("Save first")).toBeNull();
	expect(screen.getByText("Save second")).toBeTruthy();
	expect(mockUsePiece).toHaveBeenLastCalledWith("second");
	expect(screen.queryByText(/Ballade/)).toBeNull();

	await fireEvent.press(screen.getByText("Save second"));
	await act(async () => {});
	expect(screen.getByText(/Ballade/)).toBeTruthy();
	expect(screen.queryByText(/Nocturne/)).toBeNull();
	expect(mockReplace).not.toHaveBeenCalled();
});

it("loads the summary's pieces and sections for this session only", async () => {
	mockSession = sessionOf([
		maintenance("second"),
		{ kind: "sight-reading", allocatedMinutes: 5 },
	]);
	await render(
		<PaperProvider theme={lightTheme}>
			<SessionSummaryScreen />
		</PaperProvider>,
	);

	expect(mockUsePiecesById).toHaveBeenLastCalledWith(["second"]);
	expect(mockUseAllSections).toHaveBeenLastCalledWith(
		[mockPieces.second],
		false,
	);
});

it("gives no section advice before the sections arrive, or for an incomplete list", async () => {
	mockPieces.first = makePiece({ id: "first", title: "Nocturne" });
	mockSession = sessionOf([maintenance("first")]);
	mockUseAllSections.mockReturnValue({ sections: [], loading: true });
	const view = () => (
		<PaperProvider theme={lightTheme}>
			<SessionSummaryScreen />
		</PaperProvider>
	);
	const screen = await render(view());
	expect(screen.queryByText(/Nocturne/)).toBeNull();
	expect(screen.getByText("Done")).toBeTruthy();

	mockUseAllSections.mockReturnValue({
		sections: [],
		loading: false,
		completePieces: [],
	});
	await screen.rerender(view());
	expect(screen.queryByText(/Nocturne/)).toBeNull();
	expect(screen.queryByRole("progressbar")).toBeNull();
	expect(screen.getByText("Done")).toBeTruthy();

	mockUseAllSections.mockReturnValue({ sections: [], loading: false });
	await screen.rerender(view());
	expect(screen.getByText(/Nocturne/)).toBeTruthy();
});

it("keeps the last preview startable while an added piece loads its sections", async () => {
	const first = [mockPieces.first];
	const sections = [
		makeSection({ id: "s1", pieceId: "first", label: "Exposition" }),
	];
	mockUsePiecesByState.mockReturnValue({ pieces: first, loading: false });
	mockUseAllSections.mockReturnValue({ sections, loading: false });
	const view = () => (
		<PaperProvider theme={lightTheme}>
			<SessionSetupScreen />
		</PaperProvider>
	);
	const screen = await render(view());
	expect(screen.getByText(/Nocturne/)).toBeTruthy();

	const both = [mockPieces.first, mockPieces.second];
	mockUsePiecesByState.mockReturnValue({ pieces: both, loading: false });
	mockUseAllSections.mockReturnValue({
		sections,
		loading: true,
		plannablePieces: first,
		sectionsRead: false,
	});
	await screen.rerender(view());
	expect(screen.getByText(/Nocturne/)).toBeTruthy();
	expect(screen.queryByText(/Ballade/)).toBeNull();
	await fireEvent.press(screen.getByText("Start session"));
	expect(writeActiveSession).toHaveBeenCalledWith(
		"u1",
		expect.objectContaining({
			plan: expect.objectContaining({
				blocks: [expect.objectContaining({ pieceId: "first" })],
			}),
		}),
	);

	(writeActiveSession as jest.Mock).mockClear();
	const second = [mockPieces.second];
	mockUsePiecesByState.mockReturnValue({ pieces: second, loading: false });
	mockUseAllSections.mockReturnValue({
		sections: [],
		loading: true,
		plannablePieces: [],
		sectionsRead: false,
	});
	await screen.rerender(view());
	await fireEvent.press(screen.getByText("Start session"));
	expect(writeActiveSession).not.toHaveBeenCalled();
});

it("replans from what is readable now while another piece loads", async () => {
	const first = [mockPieces.first];
	const both = [mockPieces.first, mockPieces.second];
	const passage = makeSection({ id: "s1", pieceId: "first" });
	const plannedSections = () =>
		(writeActiveSession as jest.Mock).mock.lastCall[1].plan.blocks.map(
			(block: PlannedBlock) => [block.pieceId, block.sectionIds],
		);
	const none: Piece[] = [];
	mockUsePiecesByState.mockReturnValue({ pieces: first, loading: false });
	mockUseAllSections.mockReturnValue({ sections: [], loading: false });
	const view = () => (
		<PaperProvider theme={lightTheme}>
			<SessionSetupScreen />
		</PaperProvider>
	);
	const screen = await render(view());
	const start = () => screen.getByRole("button", { name: "Start session" });
	expect(start()).toBeEnabled();

	mockUsePiecesByState.mockReturnValue({ pieces: both, loading: false });
	mockUseAllSections.mockReturnValue({
		sections: [passage],
		loading: true,
		plannablePieces: first,
		sectionsRead: false,
	});
	await screen.rerender(view());
	await fireEvent.press(start());
	expect(plannedSections()).toEqual([["first", ["s1"]]]);

	mockUseAllSections.mockReturnValue({
		sections: [],
		loading: true,
		plannablePieces: first,
		sectionsRead: false,
	});
	await screen.rerender(view());
	await fireEvent.press(start());
	expect(plannedSections()).toEqual([["first", null]]);

	(writeActiveSession as jest.Mock).mockClear();
	mockUseAllSections.mockReturnValue({
		sections: [],
		loading: true,
		plannablePieces: none,
		sectionsRead: false,
	});
	await screen.rerender(view());
	expect(screen.queryByText(/Nocturne/)).toBeNull();
	expect(screen.queryByText(/No pieces or techniques yet/)).toBeNull();
	expect(start()).toBeDisabled();
	await fireEvent.press(start());
	expect(writeActiveSession).not.toHaveBeenCalled();
});

it("leaves a piece with unreadable sections out of the plan without calling the library empty", async () => {
	const pieces = [mockPieces.first, mockPieces.second];
	const plannablePieces = [mockPieces.second];
	mockUsePiecesByState.mockReturnValue({ pieces, loading: false });
	mockUseAllSections.mockReturnValue({
		sections: [],
		loading: false,
		plannablePieces,
		sectionsRead: false,
	});
	const view = () => (
		<PaperProvider theme={lightTheme}>
			<SessionSetupScreen />
		</PaperProvider>
	);
	const screen = await render(view());
	expect(screen.getByText(/Ballade/)).toBeTruthy();
	expect(screen.queryByText(/Nocturne/)).toBeNull();

	const none: Piece[] = [];
	mockUseAllSections.mockReturnValue({
		sections: [],
		loading: false,
		plannablePieces: none,
		sectionsRead: false,
	});
	await screen.rerender(view());
	expect(screen.queryByText(/No pieces or techniques yet/)).toBeNull();
	expect(screen.getByRole("button", { name: "Start session" })).toBeDisabled();
});
