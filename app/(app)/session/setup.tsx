import { randomUUID } from "expo-crypto";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { View } from "react-native";
import {
	Appbar,
	Button,
	Card,
	Checkbox,
	Divider,
	Text,
	useTheme,
} from "react-native-paper";
import { LoadingScreen } from "@/components/ui/CenteredScreen";
import { ScreenContent } from "@/components/ui/ScreenContent";
import { useAuth } from "@/contexts/AuthContext";
import { PRACTICED_PIECE_STATES, usePiecesByState } from "@/hooks/use-pieces";
import { useAllSections } from "@/hooks/use-sections";
import { useSessionPresets } from "@/hooks/use-session-presets";
import {
	ACTIVE_AND_MAINTENANCE_TECHNIQUE_STATES,
	useTechniquesByState,
} from "@/hooks/use-techniques";
import { useUpNavigation } from "@/hooks/use-up-navigation";
import type { Piece } from "@/models/piece";
import type { Section } from "@/models/section";
import type {
	ActiveSession,
	BlockExecutionState,
	MaintenanceOptIn,
	OmittedSlot,
	PlannedBlock,
	SessionPlan,
} from "@/models/session";
import {
	allocationFromLines,
	type PresetLines,
	SCRATCH_PRESET_ID,
} from "@/models/session-preset";
import { radius, space } from "@/theme/tokens";
import { reasonText } from "@/utils/block-reasons";
import { displayMinutes, minutesLabelKey } from "@/utils/format-minutes";
import {
	blockSectionIds,
	buildPlan,
	planTotalMinutes,
} from "@/utils/session-planner";
import { writeActiveSession } from "@/utils/session-storage";

/**
 * Preview and Start. The preset decides the minutes — this screen only resolves
 * it into an allocation, shows what the engine picked, and starts the session.
 */
