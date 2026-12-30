import { createWorkspaceServer } from "./workspace-server.js";
const port = Number(process.env.TWE_WORKSPACE_API_PORT || 3090);
if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error("Choose a valid local workspace API port.");
const server = createWorkspaceServer(process.env);
server.listen(port, "127.0.0.1", () => console.info(`Isolated TWE workspace API: http://127.0.0.1:${port}. No database, mail, Drive or publishing.`));
server.on("error", error => {
  console.error(error.code === "EADDRINUSE" ? `Local workspace port ${port} is unavailable. Choose another TWE_WORKSPACE_API_PORT or stop its process.` : "Could not bind the loopback workspace server. Check local execution permissions.");
  process.exitCode = 1;
});
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => server.close());
