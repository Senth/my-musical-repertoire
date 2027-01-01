import { act, fireEvent, render, waitFor } from "@testing-library/react-native";
import { onSnapshot } from "firebase/firestore";
import { PaperProvider } from "react-native-paper";
import "@/i18n";
import OverviewScreen from "@/app/(app)/(tabs)/overview";
import TechniquesScreen from "@/app/(app)/(tabs)/technique";
import SightReadingHistoryScreen from "@/app/(app)/sight-reading/history";
import type { Piece } from "@/models/piece";
import type { TechniqueItem } from "@/models/technique";
import { darkTheme, lightTheme } from "@/theme";
import type { TechniqueFilters } from "@/utils/list-filtering";
import { makePiece } from "@/utils/test-factories";

const mockPush = jest.fn();
const mockProgress = jest.fn((_scope: unknown, _range: unknown) => ({
	series: [],
	loading: false,
	error: null,
}));
jest.mock("@/hooks/use-progress-series", () => ({
	useProgressSeries: (scope: unknown, range: unknown) =>
		mockProgress(scope, range),
}));
const mockBack = jest.fn();
const mockSetOptions = jest.fn();
const mockUser = { uid: "u" };
let mockSectionsUnreadable = false;
let mockCompact = true;
let mockFabVisible = false;
let mockTechniques: TechniqueItem[] = [];
let mockFilters: TechniqueFilters | undefined;
let mockLoading = false;
let mockSectionsLoading = false;
let mockPieces: Piece[] = [];
let mockPiecesLoading = false;
let mockPlannablePieces: Piece[] | undefined;
let mockAnyPiece: boolean | null | undefined = false;
let mockHasPracticedPiece: boolean | null | undefined = false;
const mockHasAnyPiece = jest.fn((enabled: boolean) =>
	enabled ? mockAnyPiece : undefined,
);
let mockHasAny: boolean | undefined = true;
let mockHasPracticedTechnique: boolean | undefined = false;
let mockInstallPromptAvailable = false;
let mockInstallDismissed = true;
const mockHasAnyTechnique = jest.fn((enabled: boolean) =>
	enabled ? mockHasAny : undefined,
);

jest.mock("expo-router", () => ({
	useRouter: () => ({ push: mockPush, canGoBack: () => true, back: mockBack }),
	useNavigation: () => ({ setOptions: mockSetOptions }),
	useFocusEffect: (effect: () => undefined | (() => void)) => {
		jest
			.requireActual<typeof import("react")>("react")
			.useEffect(effect, [effect]);
	},
}));
jest.mock("expo-router/js-tabs", () => ({
	useBottomTabBarHeight: () => 0,
}));
jest.mock("@/contexts/AuthContext", () => ({
	useAuth: () => ({ user: mockUser }),
}));
jest.mock("@/hooks/use-techniques", () => ({
	useTechniquesByState: () => ({
		techniques: mockTechniques,
		loading: mockLoading,
	}),
	useTechniquesByType: () => ({ techniques: [], loading: false }),
	useHasAnyTechnique: (enabled: boolean) => mockHasAnyTechnique(enabled),
	useHasPracticedTechnique: () => mockHasPracticedTechnique,
	useDeleteTechnique: () => ({ deleteTechnique: jest.fn() }),
}));
jest.mock("@/hooks/use-pieces", () => ({
	PRACTICED_PIECE_STATES: [],
	usePiecesByState: () => ({ pieces: mockPieces, loading: mockPiecesLoading }),
	useHasAnyPiece: (enabled: boolean) => mockHasAnyPiece(enabled),
	useHasPracticedPiece: () => mockHasPracticedPiece,
}));
jest.mock("@/config/firebase", () => ({ db: {}, auth: {} }));
jest.mock("firebase/firestore", () => ({
	...jest.requireActual("firebase/firestore"),
	collection: jest.fn(),
	onSnapshot: jest.fn(),
	orderBy: jest.fn(),
	query: jest.fn(),
	where: jest.fn(),
}));
jest.mock("@/hooks/use-sections", () => ({
	useAllSections: (pieces: Piece[], loading: boolean) =>
		mockSectionsUnreadable
			? jest
					.requireActual<typeof import("@/hooks/use-sections")>(
						"@/hooks/use-sections",
					)
					.useAllSections(pieces, loading)
			: {
					sections: [],
					plannablePieces: mockPlannablePieces ?? pieces,
					sectionsRead: !mockPlannablePieces,
					loading: mockSectionsLoading,
				},
}));
jest.mock("@/hooks/use-session-presets", () => ({
	useSessionPresets: () => ({ presets: [], scratch: null, loading: false }),
	useSessionPresetActions: () => ({
		addPreset: jest.fn(),
		deletePreset: jest.fn(),
	}),
}));
jest.mock("@/hooks/use-install-prompt", () => ({
	useInstallPrompt: () => ({
		promptAvailable: mockInstallPromptAvailable,
		standalone: false,
	}),
}));
jest.mock("@/hooks/use-fab-visible", () => ({
	useFabVisible: () => mockFabVisible,
}));
jest.mock("@/hooks/use-fab-style", () => ({ useFabStyleTabs: () => ({}) }));
jest.mock("@/hooks/use-is-compact", () => ({
	useIsCompact: () => mockCompact,
}));
jest.mock("@/hooks/use-page-inset", () => ({
	usePageInset: () => {
		const { inset } = jest.requireActual("@/theme/tokens");
		return mockCompact ? inset.compact : inset.roomy;
	},
}));
jest.mock("@/hooks/use-list-prefs", () => ({
	useListPrefs: (
		defaults: typeof import("@/utils/list-prefs").DEFAULT_TECHNIQUE_LIST_PREFS,
	) => ({
		prefs: mockFilters ? { ...defaults, filters: mockFilters } : defaults,
		setPrefs: jest.fn(),
	}),
}));
jest.mock("@/utils/session-storage", () => ({
	readActiveSession: jest.fn().mockResolvedValue(null),
	readInstallPromptDismissed: jest.fn(() =>
		Promise.resolve(mockInstallDismissed),
	),
}));
jest.mock("@/hooks/use-sight-reading-logs", () => ({
	fetchLastSightReading: jest.fn().mockResolvedValue(null),
}));
jest.mock("@/hooks/use-sight-reading-history", () => ({
	useSightReadingHistory: () => ({
		entries: [],
		loading: false,
		hasMore: false,
		error: null,
		loadMore: jest.fn(),
	}),
}));

