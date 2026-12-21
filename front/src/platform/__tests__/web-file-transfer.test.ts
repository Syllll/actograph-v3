/** @jest-environment jsdom */
import { WebFileRegistry } from '../web-bridge/file-registry';

class TestBroadcastChannel {
  static channels = new Set<TestBroadcastChannel>();
  static allowTransfer = true;
  onmessage: ((event: { data: unknown }) => void) | null = null;

  constructor(private readonly name: string) {
    TestBroadcastChannel.channels.add(this);
  }

  postMessage(data: { type: string }) {
    if (!TestBroadcastChannel.allowTransfer && data.type === 'file:response') {
      throw new DOMException('File clone unavailable', 'DataCloneError');
    }
    for (const channel of TestBroadcastChannel.channels) {
      if (this.name === channel.name && this !== channel) channel.onmessage?.({ data });
    }
  }

  close() {
    TestBroadcastChannel.channels.delete(this);
  }
}

describe('transfert local de la vidéo', () => {
  const originalChannel = globalThis.BroadcastChannel;

  beforeEach(() => {
    jest.useFakeTimers();
    Object.assign(globalThis, { BroadcastChannel: TestBroadcastChannel });
    TestBroadcastChannel.allowTransfer = true;
  });

  afterEach(() => {
    TestBroadcastChannel.channels.clear();
    Object.assign(globalThis, { BroadcastChannel: originalChannel });
    jest.useRealTimers();
  });

  it('partage le File entre les panneaux de la même chronique et session', async () => {
    const owner = new WebFileRegistry(() => 'session-a');
    const panel = new WebFileRegistry(() => 'session-a');
    const file = new File(['local'], 'observation.webm');
    const path = owner.register(file, true);
    owner.setMediaScope(7, path);
    panel.setMediaScope(7, path);
    await expect(panel.stat(path)).resolves.toBe(file);
    expect(panel.getDataFile(path)).toBeUndefined();
  });

  it('ignore les requêtes des autres chroniques, sessions et chemins actifs', async () => {
    const owner = new WebFileRegistry(() => 'session-a');
    const otherObservation = new WebFileRegistry(() => 'session-a');
    const otherSession = new WebFileRegistry(() => 'session-b');
    const otherPath = new WebFileRegistry(() => 'session-a');
    const path = owner.register(new File(['local'], 'observation.webm'), true);
    owner.setMediaScope(7, path);
    otherObservation.setMediaScope(8, path);
    otherSession.setMediaScope(7, path);
    otherPath.setMediaScope(7, 'webfile://other/observation.webm');
    const requests = [otherObservation.stat(path), otherSession.stat(path), otherPath.stat(path)];
    jest.advanceTimersByTime(800);
    await expect(Promise.all(requests)).resolves.toEqual([undefined, undefined, undefined]);
  });

  it('laisse choisir le fichier sur place si le navigateur refuse le clonage de File', async () => {
    TestBroadcastChannel.allowTransfer = false;
    const owner = new WebFileRegistry(() => 'session-a');
    const panel = new WebFileRegistry(() => 'session-a');
    const file = new File(['local'], 'observation.webm');
    const path = owner.register(file, true);
    owner.setMediaScope(7, path);
    panel.setMediaScope(7, path);
    const request = panel.stat(path);
    jest.advanceTimersByTime(800);
    await expect(request).resolves.toBeUndefined();
    const localPath = panel.register(file, true);
    panel.setMediaScope(7, localPath);
    await expect(panel.stat(localPath)).resolves.toBe(file);
  });

  it('annule une recherche et libère les références si la session disparaît', async () => {
    let session: string | null = 'session-a';
    const owner = new WebFileRegistry(() => session);
    const panel = new WebFileRegistry(() => 'session-a');
    const path = owner.register(new File(['local'], 'observation.webm'), true);
    owner.setMediaScope(7, path);
    panel.setMediaScope(7, path);
    session = null;
    const request = panel.stat(path);
    expect(TestBroadcastChannel.channels.size).toBe(1);
    panel.clear();
    await expect(request).resolves.toBeUndefined();
    await expect(owner.stat(path)).resolves.toBeUndefined();
    expect(TestBroadcastChannel.channels.size).toBe(0);
  });
});
