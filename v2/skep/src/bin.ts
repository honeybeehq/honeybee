#!/usr/bin/env node
import { runSkep } from "./main.ts";

process.exitCode = await runSkep(process.argv.slice(2));
