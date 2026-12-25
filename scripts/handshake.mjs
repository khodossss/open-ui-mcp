// Offline check that the built server starts over stdio and lists its tools: `node scripts/handshake.mjs [path to cli.js]`.
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { fileURLToPath } from "node:url";

const transport = new StdioClientTransport({ command: process.execPath, args: [process.argv[2] ?? fileURLToPath(new URL("../dist/cli.js", import.meta.url))] });
const client = new Client({ name: "handshake", version: "0" });
await client.connect(transport);
const { tools } = await client.listTools();
await client.close();
console.log(`node ${process.version}: ${tools.length} tools`);
process.exit(tools.length === 8 ? 0 : 1);
