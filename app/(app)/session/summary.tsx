import { MaterialCommunityIcons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { View } from "react-native";
import { Appbar, Button, Divider, Text, useTheme } from "react-native-paper";
import { AddNextSectionNudge } from "@/components/piece/AddNextSectionNudge";
import { TechniqueCurriculumCard } from "@/components/technique/TechniqueCurriculumCard";
import { LoadingScreen } from "@/components/ui/CenteredScreen";
import { ErrorSnackbar } from "@/components/ui/ErrorSnackbar";
import { ScreenContent } from "@/components/ui/ScreenContent";
import { useAuth } from "@/contexts/AuthContext";
import { useActiveSession } from "@/hooks/use-active-session";
import { useTechniqueLogs } from "@/hooks/use-last-practice-log";
import { usePiecesById, useUpdatePiece } from "@/hooks/use-pieces";
import { useChangeSectionState } from "@/hooks/use-section-state";
import { useAllSections } from "@/hooks/use-sections";
import { useCurriculumTechniques } from "@/hooks/use-techniques";
import type { Piece } from "@/models/piece";
import type { BlockExecutionState, PlannedBlock } from "@/models/session";
import { space } from "@/theme/tokens";
import { sectionNudge } from "@/utils/add-section-nudge";
import { displayMinutes, minutesLabelKey } from "@/utils/format-minutes";
import { blockSectionIds, planTotalMinutes } from "@/utils/session-planner";
import { clearActiveSession } from "@/utils/session-storage";
import {
	CURRICULUM_LOG_LIMIT,
	completedTechniqueIds,
	summaryTechniqueNudge,
} from "@/utils/technique-curriculum";

/** Fixed column under the status icon, so the block lines up past it. */
const SUMMARY_GLYPH_WIDTH = 20;

export default function SessionSummaryScreen() {
	const { t } = useTranslation();
	const theme = useTheme();
	const router = useRouter();
	const { user } = useAuth();
	const { session, loaded } = useActiveSession(user);
	// Only the pieces this session actually touched — the summary reports on the
	// session just practised, it does not audit the whole library.
	const practisedIds = (session?.plan.blocks ?? [])
		.map((b) => b.pieceId)
		.filter((id): id is string => !!id);
	const { pieces, loading: piecesLoading } = usePiecesById(practisedIds);
	const {
		sections,
		loading: sectionsLoading,
		failed: sectionsFailed,
	} = useAllSections(pieces, piecesLoading);
	const { updatePiece } = useUpdatePiece();
	const { changeSectionState } = useChangeSectionState();
	const [busyPieceId, setBusyPieceId] = useState<string | null>(null);
	const [error, setError] = useState<string | null>(null);
	const techniqueIds = useMemo(
		() =>
			session
				? completedTechniqueIds(session.plan.blocks, session.blockStates)
				: [],
		[session],
	);
	const { techniques, failed } = useCurriculumTechniques(techniqueIds);
	useEffect(() => {
		if (failed) setError(t("error.firebase"));
	}, [failed, t]);
	const techniqueLogs = useTechniqueLogs(techniqueIds, CURRICULUM_LOG_LIMIT);

	const handleDone = async () => {
		if (user) {
			await clearActiveSession(user.uid);
		}
		router.replace("/(app)/(tabs)/overview");
	};

	const handleNoMoreSections = async (pieceId: string) => {
		setBusyPieceId(pieceId);
		try {
			await updatePiece(pieceId, { allSectionsAdded: true });
		} catch {
			// Non-fatal: the nudge simply stays until the next session.
		} finally {
			setBusyPieceId(null);
		}
	};

	const nudges = useMemo(() => {
		if (sectionsLoading || sectionsFailed) return [];
		return pieces
			.map((p) => ({ piece: p, nudge: sectionNudge(p, sections) }))
			.filter(
				(
					entry,
				): entry is {
					piece: Piece;
					nudge: NonNullable<ReturnType<typeof sectionNudge>>;
				} => entry.nudge != null,
			);
	}, [pieces, sections, sectionsLoading, sectionsFailed]);

	const handleMoveToLearning = async (
		pieceId: string,
		nudge: Extract<
			NonNullable<ReturnType<typeof sectionNudge>>,
			{ kind: "transition" }
		>,
	) => {
		if (!nudge.section.id) return;
		setBusyPieceId(pieceId);
		try {
			await changeSectionState({
				pieceId,
				sectionId: nudge.section.id,
				fromState: nudge.section.state,
				toState: "learning",
				trigger: "advance-button",
				achievedBpmAtEvent: nudge.section.byMode?.HT?.bpm ?? null,
				qualityAtEvent: nudge.section.byMode?.HT?.quality ?? null,
				priorStateChangedAt: nudge.section.stateChangedAt ?? null,
			});
		} catch {
			// Non-fatal: the nudge simply stays until the next session.
		} finally {
			setBusyPieceId(null);
		}
	};

	if (!loaded) {
		return <LoadingScreen />;
	}

	if (!session) {
		return (
			<View
				style={{
					flex: 1,
					minHeight: 0,
					alignItems: "center",
					justifyContent: "center",
					backgroundColor: theme.colors.background,
				}}
			>
				<Button mode="contained" onPress={handleDone}>
					{t("screen.session.summary.done")}
				</Button>
			</View>
		);
	}

	// The real length, so an inflated session reads "33 of 33" and not "33 of 30".
	const totalMinutes = displayMinutes(planTotalMinutes(session.plan)).minutes;
	const practicedSeconds = session.blockStates
		.filter((b) => b.status === "completed")
		.reduce((acc, b) => acc + b.elapsedSeconds, 0);
	const practicedMinutes = Math.round(practicedSeconds / 60);
	const blocksDone = session.blockStates.filter(
		(b) => b.status === "completed",
	).length;
	const blocksSkipped = session.blockStates.filter(
		(b) => b.status === "skipped",
	).length;
	const totalBlocks = session.plan.blocks.length;
	const techniqueCard = summaryTechniqueNudge(
		techniqueIds,
		techniques,
		techniqueLogs,
		sectionsLoading || nudges.length > 0,
		new Date(),
	);

	return (
		<View
			style={{
				flex: 1,
				minHeight: 0,
				backgroundColor: theme.colors.background,
			}}
		>
			<Appbar.Header>
				<Appbar.Content title={t("screen.session.summary.title")} />
			</Appbar.Header>
			<ScreenContent gap={4} paddingBottom={24}>
				<Text variant="bodyLarge">
					{t("screen.session.summary.totalPracticed", {
						practiced: practicedMinutes,
						total: totalMinutes,
					})}
				</Text>
				<Text variant="bodyLarge">
					{t("screen.session.summary.blocksDone", {
						done: blocksDone,
						total: totalBlocks,
					})}
					{blocksSkipped > 0
						? t("screen.session.summary.blocksSkipped", {
								skipped: blocksSkipped,
							})
						: ""}
				</Text>

				<Divider />

				<Text variant="titleSmall">
					{t("screen.session.summary.whatYouPracticed")}
				</Text>

				{session.plan.blocks.map((block, idx) => {
					const k = `${block.kind}:${block.pieceId ?? ""}:${blockSectionIds(block).join(",")}:${block.techniqueId ?? ""}:${block.allocatedMinutes}`;
					return (
						<SummaryRow
							key={k}
							block={block}
							state={session.blockStates[idx]}
						/>
					);
				})}

				{nudges.map(({ piece, nudge }) => (
					<AddNextSectionNudge
						key={piece.id}
						pieceTitle={piece.title}
						sectionLabel={nudge.section?.label}
						stateLabel={
							nudge.section && t(`section.state.${nudge.section.state}`)
						}
						kind={nudge.kind}
						busy={busyPieceId === piece.id}
						onAddSection={() => router.push(`/piece/${piece.id}/section/new`)}
						onMoveToLearning={
							nudge.kind === "transition"
								? () => handleMoveToLearning(piece.id as string, nudge)
								: undefined
						}
						onNoMoreSections={
							nudge.section
								? () => handleNoMoreSections(piece.id as string)
								: undefined
						}
					/>
				))}

				{techniqueCard && (
					<TechniqueCurriculumCard
						tech={techniqueCard.tech}
						nudge={techniqueCard.nudge}
						showTitle
						onError={setError}
					/>
				)}

				<Button mode="contained" onPress={handleDone}>
					{t("screen.session.summary.done")}
				</Button>
			</ScreenContent>
			<ErrorSnackbar error={error} onDismiss={() => setError(null)} />
		</View>
	);
}

function SummaryRow({
	block,
	state,
}: {
	block: PlannedBlock;
	state: BlockExecutionState | undefined;
}) {
	const { t } = useTranslation();
	const theme = useTheme();
	const skipped = state?.status === "skipped";
	const completed = state?.status === "completed";
	const actual = displayMinutes(state ? state.elapsedSeconds / 60 : 0);
	const kindLabel = t(`screen.session.block.${block.kind}` as const);
	const subtitle = [block.title, block.subtitle]
		.filter((x): x is string => !!x)
		.join(" / ");

	return (
		<View
			style={{
				flexDirection: "row",
				alignItems: "flex-start",
				gap: space.sm,
			}}
		>
			<View style={{ width: SUMMARY_GLYPH_WIDTH }}>
				<MaterialCommunityIcons
					name={skipped ? "close" : completed ? "check" : "circle-small"}
					size={20}
					color={theme.colors.onSurface}
				/>
			</View>
			<View style={{ flex: 1, minHeight: 0 }}>
				<Text variant="bodyLarge">
					{kindLabel}
					{!skipped && actual.minutes > 0
						? `  ${t(minutesLabelKey(actual.approx), { minutes: actual.minutes })}`
						: ""}
					{skipped ? `  ${t("screen.session.summary.skipped")}` : ""}
				</Text>
				{subtitle ? (
					<Text
						variant="bodySmall"
						style={{ color: theme.colors.onSurfaceVariant }}
					>
						{subtitle}
					</Text>
				) : null}
			</View>
		</View>
	);
}
