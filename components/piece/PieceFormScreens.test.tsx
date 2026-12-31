import { fireEvent, render } from "@testing-library/react-native";
import type { ReactElement } from "react";
import { PaperProvider } from "react-native-paper";
import EditPieceScreen from "@/app/(app)/piece/[id]/edit";
import AddPieceScreen from "@/app/(app)/piece/add";
import i18n from "@/i18n";
import type { Piece, PieceState } from "@/models/piece";
import { lightTheme } from "@/theme";
import { makePiece } from "@/utils/test-factories";

const shelved = makePiece({
	id: "shelved",
	title: "Ballade",
	composer: "Chopin",
	collectionName: "Four Ballades",
	state: "shelved",
	targetTempoBpm: 72,
});
const onHold = makePiece({
	id: "hold",
	title: "Clair de lune",
	composer: "Debussy",
	collectionName: "Suite bergamasque",
	state: "on_hold",
});
const mockLibrary = [shelved, onHold];
const mockUpdatePiece = jest.fn();
let mockPiece: Piece | undefined;
let mockPieceLoading: boolean;

jest.mock("expo-router", () => ({
	useLocalSearchParams: () => ({ id: "shelved" }),
}));
jest.mock("@/hooks/use-auto-focus-on-mount", () => ({
	useAutoFocusOnMount: () => ({ current: null }),
}));
jest.mock("@/hooks/use-up-navigation", () => ({
	useUpNavigation: () => jest.fn(),
}));
jest.mock("@/hooks/use-pieces", () => ({
	usePiece: () => ({ piece: mockPiece, loading: mockPieceLoading }),
	usePiecesByState: (states: PieceState[]) => ({
		pieces: mockLibrary.filter((piece) => states.includes(piece.state)),
		loading: false,
	}),
	useAddPiece: () => ({ addPiece: jest.fn() }),
	useUpdatePiece: () => ({ updatePiece: mockUpdatePiece }),
}));

const inApp = (screen: ReactElement) => (
	<PaperProvider theme={lightTheme}>{screen}</PaperProvider>
);

beforeEach(() => {
	jest.clearAllMocks();
	mockPiece = shelved;
	mockPieceLoading = false;
});

it.each([
	["addPiece", <AddPieceScreen key="add" />],
	["editPiece", <EditPieceScreen key="edit" />],
])(
	"%s suggests from On hold pieces and not from Shelved ones",
	async (key, element) => {
		const screen = await render(inApp(element));
		const composer = screen.getByLabelText(
			i18n.t(`screen.${key}.composerLabel`),
		);
		const collection = screen.getByLabelText(
			i18n.t(`screen.${key}.collectionLabel`),
		);

		await fireEvent.changeText(composer, "Cho");
		expect(screen.queryByText("Chopin")).toBeNull();
		await fireEvent.changeText(composer, "Deb");
		expect(screen.getByText("Debussy")).toBeTruthy();

		await fireEvent.changeText(collection, "Four");
		expect(screen.queryByText("Four Ballades")).toBeNull();
		await fireEvent.changeText(collection, "Suite");
		expect(screen.getByText("Suite bergamasque")).toBeTruthy();
	},
);

it("fills in a Shelved piece once and keeps what the user typed", async () => {
	mockPiece = undefined;
	mockPieceLoading = true;
	const screen = await render(inApp(<EditPieceScreen />));
	const field = (name: string) =>
		screen.getByLabelText(i18n.t(`screen.editPiece.${name}Label`));
	expect(
		screen.queryByLabelText(i18n.t("screen.editPiece.titleLabel")),
	).toBeNull();
	expect(screen.queryByText(i18n.t("screen.editPiece.save"))).toBeNull();
	expect(screen.getByRole("progressbar")).toBeTruthy();

	mockPiece = shelved;
	mockPieceLoading = false;
	await screen.rerender(inApp(<EditPieceScreen />));
	expect(field("title").props.value).toBe("Ballade");
	expect(field("composer").props.value).toBe("Chopin");
	expect(field("collection").props.value).toBe("Four Ballades");
	expect(field("targetTempoBpm").props.value).toBe("72");

	await fireEvent.changeText(field("title"), "Ballade No. 1");
	mockPiece = { ...shelved, composer: "Frédéric Chopin" };
	await screen.rerender(inApp(<EditPieceScreen />));
	expect(field("title").props.value).toBe("Ballade No. 1");
	expect(field("composer").props.value).toBe("Chopin");

	mockPiece = undefined;
	await screen.rerender(inApp(<EditPieceScreen />));
	expect(field("title").props.value).toBe("Ballade No. 1");

	await fireEvent.press(screen.getByText(i18n.t("screen.editPiece.save")));
	expect(mockUpdatePiece).toHaveBeenCalledWith(
		"shelved",
		expect.objectContaining({ title: "Ballade No. 1", state: "shelved" }),
	);
});

it("says so when the piece to edit does not exist", async () => {
	mockPiece = undefined;
	const screen = await render(inApp(<EditPieceScreen />));
	expect(
		screen.getByText(i18n.t("screen.pieceDetail.pieceNotFound")),
	).toBeTruthy();
	expect(screen.queryByText(i18n.t("screen.editPiece.save"))).toBeNull();
});
