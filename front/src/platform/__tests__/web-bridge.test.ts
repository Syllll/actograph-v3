/** @jest-environment jsdom */
import { installWebBridge } from '../web-bridge';

describe('pont de démarrage web', () => {
  beforeEach(() => installWebBridge());
  afterEach(() => {
    delete window.api;
    jest.restoreAllMocks();
  });

  it('refuse les commandes natives et permet de libérer un abonnement', async () => {
    const api = window.api!;
    expect(api.getBackendConnection).toBeUndefined();
    expect(api.getServerStatus).toBeUndefined();
    const listener = jest.fn();
    const unsubscribe = api.on('server-status', listener);
    api.send('server-status', {});
    expect(listener).not.toHaveBeenCalled();
    unsubscribe();
    await expect(api.invoke('ensure-backend')).rejects.toThrow(
      'Unsupported in web: ensure-backend'
    );
  });

  it('ouvre uniquement des URL HTTP(S) absolues sans accès à la fenêtre parente', () => {
    const open = jest.spyOn(window, 'open').mockReturnValue(null);
    const api = window.api!;
    for (const url of ['javascript:alert(1)', 'file:///test', '/relative', '']) {
      api.openExternal(url);
    }
    expect(open).not.toHaveBeenCalled();
    for (const url of ['https://example.org/help', 'http://localhost:3000/']) {
      api.openExternal(url);
      expect(open).toHaveBeenLastCalledWith(url, '_blank', 'noopener');
    }
  });
});
