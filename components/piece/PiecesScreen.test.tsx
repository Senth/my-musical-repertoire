import { act, fireEvent, render } from "@testing-library/react-native";
import { PaperProvider } from "react-native-paper";
import PiecesScreen from "@/app/(app)/(tabs)/piece";
import i18n from "@/i18n";
import type { Piece, PieceState } from "@/models/piece";
import { lightTheme } from "@/theme";
import {
	DEFAULT_PIECE_FILTERS,
	type PieceFilters,
	UNSHELVED_PIECE_STATES,
} from "@/utils/list-filtering";
import { DEFAULT_PIECE_LIST_PREFS } from "@/utils/list-prefs";
import { makePiece } from "@/utils/test-factories";

const mockUsePiecesByState = jest.fn();
const mockUseHasAnyPiece = jest.fn();
const mockUsePieceScores = jest.fn();
const mockSetOptions = jest.fn();
let mockFabVisible = false;
let mockPrefs: typeof DEFAULT_PIECE_LIST_PREFS;

jest.mock("expo-router", () => ({
	useNavigation: () => ({ setOptions: mockSetOptions }),
	useRouter: () => ({ push: jest.fn() }),
}));
jest.mock("@/hooks/use-pieces", () => ({
	usePiecesByState: (states: PieceState[]) => mockUsePiecesByState(states),
	useHasAnyPiece: (enabled: boolean) => mockUseHasAnyPiece(enabled),
	useDeletePiece: () => ({ deletePiece: jest.fn() }),
}));
jest.mock("@/hooks/use-piece-scores", () => ({
	usePieceScores: (pieces: Piece[], loading: boolean) =>
		mockUsePieceScores(pieces, loading),
}));
jest.mock("@/hooks/use-list-prefs", () => ({
	useListPrefs: () => ({
		prefs: mockPrefs,
		setPrefs: jest.fn(),
		loaded: true,
	}),
}));
jest.mock("@/hooks/use-fab-style", () => ({ useFabStyleTabs: () => ({}) }));
jest.mock("@/hooks/use-fab-visible", () => ({
	useFabVisible: () => mockFabVisible,
}));
jest.mock("@/hooks/use-is-compact", () => ({ useIsCompact: () => false }));
jest.mock("@/components/ui/FilterSheet", () => ({ FilterSheet: () => null }));
jest.mock("@/components/ui/SortMenu", () => ({ SortMenu: () => null }));

const nocturne = makePiece({ id: "n", title: "Nocturne", state: "learning" });
const ballade = makePiece({ id: "b", title: "Ballade", state: "shelved" });
const withShelved: PieceState[] = [...UNSHELVED_PIECE_STATES, "shelved"];
const noPieces = i18n.t("screen.pieces.noPieces");
const noResults = i18n.t("screen.pieces.noResults");
const noMatchFilters = i18n.t("screen.pieces.noMatchFilters");

const screenUi = () => (
	<PaperProvider theme={lightTheme}>
		<PiecesScreen />
	</PaperProvider>
);

const setFilters = (filters: Partial<PieceFilters>) => {
	mockPrefs = {
		...DEFAULT_PIECE_LIST_PREFS,
		filters: { ...DEFAULT_PIECE_FILTERS, ...filters },
	};
};

beforeEach(() => {
	jest.clearAllMocks();
	mockFabVisible = false;
	setFilters({ states: UNSHELVED_PIECE_STATES });
	mockUsePiecesByState.mockReturnValue({ pieces: [nocturne], loading: false });
	mockUseHasAnyPiece.mockReturnValue(undefined);
	mockUsePieceScores.mockReturnValue({ scores: {}, ready: true });
});

it("shows the spinner on the first load only", async () => {
	mockUsePiecesByState.mockReturnValue({ pieces: [], loading: true });
	const screen = await render(screenUi());
	expect(screen.getByRole("progressbar")).toBeTruthy();
	expect(mockUsePieceScores).toHaveBeenLastCalledWith([], true);
});

it("keeps the list on screen while a newly ticked status loads", async () => {
	const screen = await render(screenUi());
	expect(mockUsePiecesByState).toHaveBeenLastCalledWith(UNSHELVED_PIECE_STATES);

	setFilters({ states: withShelved });
	mockUsePiecesByState.mockReturnValue({ pieces: [nocturne], loading: true });
	await screen.rerender(screenUi());
	expect(mockUsePiecesByState).toHaveBeenLastCalledWith(withShelved);
	expect(screen.getByText("Nocturne")).toBeTruthy();

	mockUsePiecesByState.mockReturnValue({
		pieces: [nocturne, ballade],
		loading: false,
	});
	await screen.rerender(screenUi());
	expect(screen.getByText("Nocturne")).toBeTruthy();
	expect(screen.getByText("Ballade")).toBeTruthy();
});

