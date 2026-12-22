import { TuiDay, TuiTime } from '@taiga-ui/cdk';
import { dayTimeToLocalInput, isoToDayTime } from './day-time';

describe('day-time', () => {
  it('round-trips a local instant through tuiInputDateTime values', () => {
    const local = new Date(2027, 2, 8, 9, 30);
    const [day, time] = isoToDayTime(local.toISOString());
    expect(day.daySame(new TuiDay(2027, 2, 8))).toBeTrue();
    expect(time.toString()).toBe('09:30');
    expect(dayTimeToLocalInput([day, time])).toBe('2027-03-08T09:30');
  });

  it('returns empty while the time is missing', () => {
    expect(dayTimeToLocalInput([new TuiDay(2027, 0, 1), null])).toBe('');
    expect(dayTimeToLocalInput(null)).toBe('');
  });

  it('pads single-digit parts', () => {
    expect(dayTimeToLocalInput([new TuiDay(2027, 0, 5), new TuiTime(7, 5)])).toBe('2027-01-05T07:05');
  });
});
