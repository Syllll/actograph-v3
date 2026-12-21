/** Le serveur et le CLI doivent choisir explicitement la même base. */
export function validateWebDatabase(env: NodeJS.ProcessEnv) {
  if (env.DB_TYPE !== 'postgres') {
    throw new Error('Web mode requires DB_TYPE=postgres');
  }
  for (const key of ['DB_HOST', 'DB_NAME', 'DB_USERNAME', 'DB_PASSWORD']) {
    if (!env[key]?.trim()) throw new Error('Missing ' + key);
  }
  for (const [key, max] of [
    ['DB_PORT', 65535],
    ['DB_POOL_SIZE', 50],
  ] as const) {
    const value = env[key];
    if (
      value !== undefined &&
      (!/^[1-9]\d*$/.test(value) || Number(value) > max)
    ) {
      throw new Error('Invalid ' + key);
    }
  }
  if (
    ![undefined, 'true', 'false'].includes(env.DB_SSL) ||
    (env.DB_SSLCERT && env.DB_SSL === 'false')
  ) {
    throw new Error('Invalid DB_SSL');
  }
}