beforeEach(() => {
	jest.clearAllMocks();
	mockSectionsUnreadable = false;
	mockCompact = true;
	mockFabVisible = false;
	mockFilters = undefined;
	mockLoading = false;
	mockSectionsLoading = false;
	mockPieces = [];
	mockPlannablePieces = undefined;
	mockPiecesLoading = false;
	mockAnyPiece = false;
	mockHasPracticedPiece = false;
	mockHasAny = true;
	mockHasPracticedTechnique = false;
	mockInstallPromptAvailable = false;
	mockInstallDismissed = true;
	mockTechniques = [
		{
			id: "scale",
			userId: "u",
			title: "C major scale",
			state: "active",
			type: "scale",
			dateIntroduced: new Date(),
		},
	];
});

it.each([
	[true, lightTheme],
	[false, darkTheme],
] as const)(
	"keeps technique history available with populated, searched, filtered and empty lists",
	async (compact, theme) => {
		mockCompact = compact;
		const screen = await render(
			<PaperProvider theme={theme}>
				<TechniquesScreen />
			</PaperProvider>,
		);
		await waitFor(() => expect(screen.getByText("Not read yet")).toBeTruthy());
		await fireEvent.press(
			screen.getByRole("link", { name: "Sight-reading history" }),
		);
		expect(mockPush).toHaveBeenCalledWith("/sight-reading/history");
		await fireEvent.changeText(
			screen.getByPlaceholderText("Search techniques..."),
			"no matching technique",
		);
		expect(screen.queryByText("C major scale")).toBeNull();
		expect(
			screen.getByRole("link", { name: "Sight-reading history" }),
		).toBeTruthy();
		await fireEvent.changeText(
			screen.getByPlaceholderText("Search techniques..."),
			"",
		);
		mockFilters = { states: ["retired"], types: [] };
		await screen.rerender(
			<PaperProvider theme={theme}>
				<TechniquesScreen />
			</PaperProvider>,
		);
		expect(screen.queryByText("C major scale")).toBeNull();
		expect(
			screen.getByRole("link", { name: "Sight-reading history" }),
		).toBeTruthy();
		mockTechniques = [];
		mockHasAny = false;
		await screen.rerender(
			<PaperProvider theme={theme}>
				<TechniquesScreen />
			</PaperProvider>,
		);
		expect(screen.getByRole("button", { name: "Add technique" })).toBeTruthy();
		await fireEvent.press(
			screen.getByRole("link", { name: "Sight-reading history" }),
		);
		expect(mockPush).toHaveBeenCalledTimes(2);
	},
);

