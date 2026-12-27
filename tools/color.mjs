// Color for a terminal. A file or another program gets plain text, and so does anyone who sets NO_COLOR.
const color = (code) => (text) => (process.stdout.isTTY && process.stdout.hasColors() ? `\x1b[${code}m${text}\x1b[0m` : text);
export const green = color('1;32');
export const red = color('1;31');
