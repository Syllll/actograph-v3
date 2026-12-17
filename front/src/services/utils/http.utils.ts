export default {
  apiUrl(): string {
    if (
      process.env.MODE === 'electron' &&
      process.env.ACTOGRAPH_DESKTOP_CHANNEL === 'test'
    ) {
      // Axios obtains the authoritative connection from the preload. Keep
      // relative URLs when the window was opened without the port parameter.
      const parameter = new URL(window.location.href).searchParams.get('serverPort');
      const port = Number(parameter);
      return parameter && /^\d+$/.test(parameter) && port > 0 && port <= 65535
        ? `http://127.0.0.1:${port}`
        : '';
    }

    let apiUrl = process.env.API_URL || '';
    if (!apiUrl) {
      const w = window as any;
      const s = self as any;
      apiUrl = !s.__IS_WORKER ? w.__API_URL : s.__API_URL;
    }

    // Most business services prepend apiUrl to each request. Resolve /api
    // once to prevent Axios from prepending the same base path a second time.
    if (process.env.MODE === 'spa' && apiUrl?.startsWith('/')) {
      return new URL(apiUrl, self.location.origin).href.replace(/\/+$/, '');
    }

    // If electron is running in production mode, the api url is localhost:serverPort
    // The server port is retrieved from the main process
    if (process.env.MODE === 'electron' && process.env.PROD) {
      // Get the server port from the url usin the window object
      const url = new URL(window.location.href);

      const serverPort = url.searchParams.get('serverPort');
      if (serverPort) {
        return `http://127.0.0.1:${serverPort}`;
      }
    }

    return apiUrl || 'http://127.0.0.1';
  },
};