it("keeps settled technique rows through Status changes and waits for the empty-library probe", async () => {
	mockLoading = true;
	const view = () => (
		<PaperProvider theme={lightTheme}>
			<TechniquesScreen />
		</PaperProvider>
	);
	const screen = await render(view());
	expect(screen.getByRole("progressbar")).toBeTruthy();
	mockLoading = false;
	await screen.rerender(view());
	expect(screen.getByText("C major scale")).toBeTruthy();

	mockFilters = { states: ["retired"], types: [] };
	mockLoading = true;
	await screen.rerender(view());
	expect(screen.getByText("C major scale")).toBeTruthy();
	expect(screen.queryByRole("progressbar")).toBeNull();
	expect(mockHasAnyTechnique).toHaveBeenLastCalledWith(false);

	mockTechniques = [];
	mockLoading = false;
	mockHasAny = undefined;
	await screen.rerender(view());
	expect(mockHasAnyTechnique).toHaveBeenLastCalledWith(true);
	expect(screen.queryByText("No techniques yet")).toBeNull();
	expect(screen.queryByText("No techniques match your filters")).toBeNull();

	mockHasAny = true;
	mockFilters = { states: [], types: [] };
	await screen.rerender(view());
	expect(screen.getByText("No techniques match your filters")).toBeTruthy();
	expect(screen.queryByText("No techniques yet")).toBeNull();

	mockHasAny = false;
	await screen.rerender(view());
	expect(screen.getByRole("button", { name: "Add technique" })).toBeTruthy();
});

it("hides the Add technique button while Filters is open", async () => {
	mockFabVisible = true;
	const screen = await render(
		<PaperProvider theme={lightTheme}>
			<TechniquesScreen />
		</PaperProvider>,
	);
	const addTechnique = { name: "Add technique" };
	expect(screen.getAllByRole("button", addTechnique)).not.toHaveLength(0);

	await act(async () =>
		mockSetOptions.mock.lastCall[0].headerRight().props.onOpenFilter(),
	);
	expect(screen.queryAllByRole("button", addTechnique)).toHaveLength(0);
});

it.each([lightTheme, darkTheme])(
	"opens history from Overview and returns through stack back",
	async (theme) => {
		const screen = await render(
			<PaperProvider theme={theme}>
				<OverviewScreen />
			</PaperProvider>,
		);
		await waitFor(() => expect(screen.getByText("Not read yet")).toBeTruthy());
		expect(screen.getByText("See all techniques")).toBeTruthy();
		await fireEvent.press(
			screen.getByRole("link", { name: "Sight-reading history" }),
		);
		expect(mockPush).toHaveBeenCalledWith("/sight-reading/history");
		await screen.unmount();
		const history = await render(
			<PaperProvider theme={theme}>
				<SightReadingHistoryScreen />
			</PaperProvider>,
		);
		expect(mockProgress).toHaveBeenLastCalledWith(
			{ type: "sight-reading" },
			"3m",
		);
		await fireEvent.press(history.getByRole("button", { name: "Back" }));
		expect(mockBack).toHaveBeenCalledTimes(1);
	},
);

it("keeps Overview content while a new piece loads its sections", async () => {
	mockSectionsLoading = true;
	const view = () => (
		<PaperProvider theme={lightTheme}>
			<OverviewScreen />
		</PaperProvider>
	);
	const screen = await render(view());
	expect(screen.queryByText("See all techniques")).toBeNull();

	mockSectionsLoading = false;
	await screen.rerender(view());
	expect(screen.getByText("See all techniques")).toBeTruthy();

	mockSectionsLoading = true;
	await screen.rerender(view());
	expect(screen.getByText("See all techniques")).toBeTruthy();
});

it("waits for the library check, then links to an On hold library without the add-a-piece text", async () => {
	const addPiece = "Start by adding a piece to your repertoire.";
	mockPiecesLoading = true;
	mockAnyPiece = undefined;
	const view = () => (
		<PaperProvider theme={lightTheme}>
			<OverviewScreen />
		</PaperProvider>
	);
	const screen = await render(view());
	expect(mockHasAnyPiece).toHaveBeenLastCalledWith(false);
	expect(screen.queryByText("See all techniques")).toBeNull();

	mockPiecesLoading = false;
	await screen.rerender(view());
	expect(mockHasAnyPiece).toHaveBeenLastCalledWith(true);
	expect(screen.queryByText("See all techniques")).toBeNull();
	expect(screen.queryByText(addPiece)).toBeNull();

	mockAnyPiece = true;
	await screen.rerender(view());
	expect(screen.getByText("See all pieces")).toBeTruthy();
	expect(screen.queryByText(addPiece)).toBeNull();

	mockAnyPiece = false;
	await screen.rerender(view());
	expect(screen.getByText(addPiece)).toBeTruthy();
	expect(screen.queryByText("See all pieces")).toBeNull();

	mockPieces = [makePiece({ id: "piece", title: "Invention" })];
	await screen.rerender(view());
	expect(mockHasAnyPiece).toHaveBeenLastCalledWith(false);
	expect(screen.getByText("See all pieces")).toBeTruthy();
	expect(screen.queryByText(addPiece)).toBeNull();
});

