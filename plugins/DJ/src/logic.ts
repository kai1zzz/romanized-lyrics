// Decisions that don't need Tidal, kept apart so they can be tested: `pnpm run test`

/**
 * How many songs auto mode should add at the end of the queue.
 * None when the queue is empty: that's Tidal just opened (or the queue was cleared), not a queue running out. The
 * index can be left over from the previous session there (e.g. 9 of 0), which used to ask for `ahead + 10` songs.
 */
export const autoFillCount = (queueLength: number, currentIndex: number, ahead: number): number => {
	if (queueLength === 0) return 0;
	const upcoming = Math.max(0, queueLength - currentIndex - 1);
	return Math.max(0, Math.min(ahead, ahead - upcoming));
};

const STALL_SECONDS = 12;
const MAX_SKIPS_IN_A_ROW = 2;

/**
 * Decides when a track is stuck and should be skipped. Call `tick` once per second.
 * If the next tracks don't play either, the problem is the player and not the song: it gives up after a couple of
 * skips instead of running through the whole queue, until playback moves again.
 */
export const createWatchdog = () => {
	let stalled = 0;
	let lastPos = -1;
	let skips = 0;
	let gaveUp = false;
	return {
		tick(pos: number, playing: boolean, hasNext: boolean): "skip" | "give-up" | undefined {
			const moved = pos - lastPos;
			lastPos = pos;
			if (!playing) {
				stalled = 0;
				return undefined;
			}
			if (Math.abs(moved) >= 0.05) {
				stalled = 0;
				// Real playback (about a second per tick), not the jump from one track to the next
				if (moved > 0 && moved < 3) {
					skips = 0;
					gaveUp = false;
				}
				return undefined;
			}
			if (++stalled < STALL_SECONDS || !hasNext) return undefined;
			stalled = 0;
			if (skips < MAX_SKIPS_IN_A_ROW) {
				skips++;
				return "skip";
			}
			if (gaveUp) return undefined;
			gaveUp = true;
			return "give-up";
		},
		/** A new track started: give it its own time to load */
		newTrack() {
			stalled = 0;
		},
	};
};
