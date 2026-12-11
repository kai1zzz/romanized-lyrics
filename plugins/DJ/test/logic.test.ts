// Quick check of the DJ's decisions outside Tidal: `pnpm run test`
import { autoFillCount, createWatchdog } from "../src/logic";

let failed = 0;
const check = (name: string, got: unknown, expected: unknown) => {
	const ok = JSON.stringify(got) === JSON.stringify(expected);
	if (!ok) failed++;
	console.log(`${ok ? "OK  " : "FAIL"} ${name} -> ${JSON.stringify(got)}${ok ? "" : `   (esperado: ${JSON.stringify(expected)})`}`);
};

console.log("--- DJ: cuántas canciones añadir");
check("cola vacía al abrir Tidal", autoFillCount(0, 0, 3), 0);
check("cola vacía con índice antiguo (9 de 0)", autoFillCount(0, 9, 3), 0);
check("índice fuera de la cola", autoFillCount(2, 9, 3), 3);
check("última canción", autoFillCount(1, 0, 3), 3);
check("queda una por delante", autoFillCount(5, 3, 3), 2);
check("quedan de sobra", autoFillCount(100, 2, 3), 0);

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

console.log(failed === 0 ? "\nTodo OK" : `\n${failed} fallos`);
if (failed > 0) process.exit(1);
