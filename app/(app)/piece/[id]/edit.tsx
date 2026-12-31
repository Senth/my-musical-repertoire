import { useLocalSearchParams } from "expo-router";
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { View } from "react-native";
import { Button, Switch, Text, TextInput, useTheme } from "react-native-paper";
import { HistoryAutocompleteInput } from "@/components/piece/HistoryAutocompleteInput";
import { LoadingScreen, MessageScreen } from "@/components/ui/CenteredScreen";
import { DropdownField } from "@/components/ui/DropdownField";
import { FormScaffold } from "@/components/ui/FormScaffold";
import { FormTextField } from "@/components/ui/FormTextField";
import { usePiece, usePiecesByState, useUpdatePiece } from "@/hooks/use-pieces";
import { useUpNavigation } from "@/hooks/use-up-navigation";
import { PIECE_STATES, type PieceState } from "@/models/piece";
import { space } from "@/theme/tokens";
import { UNSHELVED_PIECE_STATES } from "@/utils/list-filtering";
import {
	collectionSuggestions,
	composerSuggestions,
} from "@/utils/suggestions";
import { validateBpm, validateDuration } from "@/utils/validation";

export default function EditPieceScreen() {
	const { t } = useTranslation();
	const theme = useTheme();
	const { id } = useLocalSearchParams<{ id: string }>();
	const goBack = useUpNavigation(`/piece/${id}`);
	const { pieces } = usePiecesByState(UNSHELVED_PIECE_STATES);
	const { piece, loading: pieceLoading } = usePiece(id);
	const { updatePiece } = useUpdatePiece();

	const [title, setTitle] = useState(piece?.title ?? "");
	const [composer, setComposer] = useState(piece?.composer ?? "");
	const [collectionName, setCollectionName] = useState(
		piece?.collectionName ?? "",
	);
	const [state, setState] = useState<PieceState>(piece?.state ?? "learning");
	const [targetTempoBpmText, setTargetTempoBpmText] = useState(
		piece?.targetTempoBpm?.toString() ?? "",
	);
	const [durationMinutesText, setDurationMinutesText] = useState(
		piece?.durationSeconds != null
			? String(Math.round(piece.durationSeconds / 60))
			: "",
	);
	const [difficulty, setDifficulty] = useState<string | null>(
		piece?.difficulty?.toString() ?? null,
	);
	const [notes, setNotes] = useState(piece?.notes ?? "");
	const [allSectionsAdded, setAllSectionsAdded] = useState(
		piece?.allSectionsAdded ?? false,
	);
	const [loading, setLoading] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const [titleError, setTitleError] = useState<string | null>(null);
	const [composerError, setComposerError] = useState<string | null>(null);
	const [bpmError, setBpmError] = useState<string | null>(null);
	const [durationError, setDurationError] = useState<string | null>(null);
	const [seededId, setSeededId] = useState<string>();

	const validateTitle = (): string | null => {
		const err = !title.trim()
			? t("screen.editPiece.error.titleRequired")
			: null;
		setTitleError(err);
		return err;
	};

	const validateComposer = (): string | null => {
		const err = !composer.trim()
			? t("screen.editPiece.error.composerRequired")
			: null;
		setComposerError(err);
		return err;
	};

	const handleBpmBlur = () => {
		setBpmError(validateBpm(targetTempoBpmText, t));
	};

	const handleDurationBlur = () => {
		setDurationError(validateDuration(durationMinutesText, t));
	};

	// Seed form once the piece loads from Firestore (avoids resetting user edits on re-renders)
	useEffect(() => {
		if (piece && seededId !== id) {
			setTitle(piece.title);
			setComposer(piece.composer);
			setCollectionName(piece.collectionName ?? "");
			setState(piece.state);
			setTargetTempoBpmText(piece.targetTempoBpm?.toString() ?? "");
			setDurationMinutesText(
				piece.durationSeconds != null
					? String(Math.round(piece.durationSeconds / 60))
					: "",
			);
			setDifficulty(piece.difficulty?.toString() ?? null);
			setNotes(piece.notes ?? "");
			setAllSectionsAdded(piece.allSectionsAdded ?? false);
			setSeededId(id);
		}
	}, [piece, seededId, id]);

	const stateOptions = PIECE_STATES.map((s) => ({
		value: s,
		label: t(`piece.state.${s}`),
	}));

	const composerOptions = useMemo(
		() => composerSuggestions(pieces, composer),
		[pieces, composer],
	);

	const collectionOptions = useMemo(
		() => collectionSuggestions(pieces, composer, collectionName),
		[pieces, composer, collectionName],
	);

	const difficultyOptions = [
		{ value: null, label: t("piece.difficulty.notSet") },
		...([1, 2, 3, 4, 5] as const).map((d) => ({
			value: String(d),
			label: t(`piece.difficulty.${d}`),
		})),
	];

	const handleSave = async () => {
		const titleErr = validateTitle();
		const composerErr = validateComposer();
		const bpmErr = validateBpm(targetTempoBpmText, t);
		setBpmError(bpmErr);
		const durationErr = validateDuration(durationMinutesText, t);
		setDurationError(durationErr);
		if (titleErr || composerErr || bpmErr || durationErr) return;
		if (!id) return;

		const targetTempoBpm = targetTempoBpmText.trim()
			? Number.parseInt(targetTempoBpmText.trim(), 10) || null
			: null;

		const durationSeconds = durationMinutesText.trim()
			? Number.parseInt(durationMinutesText.trim(), 10) * 60
			: null;

		const parsedDifficulty = difficulty
			? (Number.parseInt(difficulty, 10) as 1 | 2 | 3 | 4 | 5)
			: null;

		setLoading(true);
		setError(null);

		try {
			await updatePiece(id, {
				title: title.trim(),
				composer: composer.trim(),
				collectionName: collectionName.trim() || null,
				state,
				targetTempoBpm,
				durationSeconds,
				difficulty: parsedDifficulty,
				notes: notes.trim() || null,
				allSectionsAdded,
			});
			goBack();
		} catch {
			setError(t("error.firebase"));
		} finally {
			setLoading(false);
		}
	};

	const formContent = (
		<View style={{ gap: space.lg }}>
			<FormTextField
				label={t("screen.editPiece.titleLabel")}
				value={title}
				onChangeText={setTitle}
				autoFocus
				error={titleError}
				onBlur={() => validateTitle()}
			/>

			<HistoryAutocompleteInput
				label={t("screen.editPiece.composerLabel")}
				value={composer}
				onChangeText={(text) => {
					setComposer(text);
					if (composerError) validateComposer();
				}}
				error={!!composerError}
				helperText={composerError ?? undefined}
				suggestions={composerOptions}
			/>

			<HistoryAutocompleteInput
				label={t("screen.editPiece.collectionLabel")}
				value={collectionName}
				onChangeText={setCollectionName}
				suggestions={collectionOptions}
			/>

			<DropdownField
				label={t("screen.editPiece.stateLabel")}
				value={state}
				options={stateOptions}
				onChange={(v) => setState((v as PieceState) ?? "learning")}
			/>

			<FormTextField
				label={t("screen.editPiece.targetTempoBpmLabel")}
				value={targetTempoBpmText}
				onChangeText={setTargetTempoBpmText}
				keyboardType="numeric"
				error={bpmError}
				onBlur={handleBpmBlur}
			/>

			<FormTextField
				label={t("screen.editPiece.durationLabel")}
				value={durationMinutesText}
				onChangeText={setDurationMinutesText}
				keyboardType="numeric"
				error={durationError}
				onBlur={handleDurationBlur}
			/>

			<DropdownField
				label={t("screen.editPiece.difficultyLabel")}
				value={difficulty}
				options={difficultyOptions}
				onChange={setDifficulty}
			/>

			<TextInput
				label={t("screen.editPiece.notesLabel")}
				aria-label={t("screen.editPiece.notesLabel")}
				value={notes}
				onChangeText={setNotes}
				mode="outlined"
				multiline
				numberOfLines={3}
			/>

			<View
				style={{
					flexDirection: "row",
					alignItems: "center",
					justifyContent: "space-between",
					gap: space.md,
				}}
			>
				<View style={{ flex: 1, minHeight: 0 }}>
					<Text variant="bodyLarge">
						{t("screen.editPiece.allSectionsAdded")}
					</Text>
					<Text
						variant="bodySmall"
						style={{ color: theme.colors.onSurfaceVariant }}
					>
						{t("screen.editPiece.allSectionsAddedHelp")}
					</Text>
				</View>
				<Switch
					value={allSectionsAdded}
					onValueChange={setAllSectionsAdded}
					accessibilityLabel={t("screen.editPiece.allSectionsAdded")}
				/>
			</View>

			<Button
				mode="contained"
				onPress={handleSave}
				loading={loading}
				disabled={loading}
			>
				{t("screen.editPiece.save")}
			</Button>
		</View>
	);

	if (seededId !== id) {
		return pieceLoading || piece ? (
			<LoadingScreen />
		) : (
			<MessageScreen message={t("screen.pieceDetail.pieceNotFound")} />
		);
	}

	return (
		<FormScaffold
			title={t("screen.editPiece.title")}
			onBack={goBack}
			error={error}
			onDismissError={() => setError(null)}
		>
			{formContent}
		</FormScaffold>
	);
}
