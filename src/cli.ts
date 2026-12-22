#!/usr/bin/env node
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createContext, createServer } from "./server.js";

const server = createServer(createContext());
server.connect(new StdioServerTransport()).catch((e: unknown) => {
  console.error("open-ui-mcp failed to start:", e);
  process.exit(1);
});
