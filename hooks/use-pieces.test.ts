jest.mock("firebase/firestore", () => ({
	addDoc: jest.fn(),
	collection: jest.fn((_db, ...path: string[]) => path.join("/")),
	deleteDoc: jest.fn(),
	doc: jest.fn((_db, ...path: string[]) => path.join("/")),
	documentId: jest.fn(() => "__name__"),
	getDocs: jest.fn(),
	limit: jest.fn((count: number) => `limit ${count}`),
	onSnapshot: jest.fn(),
	query: jest.fn((...parts: unknown[]) => parts),
	updateDoc: jest.fn(),
	where: jest.fn((...parts: unknown[]) => parts),
}));
jest.mock("@/config/firebase", () => ({ db: {}, auth: {} }));

let mockUid: string | null = "u1";
jest.mock("@/contexts/AuthContext", () => ({
	useAuth: () => ({ user: mockUid ? { uid: mockUid } : null }),
}));

import { act, renderHook } from "@testing-library/react-native";
import { onSnapshot } from "firebase/firestore";
import type { PieceState } from "@/models/piece";
import { UNSHELVED_PIECE_STATES } from "@/utils/list-filtering";
import {
	fromFirestore,
	PRACTICED_PIECE_STATES,
	useHasAnyPiece,
	useHasPracticedPiece,
	usePiece,
	usePiecesById,
	usePiecesByState,
} from "./use-pieces";

describe("fromFirestore durationSeconds mapping", () => {
	it("maps a present durationSeconds through", () => {
		const piece = fromFirestore(
			"id1",
			{ title: "A", composer: "C", durationSeconds: 240 },
			"user1",
		);
		expect(piece.durationSeconds).toBe(240);
	});

	it("maps an explicit null durationSeconds to null", () => {
		const piece = fromFirestore(
			"id1",
			{ title: "A", composer: "C", durationSeconds: null },
			"user1",
		);
		expect(piece.durationSeconds).toBeNull();
	});

	it("defaults a missing durationSeconds to null", () => {
		const piece = fromFirestore("id1", { title: "A", composer: "C" }, "user1");
		expect(piece.durationSeconds).toBeNull();
	});
});

describe("fromFirestore collectionName mapping", () => {
	it("maps a present collectionName through", () => {
		const piece = fromFirestore(
			"id1",
			{ title: "A", composer: "C", collectionName: "Final Fantasy VII" },
			"user1",
		);
		expect(piece.collectionName).toBe("Final Fantasy VII");
	});

	it("maps an explicit null collectionName to null", () => {
		const piece = fromFirestore(
			"id1",
			{ title: "A", composer: "C", collectionName: null },
			"user1",
		);
		expect(piece.collectionName).toBeNull();
	});

	it("defaults a missing collectionName to null", () => {
		const piece = fromFirestore("id1", { title: "A", composer: "C" }, "user1");
		expect(piece.collectionName).toBeNull();
	});
});

describe("fromFirestore timeSignature mapping", () => {
	it("maps a stored signature through", () => {
		const piece = fromFirestore(
			"id1",
			{
				title: "A",
				composer: "C",
				timeSignature: { beats: 7, noteValue: 8 },
			},
			"user1",
		);
		expect(piece.timeSignature).toEqual({ beats: 7, noteValue: 8 });
	});

	it("reads a malformed signature as null instead of poisoning the metronome", () => {
		const piece = fromFirestore(
			"id1",
			{ title: "A", composer: "C", timeSignature: "7/8" },
			"user1",
		);
		expect(piece.timeSignature).toBeNull();
	});

	it("defaults a missing signature to null", () => {
		const piece = fromFirestore("id1", { title: "A", composer: "C" }, "user1");
		expect(piece.timeSignature).toBeNull();
	});
});

describe("fromFirestore span cadence mapping", () => {
	const stamp = new Date("2026-09-01T10:00:00Z");
	const asTimestamp = { toDate: () => stamp } as unknown as Parameters<
		typeof fromFirestore
	>[1]["lastSpanPracticedAt"];

	it("maps a stored span stamp and counter through", () => {
		const piece = fromFirestore(
			"id1",
			{
				title: "A",
				composer: "C",
				lastSpanPracticedAt: asTimestamp,
				practiceDaysSinceSpan: 3,
			},
			"user1",
		);
		expect(piece.lastSpanPracticedAt).toEqual(stamp);
		expect(piece.practiceDaysSinceSpan).toBe(3);
	});

	it("defaults a piece that has never spanned", () => {
		const piece = fromFirestore("id1", { title: "A", composer: "C" }, "user1");
		expect(piece.lastSpanPracticedAt).toBeNull();
		expect(piece.practiceDaysSinceSpan).toBe(0);
	});
});