export default function SessionSetupScreen() {
	const { t } = useTranslation();
	const theme = useTheme();
	const router = useRouter();
	const goBack = useUpNavigation("/(app)/(tabs)/overview");
	const { user } = useAuth();
	const params = useLocalSearchParams<{ presetId?: string }>();
	const presetId = params.presetId ?? SCRATCH_PRESET_ID;
	const isCustom = presetId === SCRATCH_PRESET_ID;

	const { pieces: currentPieces, loading: piecesLoading } = usePiecesByState(
		PRACTICED_PIECE_STATES,
	);
	const {
		sections: currentSections,
		readyPieces,
		loading: sectionsLoading,
	} = useAllSections(currentPieces, piecesLoading);
	const [settled, setSettled] = useState<{
		pieces: Piece[];
		sections: Section[];
		everyPieceReady: boolean;
	}>();
	if (
		!piecesLoading &&
		!sectionsLoading &&
		(settled?.pieces !== readyPieces || settled.sections !== currentSections)
	) {
		setSettled({
			pieces: readyPieces,
			sections: currentSections,
			everyPieceReady: readyPieces.length === currentPieces.length,
		});
	}
	const { techniques, loading: techniquesLoading } = useTechniquesByState(
		ACTIVE_AND_MAINTENANCE_TECHNIQUE_STATES,
	);
	const { presets, scratch, loading: presetsLoading } = useSessionPresets();
	const loading =
		piecesLoading || !settled || techniquesLoading || presetsLoading;

	const [starting, setStarting] = useState<boolean>(false);
	// Screen state only — deciding fresh each session is the point.
	const [optInAccepted, setOptInAccepted] = useState<boolean>(false);

	const preset = useMemo(
		() =>
			isCustom ? scratch : (presets.find((p) => p.id === presetId) ?? null),
		[isCustom, scratch, presets, presetId],
	);

	const lines: PresetLines = useMemo(() => preset?.lines ?? {}, [preset]);
	const presetName = isCustom
		? t("screen.session.preset.customName")
		: (preset?.name ?? "");

	const allocation = useMemo(() => allocationFromLines(lines), [lines]);

	// The plan built from the allocation alone. Its `maintenanceOptIn` is the
	// offer shown below the preview; ticking it rebuilds the whole plan (the
	// leftover minutes handed to learning/stabilizing have to be taken back).
	const basePlan = useMemo(() => {
		if (loading) return null;
		const { pieces, sections } = settled;
		return buildPlan(allocation, pieces, sections, techniques, undefined, {
			presetId: isCustom ? null : presetId,
			presetName,
		});
	}, [
		allocation,
		settled,
		techniques,
		loading,
		isCustom,
		presetId,
		presetName,
	]);

	// Any change to the allocation re-plans — the oversized piece may well be a
	// different one, so the tick never carries over.
	// biome-ignore lint/correctness/useExhaustiveDependencies: resets on re-plan
	useEffect(() => {
		setOptInAccepted(false);
	}, [allocation]);

	const optIn = basePlan?.maintenanceOptIn ?? null;

	const plan = useMemo(() => {
		if (!basePlan || !settled) return null;
		if (!optInAccepted || !optIn) return basePlan;
		const { pieces, sections } = settled;
		return buildPlan(allocation, pieces, sections, techniques, undefined, {
			forcedMaintenancePieceId: optIn.pieceId,
			presetId: isCustom ? null : presetId,
			presetName,
		});
	}, [
		basePlan,
		optInAccepted,
		optIn,
		allocation,
		settled,
		techniques,
		isCustom,
		presetId,
		presetName,
	]);

	const startable =
		!!plan?.blocks.length &&
		plan.blocks.every(
			(block) =>
				(!block.pieceId || currentPieces.some((p) => p.id === block.pieceId)) &&
				blockSectionIds(block).every((id) =>
					currentSections.some((s) => s.id === id),
				),
		);

	const handleStart = async () => {
		if (!user || !plan || !startable) return;
		setStarting(true);
		try {
			const blockStates: BlockExecutionState[] = plan.blocks.map((_, idx) => ({
				index: idx,
				status: idx === 0 ? "in-progress" : "pending",
				elapsedSeconds: 0,
				extendMinutes: 0,
			}));
			const active: ActiveSession = {
				plan,
				startedAt: new Date().toISOString(),
				sessionId: randomUUID(),
				currentBlockIndex: 0,
				blockStates,
				sessionElapsedSeconds: 0,
				currentBlockStartedAt: new Date().toISOString(),
			};
			await writeActiveSession(user.uid, active);
			router.replace("/session/coach");
		} finally {
			setStarting(false);
		}
	};

	return (
		<View
			style={{
				flex: 1,
				minHeight: 0,
				backgroundColor: theme.colors.background,
			}}
		>
			<Appbar.Header>
				<Appbar.BackAction onPress={goBack} />
				<Appbar.Content title={presetName || t("screen.session.setup.title")} />
				<Appbar.Action
					icon="pencil"
					accessibilityLabel={t("screen.session.setup.edit")}
					onPress={() =>
						router.push(`/session/preset-editor?presetId=${presetId}` as const)
					}
				/>
			</Appbar.Header>
			{loading ? (
				<LoadingScreen />
			) : (
				<ScreenContent gap={6} paddingBottom={24}>
					<View style={{ gap: space.sm }}>
						<Text variant="titleSmall">
							{t("screen.session.setup.preview")}
						</Text>
						{plan && plan.blocks.length > 0 ? (
							plan.blocks.map((block) => (
								<PreviewRow
									key={`${block.kind}:${block.pieceId ?? ""}:${blockSectionIds(block).join(",")}:${block.techniqueId ?? ""}:${block.allocatedMinutes}`}
									block={block}
								/>
							))
						) : settled.everyPieceReady ? (
							<Card mode="contained">
								<Card.Content>
									<Text variant="bodyMedium">
										{t("screen.session.setup.noContent")}
									</Text>
								</Card.Content>
							</Card>
						) : null}
						{plan?.omitted
							?.filter(
								(o) =>
									o.reason === "practiced-today" &&
									(settled.everyPieceReady || o.kind === "technique"),
							)
							.map((o) => (
								<OmittedRow key={`omitted:${o.kind}`} slot={o} />
							))}
						{plan && plan.blocks.length > 0 ? <TotalRow plan={plan} /> : null}
					</View>

					{optIn ? (
						<OptInRow
							optIn={optIn}
							checked={optInAccepted}
							onToggle={() => setOptInAccepted((v) => !v)}
						/>
					) : null}

					<Button
						mode="contained"
						onPress={handleStart}
						loading={starting}
						disabled={starting || !startable}
					>
						{t("screen.session.setup.start")}
					</Button>
				</ScreenContent>
			)}
		</View>
	);
}

/** Checkbox column width — the stale note lines up under the label, not the
 * box; `Checkbox.Item` renders its own box column here. */
const OPTIN_INDENT = 48;

function OmittedRow({ slot }: { slot: OmittedSlot }) {
	const { t } = useTranslation();
	const theme = useTheme();
	return (
		<View
			style={{
				flexDirection: "row",
				alignItems: "flex-start",
				gap: space.md,
			}}
		>
			<Text
				variant="bodyMedium"
				style={{ color: theme.colors.onSurfaceVariant, fontStyle: "italic" }}
			>
				{t(`screen.session.setup.allPracticedToday.${slot.kind}` as const, {
					minutes: displayMinutes(slot.redistributedMinutes).minutes,
				})}
			</Text>
		</View>
	);
}

/**
 * Closes the preview list so the plan reads as a receipt that adds up. Shows the
 * real total — allocated minutes plus whatever maintenance overran by — with a
 * `(+N)` suffix whenever the two differ.
 */
