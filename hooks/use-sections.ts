import {
	collection,
	doc,
	getDocs,
	increment,
	onSnapshot,
	orderBy,
	query,
	serverTimestamp,
	updateDoc,
	where,
	writeBatch,
} from "firebase/firestore";
import { useEffect, useMemo, useState } from "react";
import { db } from "@/config/firebase";
import { useAuth } from "@/contexts/AuthContext";
import type { Piece } from "@/models/piece";
import type { Section, SectionState } from "@/models/section";
import { awaitWrite } from "@/utils/firestore-write";
import { byModeFromFirestore } from "@/utils/practice-modes";
import { timeSignatureFromFirestore } from "@/utils/time-signature";

interface FirestoreSection {
	label: string;
	order: number;
	state?: SectionState;
	startBar?: number | null;
	endBar?: number | null;
	targetBpmOverride?: number | null;
	notes?: string | null;
	archived: boolean;
	createdAt?: { toDate: () => Date } | null;
	lastPracticed?: { toDate: () => Date } | null;
	lastQuality?: 1 | 2 | 3 | 4 | 5 | null;
	lastEffort?: 1 | 2 | 3 | 4 | 5 | null;
	byMode?: unknown;
	stateChangedAt?: { toDate: () => Date } | null;
	timeSignatureOverride?: unknown;
}

function fromFirestore(
	id: string,
	data: FirestoreSection,
	pieceId: string,
	userId: string,
): Section {
	return {
		id,
		pieceId,
		userId,
		label: data.label,
		order: data.order,
		state: data.state as SectionState,
		startBar: data.startBar ?? null,
		endBar: data.endBar ?? null,
		targetBpmOverride: data.targetBpmOverride ?? null,
		notes: data.notes ?? null,
		archived: data.archived ?? false,
		createdAt: data.createdAt?.toDate() ?? null,
		lastPracticed: data.lastPracticed?.toDate() ?? null,
		lastQuality: data.lastQuality ?? null,
		lastEffort: data.lastEffort ?? null,
		byMode: byModeFromFirestore(data.byMode),
		stateChangedAt: data.stateChangedAt?.toDate() ?? null,
		timeSignatureOverride: timeSignatureFromFirestore(
			data.timeSignatureOverride,
		),
	};
}

function sectionsRef(userId: string, pieceId: string) {
	return collection(db, "users", userId, "pieces", pieceId, "sections");
}

export function useSections(pieceId: string) {
	const { user } = useAuth();
	const [sections, setSections] = useState<Section[]>([]);
	const [loading, setLoading] = useState(true);

	useEffect(() => {
		if (!user || !pieceId) {
			setSections([]);
			setLoading(false);
			return;
		}

		const q = query(
			sectionsRef(user.uid, pieceId),
			where("archived", "==", false),
			orderBy("order", "asc"),
		);

		const unsubscribe = onSnapshot(q, (snapshot) => {
			const result = snapshot.docs.map((d) =>
				fromFirestore(d.id, d.data() as FirestoreSection, pieceId, user.uid),
			);
			setSections(result);
			setLoading(false);
		});

		return unsubscribe;
	}, [user, pieceId]);

	return { sections, loading };
}

export function useAddSection() {
	const { user } = useAuth();

	const addSection = async (
		pieceId: string,
		data: Omit<
			Section,
			"id" | "pieceId" | "userId" | "archived" | "createdAt" | "order"
		>,
	) => {
		if (!user) throw new Error("Not authenticated");

		const batch = writeBatch(db);
		const sRef = sectionsRef(user.uid, pieceId);

		// Fetch existing non-archived sections to compute insertion order
		const existingSnap = await getDocs(
			query(sRef, where("archived", "==", false), orderBy("order", "asc")),
		);
		type StoredSection = FirestoreSection & { id: string };
		const existing: StoredSection[] = existingSnap.docs.map((d) => ({
			id: d.id,
			...(d.data() as FirestoreSection),
		}));

		let newOrder: number;

		if (data.startBar != null) {
			// Split by whether they have a bar number
			const withBar = existing
				.filter((s) => s.startBar != null)
				.sort((a, b) => (a.startBar ?? 0) - (b.startBar ?? 0));
			const withoutBar = existing.filter((s) => s.startBar == null);

			// Find insertion point among bar-numbered sections
			const insertIdx = withBar.findIndex(
				(s) => (s.startBar ?? 0) > (data.startBar ?? 0),
			);
			const insertAt = insertIdx === -1 ? withBar.length : insertIdx;
			newOrder = insertAt;

			// Rebuild order: [withBar[0..insertAt-1], NEW, withBar[insertAt..], withoutBar]
			const reordered = [
				...withBar.slice(0, insertAt),
				null, // placeholder for new section
				...withBar.slice(insertAt),
				...withoutBar,
			];

			for (let i = 0; i < reordered.length; i++) {
				const s = reordered[i];
				if (s === null) continue; // new section handled below
				if (s.order !== i) {
					batch.update(doc(sRef, s.id), { order: i });
				}
			}
		} else {
			// Append after all bar-numbered sections (which come first), then no-bar sections
			newOrder = existing.length;
		}

		// Create the new section
		const newSectionRef = doc(sRef);
		batch.set(newSectionRef, {
			...data,
			order: newOrder,
			archived: false,
			createdAt: serverTimestamp(),
		});

		// Increment sectionCount on the piece
		const pieceRef = doc(db, "users", user.uid, "pieces", pieceId);
		batch.update(pieceRef, { sectionCount: increment(1) });

		await awaitWrite(batch.commit());
	};

	return { addSection };
}

