// Quick check of the DJ's decisions outside Tidal: `pnpm run test`
import { autoFillCount, createWatchdog, djSlot, planMoves } from "../src/logic";

let failed = 0;
const check = (name: string, got: unknown, expected: unknown) => {
	const ok = JSON.stringify(got) === JSON.stringify(expected);
	if (!ok) failed++;
	console.log(`${ok ? "OK  " : "FAIL"} ${name} -> ${JSON.stringify(got)}${ok ? "" : `   (esperado: ${JSON.stringify(expected)})`}`);
};

console.log("--- DJ: cuántas canciones añadir");
check("cola vacía al abrir Tidal", autoFillCount(0, 0, 3, false), 0);
check("cola vacía con índice antiguo (9 de 0)", autoFillCount(0, 9, 3, true), 0);
check("al abrir Tidal con 1 canción, sin sonar (17 dic)", autoFillCount(1, 0, 3, false), 0);
check("en pausa en la última canción", autoFillCount(5, 4, 3, false), 0);
check("índice fuera de la cola", autoFillCount(2, 9, 3, true), 3);
check("última canción sonando", autoFillCount(1, 0, 3, true), 3);
check("queda una por delante", autoFillCount(5, 3, 3, true), 2);
check("quedan de sobra", autoFillCount(100, 2, 3, true), 0);

/** Runs the watchdog for `seconds`; a skip starts a new track. Returns what it did and when. */
const run = (dog: ReturnType<typeof createWatchdog>, seconds: number, pos: (s: number) => number, playing = true, hasNext = true) => {
	const out: string[] = [];
	for (let s = 1; s <= seconds; s++) {
		const action = dog.tick(pos(s), playing, hasNext);
		if (action) out.push(`${action}@${s}`);
		if (action === "skip") dog.newTrack();
	}
	return out;
};

console.log("--- DJ: vigilante");
check("reproducción normal", run(createWatchdog(), 300, (s) => s), []);
check("en pausa", run(createWatchdog(), 300, () => 42, false), []);
check("sin siguiente canción", run(createWatchdog(), 300, () => 0, true, false), []);
check("reproductor colgado: 2 saltos y se rinde", run(createWatchdog(), 600, () => 255.975), ["skip@13", "skip@25", "give-up@37"]);
const dog = createWatchdog();
run(dog, 600, () => 0);
check("vuelve a sonar", run(dog, 60, (s) => s), []);
check("y otra canción atascada sí se salta", run(dog, 14, () => 60), ["skip@12"]);

// ---------------------------------------------------------------------------
// Queue: a copy of Tidal's local queue rules (desktop.tidal.com, 2026-12-10), to check where the DJ's songs end up
// ---------------------------------------------------------------------------

type Item = { mediaItemId: string; priority: string };
type Queue = { elements: Item[]; currentIndex: number };

/** After every change: played "Tu cola" songs are deleted, the other played ones become history */
const settle = ({ elements, currentIndex }: Queue): Queue => {
	const kept = elements.filter((e, i) => !(e.priority === "priority_keep" && i < currentIndex));
	const index = currentIndex - (elements.length - kept.length);
	return {
		currentIndex: index,
		elements: kept.map((e, i) =>
			i < index ? { ...e, priority: "priority_history" } : e.priority === "priority_history" ? { ...e, priority: "priority_none" } : e,
		),
	};
};
const move = (q: Queue, { fromIndex, toIndex }: { fromIndex: number; toIndex: number }): Queue => {
	const to = toIndex > q.elements.length ? q.elements.length - 1 : toIndex;
	const lastKeep = q.elements.map((e) => e.priority).lastIndexOf("priority_keep");
	const limit = q.elements[fromIndex].priority === "priority_keep" ? lastKeep + 1 : lastKeep;
	const becomesKeep = lastKeep > q.currentIndex && (q.currentIndex === to - 1 || to <= limit + 1);
	const elements = [...q.elements];
	elements.splice(to, 0, { ...q.elements[fromIndex], priority: becomesKeep ? "priority_keep" : "priority_none" });
	elements.splice(fromIndex < to ? fromIndex : fromIndex + 1, 1);
	return settle({ ...q, elements });
};
const next = (q: Queue): Queue => settle({ ...q, currentIndex: Math.min(q.currentIndex + 1, q.elements.length - 1) });

