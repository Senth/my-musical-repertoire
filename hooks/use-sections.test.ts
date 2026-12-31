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

	const deliver = (pieceId: string, ...labels: string[]) =>
		act(() =>
			active.get(`users/${mockUid}/pieces/${pieceId}/sections`)?.({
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
	const labels = (sections: { label: string }[]) =>
		sections.map(({ label }) => label);

	beforeEach(() => {
		jest.clearAllMocks();
		mockUid = "u1";
		active = new Map();
		(onSnapshot as jest.Mock).mockImplementation(([path], onNext) => {
			active.set(path, onNext);
			return () => active.delete(path);
		});
	});

	it("follows the pieces loading flag and settles on an empty list", async () => {
		const { result, rerender } = await renderSections([], true);
		expect(result.current).toEqual({ sections: [], loading: true });

		await rerender({ ids: [], piecesLoading: false });
		expect(result.current).toEqual({ sections: [], loading: false });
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
