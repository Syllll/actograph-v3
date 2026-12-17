export const isDesktop = process.env.MODE === 'electron';
export const isWeb = process.env.MODE === 'spa';
export const isDesktopTest = isDesktop && process.env.ACTOGRAPH_DESKTOP_CHANNEL === 'test';
export const cloudEnabled = !isWeb && !isDesktopTest;