const isPick = (id: string) => id.startsWith("dj");
const addPicks = (q: Queue, ids: string[]): Queue => {
	const { afterIndex } = djSlot(q.elements, q.currentIndex, isPick);
	const appended = settle({ ...q, elements: [...q.elements, ...ids.map((mediaItemId) => ({ mediaItemId, priority: "priority_none" }))] });
	return planMoves(q.elements, q.currentIndex, afterIndex, ids.length).reduce(move, appended);
};
/** "a! b c+" -> a playing, c in "Tu cola" */
const queue = (text: string): Queue => {
	const parts = text.split(" ");
	return {
		currentIndex: parts.findIndex((p) => p.includes("!")),
		elements: parts.map((p) => ({ mediaItemId: p.replace(/[!+]/g, ""), priority: p.includes("+") ? "priority_keep" : "priority_none" })),
	};
};
const show = (q: Queue) =>
	q.elements.map((e, i) => `${e.mediaItemId}${i === q.currentIndex ? "!" : ""}${e.priority === "priority_keep" ? "+" : ""}`).join(" ");

console.log("--- DJ: dónde van sus canciones (! = sonando, + = Tu cola)");
const placed = (start: string, ids: string[]) => show(addPicks(queue(start), ids));
check("sin nada más", placed("a!", ["dj1", "dj2"]), "a! dj1 dj2");
check("antes del resto del álbum", placed("a! b c", ["dj1", "dj2"]), "a! dj1 dj2 b c");
check("detrás de Tu cola", placed("a! u1+ u2+", ["dj1", "dj2"]), "a! u1+ u2+ dj1 dj2");
check("entre Tu cola y el resto", placed("a! u1+ u2+ b c", ["dj1", "dj2", "dj3"]), "a! u1+ u2+ dj1 dj2 dj3 b c");
check("Tu cola y una sola detrás", placed("a! u1+ b", ["dj1", "dj2"]), "a! u1+ dj1 dj2 b");
check("detrás de las suyas", placed("a! u1+ dj1 dj2 b", ["dj3"]), "a! u1+ dj1 dj2 dj3 b");
check("sonando una de Tu cola", placed("a!+ u1+ b", ["dj1"]), "a!+ u1+ dj1 b");
check("sonando la última de Tu cola", placed("a!+ b", ["dj1"]), "a!+ dj1 b");
check("cola como la del 11 dic", placed("a! dj1+ dj2+ u1+ u2+", ["dj3"]), "a! dj1+ dj2+ u1+ u2+ dj3");
const slot = djSlot(queue("a! dj1+ u1+ u2+ dj2 b").elements, 0, isPick);
check("cuenta las suyas y las tuyas", slot, { afterIndex: 4, ahead: 2, userQueued: 2 });

// A whole session: 2 songs of yours queued on an album, the DJ keeping 3 lined up
let q = addPicks(queue("a! u1+ u2+ b c"), ["dj1", "dj2", "dj3"]);
for (let n = 4; n <= 8; n++) {
	q = next(q);
	if (djSlot(q.elements, q.currentIndex, isPick).ahead < 3) q = addPicks(q, [`dj${n}`]);
}
check("sesión entera: historial", q.elements.slice(0, q.currentIndex).map((e) => e.mediaItemId), ["a", "dj1", "dj2"]);
check("sesión entera: lo que sigue", show({ elements: q.elements.slice(q.currentIndex), currentIndex: 0 }), "dj3! dj6 dj7 dj8 b c");

console.log(failed === 0 ? "\nTodo OK" : `\n${failed} fallos`);
if (failed > 0) process.exit(1);
