import { amsterdamOffsetMin } from '../time/sceneTime';

/** One calendar entry for the Amsterdam schedule panel. */
export interface CalEvent {
  title: string;
  /** ISO start time */
  start: string;
  end?: string;
  location?: string;
}

/** Swappable schedule source (mock now; a calendar feed later). */
export interface ScheduleAdapter {
  getEvents(): Promise<CalEvent[]>;
}

/** Amsterdam wall time `dayOffset` days from today at hh:mm, as an ISO string. */
function at(dayOffset: number, hh: number, mm = 0): string {
  const now = new Date();
  const off = amsterdamOffsetMin(now);
  const local = new Date(now.getTime() + off * 60_000); // Amsterdam wall clock in UTC fields
  const wall = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() + dayOffset, hh, mm);
  return new Date(wall - off * 60_000).toISOString();
}

/** Placeholder events so the panel has something to show. Replace with a real feed. */
export class MockSchedule implements ScheduleAdapter {
  async getEvents(): Promise<CalEvent[]> {
    return [
      { title: 'Stand-up with Juno', start: at(0, 9, 30), location: 'Video call' },
      { title: 'Coffee & sketching', start: at(0, 15, 0), location: 'The Copper Kettle' },
      { title: 'Climbing', start: at(1, 19, 0), location: 'Dock 9' },
      { title: 'Stream: night sky overlays', start: at(2, 20, 30), location: 'Studio' },
      { title: 'Raid night', start: at(3, 20, 0), location: 'Discord' },
      { title: 'Board games', start: at(5, 18, 30), location: 'The Rookery' },
    ];
  }
}
