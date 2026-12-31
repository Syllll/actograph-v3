import axios, { AxiosError, AxiosInstance, InternalAxiosRequestConfig } from 'axios';
import { api } from 'src/../lib-improba/boot/axios';
import { init } from '../axios';

jest.mock('src/platform/runtime', () => ({ isWeb: false }));
jest.mock('src/../lib-improba/boot/axios', () => ({ api: jest.fn() }), { virtual: true });

const HOUR = 60 * 60 * 1000;
const values = new Map<string, string>();
const previousStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');

let client: AxiosInstance;
/** Le jeton que le serveur local accepte. */
let accepted: string;
/** Jeton de chaque requête reçue par le serveur local. */
let received: string[];

const auth = {
  sharedState: { user: { id: 1 } as unknown, token: null as string | null, loginDate: null as Date | null },
  methods: {
    attemptLogin: jest.fn(),
    logout: jest.fn(() => { values.delete('token'); }),
  },
};

beforeEach(async () => {
  values.clear();
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value),
      removeItem: (key: string) => values.delete(key),
    },
  });
  accepted = 'new';
  received = [];
  client = axios.create({
    adapter: async (config: InternalAxiosRequestConfig) => {
      const token = String(config.headers.Authorization).replace('Bearer ', '');
      received.push(token);
      await Promise.resolve();
      const response = { config, data: config.url, status: 200, statusText: '', headers: {} };
      if (token === accepted) return response;
      throw new AxiosError('Unauthorized', '401', config, null, { ...response, status: 401 });
    },
  });
  (api as jest.Mock).mockReturnValue(client);
  auth.methods.logout.mockClear();
  auth.methods.attemptLogin.mockReset().mockResolvedValue(undefined);
  await init(auth);

  values.set('token', 'old');
  auth.sharedState.loginDate = new Date();
  auth.methods.attemptLogin.mockReset().mockImplementation(async () => {
    await new Promise((resolve) => setTimeout(resolve, 5));
    values.set('token', 'new');
    auth.sharedState.loginDate = new Date();
  });
});

afterAll(() => {
  if (previousStorage) Object.defineProperty(globalThis, 'localStorage', previousStorage);
  else Reflect.deleteProperty(globalThis, 'localStorage');
});

describe('desktop session renewal', () => {
  it('replays every request refused at the same time, after a single renewal', async () => {
    const responses = await Promise.all(['/a', '/b', '/c'].map((url) => client.get(url)));

    expect(responses.map((response) => response.data)).toEqual(['/a', '/b', '/c']);
    expect(auth.methods.attemptLogin).toHaveBeenCalledTimes(1);
    expect(auth.methods.logout).not.toHaveBeenCalled();
  });

  it('renews an old session before sending, as when the computer wakes up', async () => {
    auth.sharedState.loginDate = new Date(Date.now() - 2 * HOUR);

    await Promise.all([client.get('/a'), client.get('/b')]);

    expect(received).toEqual(['new', 'new']);
    expect(auth.methods.attemptLogin).toHaveBeenCalledTimes(1);
  });

  it('does not renew a recent session', async () => {
    accepted = 'old';
    await client.get('/a');
    expect(auth.methods.attemptLogin).not.toHaveBeenCalled();
  });

  it('leaves the session once when it cannot be renewed', async () => {
    auth.methods.attemptLogin.mockRejectedValue(new Error('expired'));

    const results = await Promise.allSettled([client.get('/a'), client.get('/b')]);

    expect(results.map((result) => result.status)).toEqual(['rejected', 'rejected']);
    expect(auth.methods.logout).toHaveBeenCalledTimes(1);
  });

  it('does not replay a request twice', async () => {
    accepted = 'never';
    await expect(client.get('/a')).rejects.toMatchObject({ response: { status: 401 } });
    expect(received).toEqual(['old', 'new']);
  });
});
