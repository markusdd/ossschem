import { readFileSync } from "node:fs";
import { advanceTrace, buildLevel0Connectivity, defaultSession } from "@ossschem/graph";
import { describe, expect, it } from "vitest";
import { ingestToIr, parseVerilatorDump } from "../src/index.js";

// From the repository root, regenerate with Verilator 5.054:
// verilator --json-only --top-module top --json-only-output fixtures/interfaces/top.tree.json fixtures/interfaces/top.sv
const tree = JSON.parse(readFileSync(new URL("../../../fixtures/interfaces/top.tree.json", import.meta.url), "utf8"));
const dump = parseVerilatorDump(tree, { files: { e: { filename: "fixtures/interfaces/top.sv" } } });
const design = ingestToIr(dump, { verilatorVersion: "5.054" });
const top = design.modules[design.top];

describe("interface modports", () => {
  it("distinguishes local nets from ports and keeps the selected members and packed widths", () => {
    expect(top.ports.map(p => p.name)).toEqual(["clock", "data", "ready", "seen"]);
    expect(top.nets.find(n => n.name === "clock")?.loads).toContainEqual(
      expect.objectContaining({ kind: "box", pin: "port_in.clk" }),
    );
    expect(top.nets.find(n => n.name === "bus.data")).toMatchObject({
      kind: "wire", width: { msb: 15, lsb: 0 },
    });
    const stage = Object.values(design.modules).find(m => m.origName === "stage")!;
    expect(stage.ports.map(p => [p.name, p.dir])).toEqual([
      ["port_in.clk", "input"], ["port_in.data", "input"], ["port_in.ready", "output"], ["seen", "output"],
    ]);
    expect(stage.nets.find(n => n.name === "port_in.data")?.width.msb).toBe(15);
    expect(stage.nets.find(n => n.name === "port_in.ready")?.drivers).toContainEqual(
      expect.objectContaining({ kind: "box", pin: "rx.ready" }),
    );
  });

  it.each(["forward", "back"] as const)("traces %s across both renamed interface connections", direction => {
    const { nodes } = buildLevel0Connectivity(design);
    const pin = (name: string) => nodes.find(n => n.title === name)!.pins[0].id;
    const [from, to] = direction === "forward" ? ["data", "ready"] : ["ready", "data"];
    let session = defaultSession(design);
    for (let step = 0; step < 20; step++) {
      session = advanceTrace(design, session, pin(from), direction);
      if (!session.trace?.frontier.length) break;
    }
    expect(session.trace?.keys.has(pin(to))).toBe(true);
  });
});
