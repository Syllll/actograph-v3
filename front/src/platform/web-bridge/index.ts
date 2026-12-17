type StartupBridge = Pick<
  NonNullable<Window['api']>,
  'send' | 'invoke' | 'on' | 'openExternal'
>;

export function installWebBridge(): void {
  const api: StartupBridge = {
    send: () => undefined,
    invoke: async (channel) => {
      throw new Error(`Unsupported in web: ${channel}`);
    },
    on: () => () => undefined,
    openExternal(url) {
      let target: URL;
      try {
        target = new URL(url);
      } catch {
        return;
      }
      if (target.protocol === 'https:' || target.protocol === 'http:') {
        window.open(target.href, '_blank', 'noopener');
      }
    },
  };
  Object.assign(window, { api });
}
