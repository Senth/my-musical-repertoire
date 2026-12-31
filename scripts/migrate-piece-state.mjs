#!/usr/bin/env node
import { parseArgs } from "node:util";
import { applicationDefault, initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";

const MAX_BATCH = 400;
const USAGE =
	"Usage: node scripts/migrate-piece-state.mjs --project <id> [--dry-run]";

function readArgs() {
	try {
		const { values } = parseArgs({
			options: {
				project: { type: "string" },
				"dry-run": { type: "boolean", default: false },
				help: { type: "boolean", short: "h", default: false },
			},
		});
		if (values.help) {
			console.log(USAGE);
			process.exit(0);
		}
		if (!values.project) throw new Error("Missing required --project <id>");
		return { project: values.project, dryRun: values["dry-run"] };
	} catch (err) {
		console.error(err.message);
		console.error(USAGE);
		process.exit(1);
	}
}

const { project, dryRun } = readArgs();
console.log(
	`Project: ${project}${dryRun ? " (dry run, nothing is written)" : ""}`,
);

initializeApp({ credential: applicationDefault(), projectId: project });
const db = getFirestore();

const snap = await db.collectionGroup("pieces").select("state").get();
const missing = snap.docs.filter((doc) => doc.get("state") == null);
console.log(`Found: ${snap.size}`);
console.log(`Missing a status: ${missing.length}`);

let written = 0;
try {
	for (let i = 0; !dryRun && i < missing.length; i += MAX_BATCH) {
		const chunk = missing.slice(i, i + MAX_BATCH);
		const batch = db.batch();
		for (const doc of chunk) {
			batch.update(
				doc.ref,
				{ state: "maintenance" },
				{ lastUpdateTime: doc.updateTime },
			);
		}
		await batch.commit();
		written += chunk.length;
	}
} catch (err) {
	console.error(
		`Write failed (code ${err.code ?? "unknown"}). A piece may have changed during the run. Run it again.`,
	);
	process.exitCode = 1;
}
console.log(`Written: ${written}`);
