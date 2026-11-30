import { CLIENT_NAME } from "./name.ts";

export async function runSkep(argv: string[]): Promise<number> {
  if (argv[0] === "--version" || argv[0] === "-v") {
    process.stdout.write(`${CLIENT_NAME} 0.0.1\n`);
    return 0;
  }
  process.stderr.write(`${CLIENT_NAME}: nothing to show yet\n`);
  return 1;
}