it("keeps Overview on screen while the last practiced-state piece goes On hold", async () => {
	mockPieces = [makePiece({ id: "piece", title: "Invention" })];
	const view = () => (
		<PaperProvider theme={lightTheme}>
			<OverviewScreen />
		</PaperProvider>
	);
	const screen = await render(view());
	expect(screen.getByText("See all pieces")).toBeTruthy();

	mockPieces = [];
	mockAnyPiece = undefined;
	await screen.rerender(view());
	expect(screen.getByText("See all techniques")).toBeTruthy();
	expect(screen.queryByText("See all pieces")).toBeNull();
	expect(
		screen.queryByText("Start by adding a piece to your repertoire."),
	).toBeNull();

	mockAnyPiece = true;
	await screen.rerender(view());
	expect(screen.getByText("See all pieces")).toBeTruthy();
});

it("claims neither an empty library nor a filled one when the library checks fail", async () => {
	mockAnyPiece = null;
	mockHasPracticedPiece = null;
	const screen = await render(
		<PaperProvider theme={lightTheme}>
			<OverviewScreen />
		</PaperProvider>,
	);
	expect(screen.getByText("See all techniques")).toBeTruthy();
	expect(screen.queryByText("See all pieces")).toBeNull();
	expect(
		screen.queryByText("Start by adding a piece to your repertoire."),
	).toBeNull();
});

it("leaves a piece with unreadable sections out of the suggestions, and claims nothing in its place", async () => {
	const readable = makePiece({ id: "readable", title: "Nocturne" });
	mockPieces = [makePiece({ id: "unreadable", title: "Invention" }), readable];
	mockPlannablePieces = [readable];
	const view = () => (
		<PaperProvider theme={lightTheme}>
			<OverviewScreen />
		</PaperProvider>
	);
	const screen = await render(view());
	expect(screen.getByText("Nocturne")).toBeTruthy();
	expect(screen.queryByText("Invention")).toBeNull();

	const emptyTexts =
		/Start by adding a piece|practiced all your pieces|pieces are in maintenance/;
	for (const ready of [
		[],
		[makePiece({ id: "readable", lastPracticed: new Date() })],
		[makePiece({ id: "readable", state: "maintenance" })],
	]) {
		mockPlannablePieces = ready;
		await screen.rerender(view());
		expect(screen.getByText("See all pieces")).toBeTruthy();
		expect(screen.queryByText(emptyTexts)).toBeNull();
	}
});

it("suggests a due run-through when the only piece's sections cannot be read", async () => {
	mockSectionsUnreadable = true;
	(onSnapshot as jest.Mock).mockImplementation(
		(_query, _options, _next, fail) => {
			fail(new Error("permission-denied"));
			return jest.fn();
		},
	);
	mockPieces = [
		makePiece({ id: "due", title: "Invention", state: "maintenance" }),
	];
	const screen = await render(
		<PaperProvider theme={lightTheme}>
			<OverviewScreen />
		</PaperProvider>,
	);
	expect(screen.getByText("Invention")).toBeTruthy();
	expect(screen.queryByText(/pieces are in maintenance/)).toBeNull();
});

it("waits for the practiced-piece check", async () => {
	mockHasPracticedPiece = undefined;
	const screen = await render(
		<PaperProvider theme={lightTheme}>
			<OverviewScreen />
		</PaperProvider>,
	);
	expect(screen.queryByText("See all techniques")).toBeNull();
});

it.each([
	["an On hold or Shelved piece", true, false],
	["a retired technique", false, true],
])(
	"preserves install eligibility when only %s was practiced",
	async (_, piece, technique) => {
		mockTechniques = [];
		mockAnyPiece = piece;
		mockHasPracticedPiece = piece;
		mockHasPracticedTechnique = technique;
		mockInstallPromptAvailable = true;
		mockInstallDismissed = false;
		const screen = await render(
			<PaperProvider theme={lightTheme}>
				<OverviewScreen />
			</PaperProvider>,
		);

		await waitFor(() =>
			expect(screen.getByText("Install Repertoire")).toBeTruthy(),
		);
	},
);
