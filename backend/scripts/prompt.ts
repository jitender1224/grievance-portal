/** Hidden password prompt for the local seed scripts: never echoed, never taken from argv. */
let pipedLines: Promise<string[]> | undefined;
/** Non-TTY stdin is read once; each prompt then takes the next line (password, then confirmation). */
function nextPipedLine(): Promise<string> {
  pipedLines ??= new Promise((resolve) => {
    let data = '';
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', (chunk) => (data += chunk));
    process.stdin.on('end', () => resolve(data.split(/\r?\n/)));
  });
  return pipedLines.then((lines) => lines.shift() ?? '');
}

export function readHidden(prompt: string): Promise<string> {
  const { stdin, stdout } = process;
  if (!stdin.isTTY) return nextPipedLine();
  return new Promise((resolve, reject) => {
    stdout.write(prompt);
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding('utf8');
    let value = '';
    const onData = (ch: string) => {
      if (ch === '\u0003') {
        stdin.setRawMode(false);
        reject(new Error('Cancelled'));
      } else if (ch === '\r' || ch === '\n') {
        stdin.setRawMode(false);
        stdin.pause();
        stdin.off('data', onData);
        stdout.write('\n');
        resolve(value);
      } else if (ch === '\u007f') {
        value = value.slice(0, -1);
      } else {
        value += ch;
      }
    };
    stdin.on('data', onData);
  });
}