function TotalRow({ plan }: { plan: SessionPlan }) {
	const { t } = useTranslation();
	const theme = useTheme();
	const inflation = plan.inflationMinutes ?? 0;
	const total = displayMinutes(planTotalMinutes(plan));
	const label =
		inflation > 0
			? t("screen.session.setup.totalInflated", {
					minutes: total.minutes,
					extra: displayMinutes(inflation).minutes,
				})
			: t(minutesLabelKey(total.approx), { minutes: total.minutes });

	return (
		<View style={{ gap: space.sm }}>
			<Divider />
			<View
				style={{
					flexDirection: "row",
					alignItems: "flex-start",
					justifyContent: "space-between",
					gap: space.md,
				}}
			>
				<Text variant="bodyLarge" style={{ fontWeight: "600" }}>
					{t("screen.session.setup.totalLabel")}
				</Text>
				<Text
					variant="bodyLarge"
					style={{
						fontWeight: "600",
						color:
							inflation > 0 ? theme.colors.tertiary : theme.colors.onSurface,
					}}
				>
					{label}
				</Text>
			</View>
		</View>
	);
}

/**
 * The oversized-piece offer. A piece the planner can never fit is proposed as a
 * swap for the auto-picked maintenance group; the user decides whether the extra
 * minutes are worth it. Escalates visually once the piece goes stale.
 */
function OptInRow({
	optIn,
	checked,
	onToggle,
}: {
	optIn: MaintenanceOptIn;
	checked: boolean;
	onToggle: () => void;
}) {
	const { t } = useTranslation();
	const theme = useTheme();
	const extra = displayMinutes(optIn.extraMinutes).minutes;
	const days = optIn.daysSinceLastPracticed;
	const staleLabel =
		days >= 21
			? t("screen.session.setup.optIn.staleWeeks")
			: days >= 14
				? t("screen.session.setup.optIn.staleDays", { days })
				: null;

	return (
		<View style={{ gap: space.xs }}>
			<Checkbox.Item
				mode="android"
				position="leading"
				status={checked ? "checked" : "unchecked"}
				onPress={onToggle}
				label={t("screen.session.setup.optIn.label", { piece: optIn.title })}
				// Checkbox.Item takes no `accessibilityHint`, so the consequence of
				// ticking it is spelled out in the label the screen reader announces.
				accessibilityLabel={t("screen.session.setup.optIn.a11y", {
					piece: optIn.title,
					minutes: extra,
				})}
				style={{ paddingHorizontal: 0 }}
			/>
			<View
				style={{
					flexDirection: "row",
					alignItems: "center",
					gap: space.sm,
					paddingLeft: OPTIN_INDENT,
				}}
			>
				<Text
					variant="bodySmall"
					style={{ color: theme.colors.onSurfaceVariant }}
				>
					{t("screen.session.setup.optIn.extra", { minutes: extra })}
				</Text>
				{staleLabel ? (
					<View
						style={{
							backgroundColor: theme.colors.tertiaryContainer,
							borderRadius: radius.chip,
							paddingHorizontal: space.sm,
							paddingVertical: space.xxs,
						}}
					>
						<Text
							variant="bodySmall"
							style={{ color: theme.colors.onTertiaryContainer }}
						>
							{staleLabel}
						</Text>
					</View>
				) : null}
			</View>
		</View>
	);
}

function PreviewRow({ block }: { block: PlannedBlock }) {
	const { t } = useTranslation();
	const theme = useTheme();
	const kindLabel = t(`screen.session.block.${block.kind}` as const);
	const shown = displayMinutes(block.allocatedMinutes);
	const minutesLabel = t(minutesLabelKey(shown.approx), {
		minutes: shown.minutes,
	});
	const subtitleParts = [block.title, block.subtitle]
		.filter((x): x is string => !!x)
		.join(" / ");
	const reason = block.reason
		? reasonText(
				block.reason,
				block.kind === "warmup" ? null : (block.modeKey ?? null),
				t,
			)
		: null;

	return (
		<View
			style={{
				flexDirection: "row",
				alignItems: "flex-start",
				justifyContent: "space-between",
				gap: space.md,
			}}
		>
			<View style={{ flex: 1, minHeight: 0 }}>
				<Text variant="bodyLarge">{kindLabel}</Text>
				{subtitleParts ? (
					<Text
						variant="bodySmall"
						style={{ color: theme.colors.onSurfaceVariant }}
					>
						{subtitleParts}
					</Text>
				) : null}
				{reason ? (
					<Text
						variant="bodySmall"
						style={{ color: theme.colors.onSurfaceVariant }}
					>
						{reason}
					</Text>
				) : null}
			</View>
			<Text variant="bodyLarge">{minutesLabel}</Text>
		</View>
	);
}
