jest.mock("firebase/firestore", () => ({
	collection: jest.fn((_db, ...path: string[]) => path.join("/")),
	onSnapshot: jest.fn(),
	orderBy: jest.fn((...parts: unknown[]) => parts),
	query: jest.fn((...parts: unknown[]) => parts),
	where: jest.fn((...parts: unknown[]) => parts),
}));
jest.mock("@/config/firebase", () => ({ db: {}, auth: {} }));

let mockUid: string | null = "u1";
const mockUsers: Record<string, { uid: string }> = {
	u1: { uid: "u1" },
	u2: { uid: "u2" },
};
jest.mock("@/contexts/AuthContext", () => ({
	useAuth: () => ({ user: mockUid ? mockUsers[mockUid] : null }),
}));

import { act, renderHook } from "@testing-library/react-native";
import { onSnapshot } from "firebase/firestore";
import { makePiece } from "@/utils/test-factories";
import { useAllSections } from "./use-sections";

describe("useAllSections", () => {
	let active: Map<string, (snapshot: unknown) => void>;
	let failures: Map<string, (error: Error) => void>;

	const pathOf = (pieceId: string) =>
		`users/${mockUid}/pieces/${pieceId}/sections`;
	const deliver = (pieceId: string, ...labels: string[]) =>
		deliverFrom(false, pieceId, ...labels);
	const deliverFrom = (
		fromCache: boolean,
		pieceId: string,
		...labels: string[]
	) =>
		act(() =>
			active.get(pathOf(pieceId))?.({
				metadata: { fromCache },
				docs: labels.map((label, order) => ({
					id: label,
					data: () => ({ label, order, archived: false }),
				})),
			}),
		);
	const renderSections = (ids: string[], piecesLoading = false) =>
		renderHook(
			(props: { ids: string[]; piecesLoading: boolean }) =>
				useAllSections(
					props.ids.map((id) => makePiece({ id })),
					props.piecesLoading,
				),
			{ initialProps: { ids, piecesLoading } },
		);
	const ids = (pieces: { id?: string }[]) => pieces.map(({ id }) => id);
	const labels = (sections: { label: string }[]) =>
		sections.map(({ label }) => label);

	beforeEach(() => {
		jest.clearAllMocks();
		mockUid = "u1";
		active = new Map();
		failures = new Map();
		(onSnapshot as jest.Mock).mockImplementation(([path], ...args) => {
			const [onNext, onError] = args.filter((a) => typeof a === "function");
			active.set(path, onNext);
			failures.set(path, onError);
			return () => active.delete(path);
		});
	});

	it("follows the pieces loading flag and settles on an empty list", async () => {
		const { result, rerender } = await renderSections([], true);
		expect(result.current).toMatchObject({ sections: [], loading: true });

		await rerender({ ids: [], piecesLoading: false });
		expect(result.current).toMatchObject({ sections: [], loading: false });
		expect(onSnapshot).not.toHaveBeenCalled();
	});

	it("loads again when pieces arrive after an empty render, until every piece delivers", async () => {
		const { result, rerender } = await renderSections([]);
		expect(result.current.loading).toBe(false);

		await rerender({ ids: ["a", "b"], piecesLoading: false });
		expect(result.current.loading).toBe(true);
		await deliver("a", "a1");
		expect(result.current.loading).toBe(true);
		await deliver("b");
		expect(result.current.loading).toBe(false);
		expect(labels(result.current.sections)).toEqual(["a1"]);
	});

	it("loads while an added piece is missing its sections", async () => {
		const { result, rerender } = await renderSections(["a"]);
		await deliver("a", "a1");
		expect(result.current.loading).toBe(false);

		await rerender({ ids: ["a", "b"], piecesLoading: false });
		expect(result.current.loading).toBe(true);
		expect(labels(result.current.sections)).toEqual(["a1"]);
		await deliver("b", "b1");
		expect(result.current.loading).toBe(false);
		expect(labels(result.current.sections)).toEqual(["a1", "b1"]);
	});

	it("drops the sections of a piece that left, and reloads them if it returns", async () => {
		const { result, rerender } = await renderSections(["a", "b"]);
		await deliver("a", "a1");
		await deliver("b", "b1");

		await rerender({ ids: ["a"], piecesLoading: false });
		expect(labels(result.current.sections)).toEqual(["a1"]);
		expect(result.current.loading).toBe(false);

		await rerender({ ids: ["a", "b"], piecesLoading: false });
		expect(labels(result.current.sections)).toEqual(["a1"]);
		expect(result.current.loading).toBe(true);
	});

	it("settles a piece whose watch fails and keeps the other pieces' sections", async () => {
		const { result } = await renderSections(["a", "b"]);
		await deliver("a", "a1");

		await act(() =>
			failures.get(pathOf("b"))?.(new Error("permission-denied")),
		);
		expect(result.current).toMatchObject({
			loading: false,
			synced: false,
		});
		expect(labels(result.current.sections)).toEqual(["a1"]);
		expect(ids(result.current.readyPieces)).toEqual(["a"]);

		await act(() =>
			failures.get(pathOf("a"))?.(new Error("permission-denied")),
		);
		expect(labels(result.current.sections)).toEqual(["a1"]);
		expect(ids(result.current.readyPieces)).toEqual(["a"]);
	});

	it.each([
		["the server said it has none", false, [], ["a"]],
		["only an empty cache was read", true, [], []],
		["cached passages were read", true, ["a1"], ["a"]],
	])(
		"after a failed watch, when %s, ready pieces are right",
		async (_name, fromCache, delivered, ready) => {
			const { result } = await renderSections(["a"]);
			await deliverFrom(fromCache, "a", ...delivered);
			await act(() =>
				failures.get(pathOf("a"))?.(new Error("permission-denied")),
			);
			expect(ids(result.current.readyPieces)).toEqual(ready);
		},
	);

	it("counts a cached list as complete only once it holds every section of the piece", async () => {
		const piece = makePiece({ id: "a", sectionCount: 2 });
		const pieces = [piece];
		const { result } = await renderHook(() => useAllSections(pieces, false));
		expect(result.current.readyPieces).toEqual([]);
		expect(result.current.completePieces).toEqual([]);

		await deliverFrom(true, "a");
		expect(result.current.readyPieces).toEqual([piece]);
		expect(result.current.completePieces).toEqual([]);
		await deliverFrom(true, "a", "a1");
		expect(result.current.completePieces).toEqual([]);
		await deliverFrom(true, "a", "a1", "a2");
		expect(result.current.completePieces).toEqual([piece]);
		await deliver("a", "a1");
		expect(result.current.completePieces).toEqual([piece]);
	});

	it("has read every section only when no piece is pending, failed or short of its count", async () => {
		const pieces = [
			makePiece({ id: "a", sectionCount: 1 }),
			makePiece({ id: "b", state: "maintenance" }),
		];
		const { result } = await renderHook(() => useAllSections(pieces, false));
		await deliverFrom(true, "b");
		expect(result.current.sectionsRead).toBe(false);
		await deliverFrom(true, "a");
		expect(result.current.sectionsRead).toBe(false);
		await deliverFrom(true, "a", "a1");
		expect(result.current.sectionsRead).toBe(true);
		await deliver("a");
		expect(result.current.sectionsRead).toBe(true);
		await act(() =>
			failures.get(pathOf("b"))?.(new Error("permission-denied")),
		);
		expect(result.current.sectionsRead).toBe(false);
	});

	it("never counts an empty cached list as complete", async () => {
		const { result } = await renderSections(["a"]);
		await deliverFrom(true, "a");
		expect(result.current.completePieces).toEqual([]);
		await deliver("a");
		expect(ids(result.current.completePieces)).toEqual(["a"]);
	});

	it("keeps a confirmed list complete when only its sync status changes", async () => {
		const pieces = [makePiece({ id: "a", sectionCount: 2 })];
		const { result } = await renderHook(() => useAllSections(pieces, false));
		await deliver("a");
		await deliverFrom(true, "a");
		await deliverFrom(true, "a");
		expect(result.current.completePieces).toEqual(pieces);
		expect(result.current.synced).toBe(false);

		await deliverFrom(true, "a", "a1");
		expect(result.current.completePieces).toEqual([]);
		await deliverFrom(true, "a", "a1");
		expect(result.current.completePieces).toEqual([]);
	});

	it("keeps an unreadable piece plannable only where it is planned as a whole", async () => {
		const pieces = [
			makePiece({ id: "learning", state: "learning" }),
			makePiece({ id: "stabilizing", state: "stabilizing" }),
			makePiece({ id: "maintenance", state: "maintenance" }),
			makePiece({ id: "performance", state: "performance" }),
		];
		const { result } = await renderHook(() => useAllSections(pieces, false));
		expect(result.current.plannablePieces).toEqual([]);

		for (const { id = "" } of pieces) {
			await act(() =>
				failures.get(pathOf(id))?.(new Error("permission-denied")),
			);
		}
		expect(ids(result.current.plannablePieces)).toEqual([
			"maintenance",
			"performance",
		]);
		expect(result.current.readyPieces).toEqual([]);
	});

	it("shows cached sections but is synced only once the server confirms them", async () => {
		const { result } = await renderSections(["a"]);
		expect((onSnapshot as jest.Mock).mock.calls[0][1]).toEqual({
			includeMetadataChanges: true,
		});

		await deliverFrom(true, "a", "a1");
		expect(result.current).toMatchObject({ loading: false, synced: false });
		expect(labels(result.current.sections)).toEqual(["a1"]);

		await deliver("a", "a1");
		expect(result.current.synced).toBe(true);
	});

	it("never renders the previous account's sections", async () => {
		const renders: [string | null, string[], boolean][] = [];
		const pieces = [makePiece({ id: "a" })];
		const { rerender } = await renderHook(() => {
			const { sections, loading } = useAllSections(pieces, false);
			renders.push([mockUid, labels(sections), loading]);
		});
		await deliver("a", "a1");
		expect(renders.at(-1)).toEqual(["u1", ["a1"], false]);

		mockUid = "u2";
		await rerender(undefined);
		const switched = renders.filter(([uid]) => uid === "u2");
		expect(switched[0]).toEqual(["u2", [], true]);
		expect(switched.every(([, sections]) => sections.length === 0)).toBe(true);

		mockUid = null;
		await rerender(undefined);
		expect(renders.at(-1)).toEqual([null, [], false]);
		expect(active.size).toBe(0);
	});

	it("listens to sections only, keeps listeners for an equal list and unsubscribes", async () => {
		const { result, rerender, unmount } = await renderSections(["b", "a"]);
		await deliver("a", "a1");
		await deliver("b", "b1");
		const settled = result.current.sections;

		await rerender({ ids: ["a", "b"], piecesLoading: false });
		expect(result.current.sections).toBe(settled);
		expect(onSnapshot).toHaveBeenCalledTimes(2);
		expect([...active.keys()].sort()).toEqual([
			"users/u1/pieces/a/sections",
			"users/u1/pieces/b/sections",
		]);

		await unmount();
		expect(active.size).toBe(0);
	});
});
