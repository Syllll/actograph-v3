import { exampleCopyMeta } from './example-copy-meta';

const dayIn = (date: Date, timeZone: string) =>
  new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);

describe('exampleCopyMeta', () => {
  it('pose le fuseau du poste quand l’exemple n’en a pas', () => {
    expect(exampleCopyMeta({ entryMode: 'manual' }, 'America/New_York')).toEqual({
      entryMode: 'manual',
      timeZone: 'America/New_York',
    });
    expect(exampleCopyMeta(null, 'Europe/Paris')).toEqual({ timeZone: 'Europe/Paris' });
  });

  it('garde le fuseau déclaré par l’exemple, donc le bon jour des dates seules', () => {
    const meta = { readingsView: 'ranges', timeZone: 'Europe/Paris' };
    expect(exampleCopyMeta(meta, 'Pacific/Kiritimati')).toBeNull();
    // Midi à Paris reste le même jour affiché dans le fuseau conservé,
    // alors qu'il passerait au lendemain à Kiritimati (UTC+14).
    const master = new Date('2009-01-05T11:00:00.000Z');
    expect(dayIn(master, meta.timeZone)).toBe('2009-01-05');
    expect(dayIn(master, 'Pacific/Kiritimati')).toBe('2009-01-06');
  });
});
