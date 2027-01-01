jest.mock("@/config/firebase", () => ({ db: {}, auth: {} }));
const mockUser = { uid: "u1" };
jest.mock("@/contexts/AuthContext", () => ({
	useAuth: () => ({ user: mockUser }),
}));
jest.mock("firebase/firestore", () => ({
	collection: jest.fn((_db, ...path: string[]) => path.join("/")),
	onSnapshot: jest.fn(),
	orderBy: jest.fn(),
	query: jest.fn((...parts: unknown[]) => parts),
	where: jest.fn(),
}));
jest.mock("@/utils/session-storage", () => ({
	readPieceScores: jest.fn(),
	writePieceScores: jest.fn(),
}));

import { act, renderHook } from "@testing-library/react-native";
import { onSnapshot } from "firebase/firestore";
import type { Piece } from "@/models/piece";
import { readPieceScores, writePieceScores } from "@/utils/session-storage";
import { makePiece } from "@/utils/test-factories";
import {
	PIECE_SCORE_MAX_AGE_MS,
	shouldRecomputeScores,
	usePieceScores,
} from "./use-piece-scores";

const NOW = new Date("2026-06-01T12:00:00Z").getTime();
const DAY_MS = 86_400_000;

describe("shouldRecomputeScores", () => {
	const cache = { scores: { p1: 12 }, computedAt: NOW - 60_000 };
	const pieces = [makePiece({ id: "p1" })];

	it("recomputes when there is nothing cached", () => {
		expect(shouldRecomputeScores(null, pieces, 0, NOW)).toBe(true);
	});

	it("keeps the cache when nothing has been practised since", () => {
		expect(
			shouldRecomputeScores(cache, pieces, cache.computedAt - 1, NOW),
		).toBe(false);
	});

	it("recomputes after a practice newer than the cache", () => {
		expect(
			shouldRecomputeScores(cache, pieces, cache.computedAt + 1, NOW),
		).toBe(true);
	});

	it("ignores a practice stamped in the future instead of recomputing forever", () => {
		expect(shouldRecomputeScores(cache, pieces, NOW + DAY_MS, NOW)).toBe(false);
	});

	it("recomputes once the cache passes its max age", () => {
		const old = {
			scores: { p1: 12 },
			computedAt: NOW - PIECE_SCORE_MAX_AGE_MS - 1,
		};
		expect(shouldRecomputeScores(old, pieces, 0, NOW)).toBe(true);

		const justFresh = {
			scores: { p1: 12 },
			computedAt: NOW - PIECE_SCORE_MAX_AGE_MS + 1,
		};
		expect(shouldRecomputeScores(justFresh, pieces, 0, NOW)).toBe(false);
	});

	it("recomputes for a piece added since the last computation", () => {
		const withNewPiece = [...pieces, makePiece({ id: "p2" })];
		expect(shouldRecomputeScores(cache, withNewPiece, 0, NOW)).toBe(true);
	});

	it("does not recompute for a legitimately zero score", () => {
		const zeroed = { scores: { p1: 0 }, computedAt: NOW - 60_000 };
		expect(shouldRecomputeScores(zeroed, pieces, 0, NOW)).toBe(false);
	});
});

describe("usePieceScores", () => {
	beforeEach(() => jest.clearAllMocks());

	it("caches no score before the pieces and every section list have arrived", async () => {
		const listeners = new Map<string, (snapshot: unknown) => void>();
		(onSnapshot as jest.Mock).mockImplementation(([path], ...args) => {
			listeners.set(
				path,
				args.find((a) => typeof a === "function"),
			);
			return () => listeners.delete(path);
		});
		(readPieceScores as jest.Mock).mockResolvedValue(null);
		const pieces = [makePiece({ id: "a" }), makePiece({ id: "b" })];
		const { result, rerender } = await renderHook(
			(props: { pieces: Piece[]; loading: boolean }) =>
				usePieceScores(props.pieces, props.loading),
			{ initialProps: { pieces: [] as Piece[], loading: true } },
		);
		expect(writePieceScores).not.toHaveBeenCalled();

		await rerender({ pieces, loading: false });
		expect([...listeners.keys()]).toEqual([
			"users/u1/pieces/a/sections",
			"users/u1/pieces/b/sections",
		]);
		await act(() =>
			listeners.get("users/u1/pieces/a/sections")?.({
				metadata: { fromCache: false },
				docs: [],
			}),
		);
		expect(writePieceScores).not.toHaveBeenCalled();
		expect(result.current).toEqual({ scores: {}, ready: false });

		await act(() =>
			listeners.get("users/u1/pieces/b/sections")?.({
				metadata: { fromCache: false },
				docs: [],
			}),
		);
		expect(writePieceScores).toHaveBeenCalledTimes(1);
		expect(writePieceScores).toHaveBeenCalledWith("u1", {
			scores: { a: expect.any(Number), b: expect.any(Number) },
			computedAt: expect.any(Number),
		});
		expect(result.current.ready).toBe(true);
	});

	const renderScores = async (stored: unknown = null) => {
		let next: (snapshot: unknown) => void = () => {};
		let fail: (error: Error) => void = () => {};
		(onSnapshot as jest.Mock).mockImplementation((_query, ...args) => {
			[next, fail] = args.filter((a) => typeof a === "function");
			return jest.fn();
		});
		(readPieceScores as jest.Mock).mockResolvedValue(stored);
		const pieces = [makePiece({ id: "a", sectionCount: 1 })];
		const { result } = await renderHook(() => usePieceScores(pieces, false));
		return {
			result,
			fail: () => act(() => fail(new Error("permission-denied"))),
			deliver: (fromCache: boolean, ...labels: string[]) =>
				act(() =>
					next({
						metadata: { fromCache },
						docs: labels.map((label, order) => ({
							id: label,
							data: () => ({
								label,
								order,
								archived: false,
								state: "learning",
								lastPracticed: { toDate: () => new Date(NOW) },
							}),
						})),
					}),
				),
		};
	};

	it("scores cache-only sections without persisting, then persists the server's", async () => {
		const { result, deliver } = await renderScores();

		await deliver(true);
		const provisional = result.current.scores.a;
		expect(result.current).toEqual({
			scores: { a: expect.any(Number) },
			ready: true,
		});
		expect(writePieceScores).not.toHaveBeenCalled();

		await deliver(false, "a1");
		expect(result.current.scores.a).not.toBe(provisional);
		expect(writePieceScores).toHaveBeenCalledTimes(1);
		expect(writePieceScores).toHaveBeenCalledWith("u1", {
			scores: result.current.scores,
			computedAt: expect.any(Number),
		});
	});

	it("gives no score to a piece whose sections cannot be read, and persists nothing", async () => {
		const { result, fail } = await renderScores();

		await fail();
		expect(result.current).toEqual({ scores: {}, ready: true });
		expect(writePieceScores).not.toHaveBeenCalled();
	});

	it("keeps the cached score of a piece whose sections cannot be read", async () => {
		const { result, fail } = await renderScores({
			scores: { a: 7 },
			computedAt: 0,
		});

		await fail();
		expect(result.current.scores).toEqual({ a: 7 });
		expect(writePieceScores).not.toHaveBeenCalled();
	});
});