export function useUpdateSection() {
	const { user } = useAuth();

	const updateSection = async (
		pieceId: string,
		sectionId: string,
		updates: Partial<
			Pick<
				Section,
				| "label"
				| "order"
				| "state"
				| "startBar"
				| "endBar"
				| "targetBpmOverride"
				| "timeSignatureOverride"
				| "notes"
				| "lastPracticed"
				| "lastQuality"
				| "lastEffort"
				| "byMode"
				| "stateChangedAt"
			>
		>,
	) => {
		if (!user) throw new Error("Not authenticated");

		const sectionRef = doc(
			db,
			"users",
			user.uid,
			"pieces",
			pieceId,
			"sections",
			sectionId,
		);
		await awaitWrite(updateDoc(sectionRef, updates));
	};

	return { updateSection };
}

export function useArchiveSection() {
	const { user } = useAuth();

	const archiveSection = async (pieceId: string, sectionId: string) => {
		if (!user) throw new Error("Not authenticated");

		const batch = writeBatch(db);

		const sectionRef = doc(
			db,
			"users",
			user.uid,
			"pieces",
			pieceId,
			"sections",
			sectionId,
		);
		batch.update(sectionRef, { archived: true });

		// Decrement sectionCount on the piece (minimum 0)
		const pieceRef = doc(db, "users", user.uid, "pieces", pieceId);
		batch.update(pieceRef, { sectionCount: increment(-1) });

		await awaitWrite(batch.commit());
	};

	return { archiveSection };
}

export function useReorderSections() {
	const { user } = useAuth();

	const reorderSections = async (
		pieceId: string,
		orderedSectionIds: string[],
	) => {
		if (!user) throw new Error("Not authenticated");

		const batch = writeBatch(db);
		for (let i = 0; i < orderedSectionIds.length; i++) {
			const sectionRef = doc(
				db,
				"users",
				user.uid,
				"pieces",
				pieceId,
				"sections",
				orderedSectionIds[i],
			);
			batch.update(sectionRef, { order: i });
		}
		await awaitWrite(batch.commit());
	};

	return { reorderSections };
}

function sectionIds(sections: Section[] | null) {
	return sections?.map(({ id }) => id).join(",");
}

export function useAllSections(pieces: Piece[], piecesLoading: boolean) {
	const { user } = useAuth();
	const uid = user?.uid;
	const [snapshot, setSnapshot] = useState<{
		uid?: string;
		byPiece: Record<
			string,
			{ sections: Section[] | null; confirmed: boolean; synced: boolean }
		>;
	}>({ byPiece: {} });

	const pieceIds = pieces
		.map((p) => p.id)
		.filter((id): id is string => !!id)
		.sort()
		.join(",");

	useEffect(() => {
		const ids = uid && pieceIds ? pieceIds.split(",") : [];
		setSnapshot((prev) => ({
			uid,
			byPiece:
				prev.uid === uid
					? Object.fromEntries(
							Object.entries(prev.byPiece).filter(([id]) => ids.includes(id)),
						)
					: {},
		}));
		if (!uid) return;

		const unsubs = ids.map((pid) =>
			onSnapshot(
				query(
					sectionsRef(uid, pid),
					where("archived", "==", false),
					orderBy("order", "asc"),
				),
				{ includeMetadataChanges: true },
				(snap) => {
					const sections = snap.docs.map((d) =>
						fromFirestore(d.id, d.data() as FirestoreSection, pid, uid),
					);
					const synced = !snap.metadata.fromCache;
					setSnapshot((prev) => {
						const last = prev.byPiece[pid];
						const confirmed =
							synced ||
							(!!last?.confirmed &&
								sectionIds(last.sections) === sectionIds(sections));
						return {
							uid,
							byPiece: {
								...prev.byPiece,
								[pid]: { sections, confirmed, synced },
							},
						};
					});
				},
				() =>
					setSnapshot((prev) => {
						const last = prev.byPiece[pid];
						const known = last?.confirmed || !!last?.sections?.length;
						return {
							uid,
							byPiece: {
								...prev.byPiece,
								[pid]: {
									sections: known ? last.sections : null,
									confirmed: !!last?.confirmed,
									synced: false,
								},
							},
						};
					}),
			),
		);
		return () => {
			for (const unsub of unsubs) unsub();
		};
	}, [uid, pieceIds]);

	const pieceLists = useMemo(() => {
		const byPiece = snapshot.uid === uid ? snapshot.byPiece : {};
		return {
			readyPieces: pieces.filter(({ id }) => byPiece[id ?? ""]?.sections),
			sectionsRead: pieces.every(({ id, sectionCount }) => {
				const entry = byPiece[id ?? ""];
				return (
					entry?.sections &&
					(entry.confirmed || entry.sections.length >= (sectionCount ?? 0))
				);
			}),
			plannablePieces: pieces.filter(({ id, state }) => {
				const entry = byPiece[id ?? ""];
				return (
					entry &&
					(entry.sections || state === "maintenance" || state === "performance")
				);
			}),
			completePieces: pieces.filter(({ id, sectionCount }) => {
				const entry = byPiece[id ?? ""];
				return (
					entry &&
					(entry.confirmed ||
						(entry.sections?.length ?? 0) >= Math.max(1, sectionCount ?? 0))
				);
			}),
		};
	}, [uid, pieces, snapshot]);

	const all = useMemo(() => {
		const ids = uid && pieceIds ? pieceIds.split(",") : [];
		const byPiece = snapshot.uid === uid ? snapshot.byPiece : {};
		return {
			sections: ids.flatMap((id) => byPiece[id]?.sections ?? []),
			loading: piecesLoading || ids.some((id) => !byPiece[id]),
			synced: ids.every((id) => byPiece[id]?.synced),
		};
	}, [uid, pieceIds, piecesLoading, snapshot]);

	return { ...all, ...pieceLists };
}