describe("constrained piece readers", () => {
	let listeners: ((snapshot: unknown) => void)[];
	let failures: ((error: Error) => void)[];
	let unsubscribe: jest.Mock;

	const pieceDoc = (id: string, state: PieceState = "learning") => ({
		id,
		exists: () => true,
		data: () => ({ title: id, composer: "C", state }),
	});
	const listened = () => (onSnapshot as jest.Mock).mock.calls.at(-1)?.[0];

	beforeEach(() => {
		jest.clearAllMocks();
		mockUid = "u1";
		listeners = [];
		failures = [];
		unsubscribe = jest.fn();
		(onSnapshot as jest.Mock).mockImplementation((_query, onNext, onError) => {
			listeners.push(onNext);
			failures.push(onError);
			return unsubscribe;
		});
	});

	describe("usePiece", () => {
		it("reads one piece document and unsubscribes on unmount", async () => {
			const { result, unmount } = await renderHook(() => usePiece("p1"));

			expect(listened()).toBe("users/u1/pieces/p1");
			expect(result.current).toEqual({ piece: undefined, loading: true });
			await act(() => listeners[0](pieceDoc("p1")));
			expect(result.current.piece?.id).toBe("p1");
			expect(result.current.loading).toBe(false);

			await unmount();
			expect(onSnapshot).toHaveBeenCalledTimes(1);
			expect(unsubscribe).toHaveBeenCalledTimes(1);
		});

		it("resolves a missing document as not loading", async () => {
			const { result } = await renderHook(() => usePiece("p1"));

			await act(() => listeners[0]({ exists: () => false }));
			expect(result.current).toEqual({ piece: undefined, loading: false });
		});

		it.each([null, undefined, ""])(
			"opens no listener for id %p",
			async (id) => {
				const { result } = await renderHook(() => usePiece(id));

				expect(onSnapshot).not.toHaveBeenCalled();
				expect(result.current).toEqual({ piece: undefined, loading: false });
			},
		);

		it("never renders the previous piece after an id or account change", async () => {
			const renders: [string | null, string, string | undefined, boolean][] =
				[];
			const { rerender } = await renderHook(
				({ id }: { id: string }) => {
					const { piece, loading } = usePiece(id);
					renders.push([mockUid, id, piece?.id, loading]);
				},
				{ initialProps: { id: "p1" } },
			);
			await act(() => listeners[0](pieceDoc("p1")));
			expect(renders.at(-1)).toEqual(["u1", "p1", "p1", false]);

			await rerender({ id: "p2" });
			const afterIdChange = renders.filter(([, id]) => id === "p2");
			expect(afterIdChange[0]).toEqual(["u1", "p2", undefined, true]);
			expect(afterIdChange.every(([, , piece]) => !piece)).toBe(true);
			expect(unsubscribe).toHaveBeenCalledTimes(1);

			await act(() => listeners[1](pieceDoc("p2")));
			expect(renders.at(-1)).toEqual(["u1", "p2", "p2", false]);

			mockUid = "u2";
			await rerender({ id: "p2" });
			const afterAccountChange = renders.filter(([uid]) => uid === "u2");
			expect(afterAccountChange[0]).toEqual(["u2", "p2", undefined, true]);
			expect(listened()).toBe("users/u2/pieces/p2");
		});
	});

	describe("usePiecesByState", () => {
		it("queries the requested states without an order", async () => {
			const { result, unmount } = await renderHook(() =>
				usePiecesByState(["maintenance", "learning"]),
			);

			expect(listened()).toEqual([
				"users/u1/pieces",
				["state", "in", ["learning", "maintenance"]],
			]);
			expect(result.current).toEqual({ pieces: [], loading: true });
			await act(() =>
				listeners[0]({ docs: [pieceDoc("a"), pieceDoc("b", "maintenance")] }),
			);
			expect(result.current.pieces.map(({ id }) => id)).toEqual(["a", "b"]);
			expect(result.current.loading).toBe(false);

			await unmount();
			expect(onSnapshot).toHaveBeenCalledTimes(1);
			expect(unsubscribe).toHaveBeenCalledTimes(1);
		});

		it("does not resubscribe when the state set stays equal", async () => {
			const { rerender } = await renderHook(
				({ states }: { states: PieceState[] }) => usePiecesByState(states),
				{ initialProps: { states: ["maintenance", "learning"] } },
			);

			await rerender({ states: ["learning", "maintenance"] });
			expect(onSnapshot).toHaveBeenCalledTimes(1);
			expect(unsubscribe).not.toHaveBeenCalled();
		});

		it("keeps the settled list while a changed query loads, then clears an empty selection", async () => {
			const { result, rerender } = await renderHook(
				({ states }: { states: PieceState[] }) => usePiecesByState(states),
				{ initialProps: { states: ["learning"] } },
			);
			await act(() => listeners[0]({ docs: [pieceDoc("a")] }));
			const settled = result.current.pieces;

			await rerender({ states: ["shelved"] });
			expect(result.current.pieces).toBe(settled);
			expect(result.current.loading).toBe(true);
			expect(unsubscribe).toHaveBeenCalledTimes(1);

			await act(() => listeners[1]({ docs: [pieceDoc("b", "shelved")] }));
			expect(result.current.pieces.map(({ id }) => id)).toEqual(["b"]);
			expect(result.current.loading).toBe(false);

			await rerender({ states: [] });
			expect(result.current).toEqual({ pieces: [], loading: false });
			expect(onSnapshot).toHaveBeenCalledTimes(2);
		});
	});

	describe("usePiecesById", () => {
		it("queries the first 30 distinct ids", async () => {
			const ids = Array.from({ length: 31 }, (_, i) => `p${i + 10}`);
			const { result, unmount } = await renderHook(() =>
				usePiecesById([ids[0], ...ids]),
			);

			expect(listened()).toEqual([
				"users/u1/pieces",
				["__name__", "in", ids.slice(0, 30)],
			]);
			await act(() => listeners[0]({ docs: [pieceDoc("p10")] }));
			expect(result.current.pieces.map(({ id }) => id)).toEqual(["p10"]);
			expect(result.current.loading).toBe(false);

			await unmount();
			expect(unsubscribe).toHaveBeenCalledTimes(1);
		});

		it("does not resubscribe for equal ids and keeps the list while new ids load", async () => {
			const { result, rerender } = await renderHook(
				({ ids }: { ids: string[] }) => usePiecesById(ids),
				{ initialProps: { ids: ["a", "b"] } },
			);
			await act(() => listeners[0]({ docs: [pieceDoc("a"), pieceDoc("b")] }));
			const settled = result.current.pieces;

			await rerender({ ids: ["b", "a"] });
			expect(onSnapshot).toHaveBeenCalledTimes(1);
			expect(result.current.loading).toBe(false);

			await rerender({ ids: ["c"] });
			expect(onSnapshot).toHaveBeenCalledTimes(2);
			expect(result.current.pieces).toBe(settled);
			expect(result.current.loading).toBe(true);
		});
	});

	it.each([
		["usePiecesByState", () => usePiecesByState([])],
		["usePiecesById", () => usePiecesById([])],
	])("%s opens no listener for an empty list", async (_name, hook) => {
		const { result, rerender } = await renderHook(hook);
		const { pieces } = result.current;

		expect(onSnapshot).not.toHaveBeenCalled();
		expect(result.current).toEqual({ pieces: [], loading: false });
		await rerender(undefined);
		expect(result.current.pieces).toBe(pieces);
	});

	it("limits the existence query and subscribes only when enabled", async () => {
		const { result, rerender, unmount } = await renderHook(
			({ enabled }: { enabled: boolean }) => useHasAnyPiece(enabled),
			{ initialProps: { enabled: false } },
		);

		expect(result.current).toBeUndefined();
		expect(onSnapshot).not.toHaveBeenCalled();

		await rerender({ enabled: true });
		expect(listened()).toEqual(["users/u1/pieces", "limit 1"]);
		expect(result.current).toBeUndefined();
		await act(() => listeners[0]({ size: 0 }));
		expect(result.current).toBe(false);
		await act(() => listeners[0]({ size: 1 }));
		expect(result.current).toBe(true);

		await rerender({ enabled: false });
		expect(result.current).toBeUndefined();
		await unmount();
		expect(unsubscribe).toHaveBeenCalledTimes(1);
	});

	it("reads a failed existence probe as neither a library with pieces nor an empty one", async () => {
		const { result } = await renderHook(() => useHasAnyPiece(true));

		await act(() => failures[0]?.(new Error("permission-denied")));
		expect(result.current).toBeNull();
	});

	it("probes for any practiced piece and reads a failure as unknown", async () => {
		const { result, unmount } = await renderHook(() => useHasPracticedPiece());

		expect(listened()).toEqual([
			"users/u1/pieces",
			["lastPracticed", "!=", null],
			"limit 1",
		]);
		expect(result.current).toBeUndefined();
		await act(() => listeners[0]({ size: 1 }));
		expect(result.current).toBe(true);
		await act(() => failures[0](new Error("permission-denied")));
		expect(result.current).toBeNull();

		await unmount();
		expect(unsubscribe).toHaveBeenCalledTimes(1);
	});

	it("shares unshelved states as the practiced ones plus on hold", () => {
		expect(UNSHELVED_PIECE_STATES).toEqual([
			...PRACTICED_PIECE_STATES,
			"on_hold",
		]);
	});
});
