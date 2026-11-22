import { Script } from "node:vm";

// Flight loads these transport chunks as classic scripts. Validate the final
// emitted source during the Astro build, before an invalid chunk can ship.
export function classicScript(source: string) {
  new Script(source, { filename: "yhklab-transport.js" });
  return new Response(source, {
    headers: { "Content-Type": "application/javascript; charset=utf-8" },
  });
}
