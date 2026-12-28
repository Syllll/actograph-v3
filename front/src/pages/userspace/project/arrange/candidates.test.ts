import type { ProjectCandidate } from '@actograph/core';
import { useCandidates } from './candidates';

const found = [{ id: 1 }] as ProjectCandidate[];

describe('chronicles that can enter a project', () => {
  it('are read once, with one request at a time', async () => {
    const read = jest.fn().mockResolvedValue(found);
    const c = useCandidates(read, jest.fn());
    await Promise.all([c.load(), c.load()]);
    await c.load();
    expect(read).toHaveBeenCalledTimes(1);
    expect(c.candidates.value).toEqual(found);
    expect(c.loading.value).toBe(false);
  });

  it('are asked again after a failure', async () => {
    const report = jest.fn();
    const read = jest
      .fn()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValue(found);
    const c = useCandidates(read, report);
    await c.load();
    expect(report).toHaveBeenCalledTimes(1);
    await c.load();
    expect(c.candidates.value).toEqual(found);
  });

  it('forget an answer that comes after the window was closed', async () => {
    let answer: (o: ProjectCandidate[]) => void = () => undefined;
    const read = () =>
      new Promise<ProjectCandidate[]>((resolve) => (answer = resolve));
    const c = useCandidates(read, jest.fn());
    const asked = c.load();
    c.forget();
    answer(found);
    await asked;
    expect(c.candidates.value).toEqual([]);
  });
});