it("keeps the list on screen while the last loaded status is swapped for another", async () => {
	const screen = await render(screenUi());

	setFilters({ states: ["shelved"] });
	mockUsePiecesByState.mockReturnValue({ pieces: [nocturne], loading: true });
	await screen.rerender(screenUi());
	expect(screen.getByText("Nocturne")).toBeTruthy();

	mockUsePiecesByState.mockReturnValue({ pieces: [ballade], loading: false });
	await screen.rerender(screenUi());
	expect(screen.queryByText("Nocturne")).toBeNull();
	expect(screen.getByText("Ballade")).toBeTruthy();
});

it.each([
	[undefined, null],
	[null, null],
	[true, noMatchFilters],
	[false, noPieces],
])(
	"with no status ticked and hasAnyPiece %s shows %s",
	async (hasAny, text) => {
		setFilters({ states: [] });
		mockUsePiecesByState.mockReturnValue({ pieces: [], loading: false });
		mockUseHasAnyPiece.mockReturnValue(hasAny);
		const screen = await render(screenUi());

		expect(mockUseHasAnyPiece).toHaveBeenLastCalledWith(true);
		for (const message of [noPieces, noMatchFilters, noResults]) {
			expect(screen.queryAllByText(message)).toHaveLength(
				message === text ? 1 : 0,
			);
		}
	},
);

it("keeps loaded pieces, and never spins, when the existence check fails", async () => {
	mockUsePiecesByState.mockReturnValue({ pieces: [], loading: false });
	mockUseHasAnyPiece.mockReturnValue(null);
	const screen = await render(screenUi());
	expect(screen.queryByRole("progressbar")).toBeNull();

	mockUsePiecesByState.mockReturnValue({ pieces: [nocturne], loading: false });
	await screen.rerender(screenUi());
	expect(screen.getByText("Nocturne")).toBeTruthy();
});

it("keeps its own text for a search with no results", async () => {
	const screen = await render(screenUi());
	await fireEvent.changeText(
		screen.getByPlaceholderText(i18n.t("screen.pieces.searchPlaceholder")),
		"zzz",
	);
	expect(screen.getByText(noResults)).toBeTruthy();
	expect(mockUseHasAnyPiece).toHaveBeenLastCalledWith(false);
});

it("keeps the pill of a selected composer who has no loaded piece", async () => {
	setFilters({ composers: ["Erik Satie"] });
	mockUseHasAnyPiece.mockReturnValue(true);
	const screen = await render(screenUi());
	expect(screen.getByText("Erik Satie")).toBeTruthy();
});

it("keeps the empty state on screen while a status ticked from none loads", async () => {
	mockUseHasAnyPiece.mockImplementation((enabled) => enabled || undefined);
	setFilters({ states: [] });
	mockUsePiecesByState.mockReturnValue({ pieces: [], loading: false });
	const screen = await render(screenUi());
	expect(screen.getByText(noMatchFilters)).toBeTruthy();

	setFilters({ states: ["learning"] });
	mockUsePiecesByState.mockReturnValue({ pieces: [], loading: true });
	await screen.rerender(screenUi());
	expect(screen.getByText(noMatchFilters)).toBeTruthy();

	mockUsePiecesByState.mockReturnValue({ pieces: [nocturne], loading: false });
	await screen.rerender(screenUi());
	expect(screen.getByText("Nocturne")).toBeTruthy();
	expect(screen.queryByText(noMatchFilters)).toBeNull();
});

it("needs no existence check when the loaded pieces are only filtered out", async () => {
	setFilters({ composers: ["Erik Satie"] });
	const screen = await render(screenUi());
	expect(screen.getByText(noMatchFilters)).toBeTruthy();
	expect(mockUseHasAnyPiece).not.toHaveBeenCalledWith(true);
});

it("hides the Add piece button while Filters is open", async () => {
	mockFabVisible = true;
	const screen = await render(screenUi());
	const addPiece = { name: i18n.t("a11y.fab.addPiece") };
	expect(screen.getByRole("button", addPiece)).toBeTruthy();

	await act(async () =>
		mockSetOptions.mock.lastCall[0].headerRight().props.onOpenFilter(),
	);
	expect(screen.queryByRole("button", addPiece)).toBeNull();
});
